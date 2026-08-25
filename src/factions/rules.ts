import type { WorldState } from '../core/world.js';
import type { AugmentDefId, FactionId } from '../core/types.js';
import { defId, factionId } from '../core/types.js';
import type { ActionKind } from '../core/types.js';
import type { ActionIntent, ActionDescriptor, GameEvent } from '../events/events.js';
import type {
  IFactionRules,
  StandingDeltaContext,
} from '../interfaces/factions.js';
import type { ContentCatalog } from '../interfaces/items.js';
import type { AugmentFactionHook } from '../items/augment.js';
import { getComponent } from '../entities/entity.js';
import type { AugmentSlotKey } from '../entities/components.js';
import {
  applyStandingDelta,
  createFactionStandingEntry,
  type FactionDefinition,
  type FactionStandingEntry,
  type FactionStandingState,
} from './standing.js';
import { isPatronFaction } from './content.js';

/** Behavior hook ids referenced in data/factions/*.json */
export const FACTION_BEHAVIOR_HOOKS = {
  AUGMENT_INSTALL: 'augment_install',
  AUGMENT_USE: 'augment_use',
  AUGMENT_REMOVE: 'augment_remove',
  STANDING_DECAY: 'standing_decay',
} as const;

const ACTION_BEHAVIOR_HOOK: Partial<Record<ActionKind, string>> = {
  install_augment: FACTION_BEHAVIOR_HOOKS.AUGMENT_INSTALL,
  invoke_augment: FACTION_BEHAVIOR_HOOKS.AUGMENT_USE,
  remove_augment: FACTION_BEHAVIOR_HOOKS.AUGMENT_REMOVE,
};

const INVOKE_BOON_AUT = 10;

export type FactionRulesDeps = {
  definitions: Map<FactionId, FactionDefinition>;
  catalog: ContentCatalog;
};

function clearPatronEntries(
  state: FactionStandingState,
  definitions: Map<FactionId, FactionDefinition>,
): void {
  for (const id of [...state.entries.keys()]) {
    if (isPatronFaction(definitions.get(id))) {
      state.entries.delete(id);
    }
  }
}

/** Active patron entry, if any. At most one per A3. */
export function getActivePatronEntry(
  state: FactionStandingState,
  definitions: Map<FactionId, FactionDefinition>,
): FactionStandingEntry | undefined {
  for (const entry of state.entries.values()) {
    if (isPatronFaction(definitions.get(entry.factionId))) {
      return entry;
    }
  }
  return undefined;
}

function assertSinglePatronInvariant(
  state: FactionStandingState,
  definitions: Map<FactionId, FactionDefinition>,
): void {
  let count = 0;
  for (const id of state.entries.keys()) {
    if (isPatronFaction(definitions.get(id))) count += 1;
  }
  if (count > 1) {
    throw new Error(`A3 violation: expected at most one patron entry, found ${count}`);
  }
}

function syncUnlockedBoons(entry: FactionStandingEntry, def: FactionDefinition): void {
  entry.unlockedBoonIds = def.boons
    .filter((b) => entry.standing >= b.minStanding)
    .map((b) => b.boonId);
}

function wrathForStanding(
  standing: number,
  config: FactionDefinition['wrathConfig'],
): 'none' | 'simmering' | 'active' {
  if (standing <= config.activeThreshold) return 'active';
  if (standing <= config.simmeringThreshold) return 'simmering';
  return 'none';
}

function hookDelta(hook: AugmentFactionHook, behaviorHook: string): number {
  switch (behaviorHook) {
    case FACTION_BEHAVIOR_HOOKS.AUGMENT_INSTALL:
      return hook.onInstall ?? 0;
    case FACTION_BEHAVIOR_HOOKS.AUGMENT_USE:
      return hook.onUse ?? 0;
    case FACTION_BEHAVIOR_HOOKS.AUGMENT_REMOVE:
      return hook.onRemove ?? 0;
    default:
      return 0;
  }
}

function augmentDefIdFromContext(
  world: WorldState,
  ctx: StandingDeltaContext,
): AugmentDefId | undefined {
  if (ctx.relatedDefIds?.length) {
    return defId(ctx.relatedDefIds[0]) as AugmentDefId;
  }

  const action = ctx.action;
  if (action.kind === 'install_augment') {
    const raw = action.payload?.augmentDefId;
    if (typeof raw === 'string') return defId(raw) as AugmentDefId;
  }

  if (action.kind === 'invoke_augment' || action.kind === 'remove_augment') {
    const slotKey = action.payload?.slotKey;
    if (typeof slotKey !== 'string') return undefined;
    const player = world.entities.get(ctx.actorId);
    if (!player) return undefined;
    const slots = getComponent(player, 'augment_slots');
    if (!slots) return undefined;
    const installed = slots.slots[slotKey as AugmentSlotKey];
    return installed?.defId;
  }

  return undefined;
}

export class FactionRules implements IFactionRules {
  constructor(private readonly deps: FactionRulesDeps) {}

  /**
   * A3 — switch active patron. Replaces any existing patron entry with a fresh one.
   * Does not affect NPC faction affiliations on entities.
   */
  setActivePatron(world: WorldState, nextPatronId: FactionId): GameEvent[] {
    const nextDef = this.deps.definitions.get(nextPatronId);
    if (!nextDef || !isPatronFaction(nextDef)) {
      return [
        {
          type: 'MessageLog',
          message: `Cannot patron ${nextPatronId}: not a patron faction.`,
          severity: 'warning',
        },
      ];
    }

    clearPatronEntries(world.factionStandings, this.deps.definitions);
    world.factionStandings.entries.set(nextPatronId, createFactionStandingEntry(nextPatronId));

    return [
      {
        type: 'MessageLog',
        message: `You swear patronage to ${nextDef.name}.`,
        severity: 'flavor',
      },
    ];
  }

  getDefinition(factionIdValue: FactionId): FactionDefinition | undefined {
    return this.deps.definitions.get(factionIdValue);
  }

  canPerform(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    if (intent.kind !== 'invoke_boon') {
      return { ok: false, reason: 'Not a faction action' };
    }

    if (intent.actorId !== world.playerId) {
      return { ok: false, reason: 'Only the player may invoke boons' };
    }

    const factionRaw = intent.payload?.factionId;
    const boonRaw = intent.payload?.boonId;
    if (typeof factionRaw !== 'string' || typeof boonRaw !== 'string') {
      return { ok: false, reason: 'invoke_boon requires payload.factionId and payload.boonId' };
    }

    const factionIdValue = factionId(factionRaw);
    const def = this.deps.definitions.get(factionIdValue);
    if (!def || !isPatronFaction(def)) {
      return { ok: false, reason: 'Unknown or non-patron faction' };
    }

    const entry = getActivePatronEntry(world.factionStandings, this.deps.definitions);
    if (!entry || entry.factionId !== factionIdValue) {
      return { ok: false, reason: 'Boon faction does not match active patron' };
    }

    if (entry.wrath === 'active') {
      return { ok: false, reason: 'Patron wrath blocks boon invocation' };
    }

    if (!entry.unlockedBoonIds.includes(boonRaw)) {
      return { ok: false, reason: 'Boon not unlocked at current standing' };
    }

    const boonKnown = def.boons.some((b) => b.boonId === boonRaw);
    if (!boonKnown) {
      return { ok: false, reason: 'Unknown boon id' };
    }

    return { ok: true };
  }

  onAction(world: WorldState, ctx: StandingDeltaContext): GameEvent[] {
    if (ctx.actorId !== world.playerId) return [];

    // Augment hooks are applied by Items/AugmentRules via applyAugmentFactionHooks.
    if (
      ctx.action.kind === 'install_augment' ||
      ctx.action.kind === 'remove_augment' ||
      ctx.action.kind === 'invoke_augment'
    ) {
      return [];
    }

    const entry = getActivePatronEntry(world.factionStandings, this.deps.definitions);
    if (!entry) return [];

    const def = this.deps.definitions.get(entry.factionId);
    if (!def) return [];

    const behaviorHook = ACTION_BEHAVIOR_HOOK[ctx.action.kind];
    if (!behaviorHook || !def.behaviorHooks.includes(behaviorHook)) {
      return [];
    }

    const augmentDefId = augmentDefIdFromContext(world, ctx);
    if (!augmentDefId) return [];

    const augment = this.deps.catalog.augments.get(augmentDefId);
    if (!augment?.factionHooks?.length) return [];

    const hook = augment.factionHooks.find((h) => h.factionId === entry.factionId);
    if (!hook) return [];

    const delta = hookDelta(hook, behaviorHook);
    if (delta === 0) return [];

    return this.applyStandingChange(world, entry.factionId, delta);
  }

  applyAugmentFactionHooks(
    world: WorldState,
    ctx: StandingDeltaContext,
    hookKind: 'install' | 'use' | 'remove',
  ): GameEvent[] {
    if (ctx.actorId !== world.playerId) return [];

    const behaviorHook =
      hookKind === 'install'
        ? FACTION_BEHAVIOR_HOOKS.AUGMENT_INSTALL
        : hookKind === 'use'
          ? FACTION_BEHAVIOR_HOOKS.AUGMENT_USE
          : FACTION_BEHAVIOR_HOOKS.AUGMENT_REMOVE;

    const augmentDefId = augmentDefIdFromContext(world, ctx);
    if (!augmentDefId) return [];

    const augment = this.deps.catalog.augments.get(augmentDefId);
    if (!augment?.factionHooks?.length) return [];

    if (hookKind === 'install') {
      const activeEntry = getActivePatronEntry(world.factionStandings, this.deps.definitions);

      if (activeEntry) {
        const activeDef = this.deps.definitions.get(activeEntry.factionId);
        if (!activeDef?.behaviorHooks.includes(behaviorHook)) return [];

        const hook = augment.factionHooks.find((h) => h.factionId === activeEntry.factionId);
        if (!hook) return [];

        const delta = hook.onInstall ?? 0;
        if (delta === 0) return [];

        return this.applyStandingChange(world, activeEntry.factionId, delta);
      }

      // No patron — adopt the patron faction with the strongest positive onInstall hook.
      let bestPatron: { factionId: FactionId; delta: number } | undefined;

      for (const hook of augment.factionHooks) {
        const delta = hook.onInstall ?? 0;
        if (delta <= 0) continue;

        const fid = factionId(hook.factionId);
        const def = this.deps.definitions.get(fid);
        if (!def || !isPatronFaction(def)) continue;
        if (!def.behaviorHooks.includes(behaviorHook)) continue;

        if (!bestPatron || delta > bestPatron.delta) {
          bestPatron = { factionId: fid, delta };
        }
      }

      if (!bestPatron) return [];

      clearPatronEntries(world.factionStandings, this.deps.definitions);
      world.factionStandings.entries.set(
        bestPatron.factionId,
        createFactionStandingEntry(bestPatron.factionId),
      );

      const events = this.applyStandingChange(world, bestPatron.factionId, bestPatron.delta);
      assertSinglePatronInvariant(world.factionStandings, this.deps.definitions);
      return events;
    }

    const entry = getActivePatronEntry(world.factionStandings, this.deps.definitions);
    if (!entry) return [];

    const def = this.deps.definitions.get(entry.factionId);
    if (!def?.behaviorHooks.includes(behaviorHook)) return [];

    const hook = augment.factionHooks.find((h) => h.factionId === entry.factionId);
    if (!hook) return [];

    const delta = hookDelta(hook, behaviorHook);
    if (delta === 0) return [];

    return this.applyStandingChange(world, entry.factionId, delta);
  }

  onTurnEnd(world: WorldState): GameEvent[] {
    const entry = getActivePatronEntry(world.factionStandings, this.deps.definitions);
    if (!entry) return [];

    const def = this.deps.definitions.get(entry.factionId);
    if (!def?.behaviorHooks.includes(FACTION_BEHAVIOR_HOOKS.STANDING_DECAY)) {
      return [];
    }

    if (entry.standing <= 0) return [];

    return this.applyStandingChange(world, entry.factionId, -1);
  }

  evaluateWrath(world: WorldState, factionIdValue: FactionId): GameEvent[] {
    const def = this.deps.definitions.get(factionIdValue);
    const entry = world.factionStandings.entries.get(factionIdValue);
    if (!def || !entry || !isPatronFaction(def)) return [];

    const nextWrath = wrathForStanding(entry.standing, def.wrathConfig);
    if (nextWrath === entry.wrath) return [];

    const previous = entry.wrath;
    entry.wrath = nextWrath;

    if (nextWrath === 'none') return [];

    const escalated =
      (previous === 'none' && (nextWrath === 'simmering' || nextWrath === 'active')) ||
      (previous === 'simmering' && nextWrath === 'active');

    if (!escalated) return [];

    return [
      {
        type: 'WrathTriggered',
        factionId: factionIdValue,
        wrath: nextWrath === 'active' ? 'active' : 'simmering',
      },
      {
        type: 'MessageLog',
        message: `${def.name} wrath: ${nextWrath}.`,
        severity: nextWrath === 'active' ? 'danger' : 'warning',
      },
    ];
  }

  invokeBoon(
    world: WorldState,
    factionIdValue: FactionId,
    boonId: string,
    _target?: import('../core/types.js').ActionTarget,
  ): GameEvent[] {
    const check = this.canPerform(world, {
      actorId: world.playerId,
      kind: 'invoke_boon',
      payload: { factionId: factionIdValue, boonId },
    });
    if (!check.ok) {
      return [
        {
          type: 'ActionRejected',
          reason: check.reason,
          intent: { actorId: world.playerId, kind: 'invoke_boon' },
        },
      ];
    }

    const def = this.deps.definitions.get(factionIdValue)!;
    return [
      {
        type: 'MessageLog',
        message: `You invoke ${boonId} (${def.name}).`,
        severity: 'info',
      },
    ];
  }

  describeAction(world: WorldState, intent: ActionIntent): ActionDescriptor | null {
    if (intent.kind !== 'invoke_boon') return null;
    const check = this.canPerform(world, intent);
    if (!check.ok) return null;
    return {
      kind: 'invoke_boon',
      autCost: INVOKE_BOON_AUT,
      heatGenerated: 0,
      noiseLevel: 'quiet',
    };
  }

  resolve(
    world: WorldState,
    intent: ActionIntent,
  ): { events: GameEvent[]; autCostOverride?: number; heatOverride?: number } {
    if (intent.kind !== 'invoke_boon') return { events: [] };

    const factionRaw = intent.payload?.factionId;
    const boonRaw = intent.payload?.boonId;
    if (typeof factionRaw !== 'string' || typeof boonRaw !== 'string') {
      return { events: [] };
    }

    return {
      events: this.invokeBoon(world, factionId(factionRaw), boonRaw, intent.target),
      autCostOverride: INVOKE_BOON_AUT,
    };
  }

  private applyStandingChange(
    world: WorldState,
    factionIdValue: FactionId,
    delta: number,
  ): GameEvent[] {
    const def = this.deps.definitions.get(factionIdValue);
    if (!def || !isPatronFaction(def)) return [];

    let entry = world.factionStandings.entries.get(factionIdValue);
    if (!entry) {
      entry = createFactionStandingEntry(factionIdValue);
      world.factionStandings.entries.set(factionIdValue, entry);
    }

    applyStandingDelta(entry, delta, def.maxStanding);
    syncUnlockedBoons(entry, def);
    assertSinglePatronInvariant(world.factionStandings, this.deps.definitions);

    const events: GameEvent[] = [
      {
        type: 'StandingChanged',
        factionId: factionIdValue,
        newStanding: entry.standing,
        delta,
      },
    ];
    events.push(...this.evaluateWrath(world, factionIdValue));
    return events;
  }
}

export function createFactionRules(deps: FactionRulesDeps): FactionRules {
  return new FactionRules(deps);
}
