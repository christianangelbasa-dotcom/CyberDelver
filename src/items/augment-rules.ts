import type { WorldState } from '../core/world.js';
import type { AugmentDefId, EntityId } from '../core/types.js';
import type { ActionIntent, GameEvent } from '../events/events.js';
import type { ContentCatalog } from '../interfaces/items.js';
import type { IAugmentRules } from '../interfaces/items.js';
import type { IFactionRules } from '../interfaces/factions.js';
import type { AugmentSlotKey, AugmentSlotKind } from '../entities/components.js';
import { getComponent, requireComponent } from '../entities/entity.js';
import {
  computeEffectiveCorruption,
  thresholdFor,
} from './corruption.js';
import { createInstalledAugment } from './augment.js';
import { isValidSlotKey, allOccupiedAugmentDefIds, parseSlotKey } from './slot-keys.js';

function augmentHandlingLevel(world: WorldState, entityId: EntityId): number {
  const entity = world.entities.get(entityId);
  if (!entity) return 0;
  const skills = getComponent(entity, 'skills');
  return skills?.skills.augment_handling?.level ?? 0;
}

function ensureCorruptionComponent(
  world: WorldState,
  entityId: EntityId,
  max: number,
): import('../entities/components.js').CyberCorruptionComponent {
  const entity = world.entities.get(entityId);
  if (!entity) {
    throw new Error(`Entity ${entityId} not found`);
  }
  let corruption = getComponent(entity, 'cyber_corruption');
  if (!corruption) {
    corruption = { kind: 'cyber_corruption', level: 0, max };
    entity.components.cyber_corruption = corruption;
  }
  corruption.max = max;
  return corruption;
}

/** Augment install validation, corruption sync, and lifecycle events. */
export class AugmentRules implements IAugmentRules {
  constructor(
    private readonly catalog: ContentCatalog,
    private readonly factionRules?: IFactionRules,
  ) {}

  canInstall(
    world: WorldState,
    entityId: EntityId,
    augmentDefId: AugmentDefId,
    slotKey: AugmentSlotKind,
  ): { ok: true } | { ok: false; reason: string } {
    const entity = world.entities.get(entityId);
    if (!entity) return { ok: false, reason: 'Actor not found' };

    const slotsComp = getComponent(entity, 'augment_slots');
    if (!slotsComp) return { ok: false, reason: 'No augment interface' };

    if (!isValidSlotKey(slotKey, slotsComp.slotCapacity)) {
      return { ok: false, reason: 'Invalid augment slot' };
    }

    if (slotsComp.slots[slotKey]) {
      return { ok: false, reason: 'Slot occupied' };
    }

    const def = this.catalog.augments.get(augmentDefId);
    if (!def) return { ok: false, reason: 'Unknown augment' };

    const { kind } = parseSlotKey(slotKey);
    if (kind !== def.slot) {
      return { ok: false, reason: `Chip requires ${def.slot} slot` };
    }

    const handling = augmentHandlingLevel(world, entityId);
    if (handling < def.minAugmentHandling) {
      return {
        ok: false,
        reason: `Need augment handling ${def.minAugmentHandling} (have ${handling})`,
      };
    }

    const installedIds = allOccupiedAugmentDefIds(slotsComp.slots);
    if (installedIds.includes(augmentDefId)) {
      return { ok: false, reason: 'Same chip already installed' };
    }

    for (const otherId of installedIds) {
      const other = this.catalog.augments.get(otherId as AugmentDefId);
      if (!other) continue;
      if (def.incompatibleWith.includes(other.id)) {
        return { ok: false, reason: `Incompatible with installed ${other.name}` };
      }
      if (other.incompatibleWith.includes(def.id)) {
        return { ok: false, reason: `${other.name} blocks this chip` };
      }
    }

    return { ok: true };
  }

  /** Install chip into slot — caller must remove chip item from inventory first. */
  installChip(
    world: WorldState,
    entityId: EntityId,
    slotKey: AugmentSlotKey,
    augmentDefId: AugmentDefId,
    instanceId: string,
  ): GameEvent[] {
    const check = this.canInstall(world, entityId, augmentDefId, slotKey);
    if (!check.ok) {
      return [
        {
          type: 'MessageLog',
          message: check.reason,
          severity: 'warning',
        },
      ];
    }

    const entity = world.entities.get(entityId)!;
    const slotsComp = requireComponent(entity, 'augment_slots');
    slotsComp.slots[slotKey] = createInstalledAugment(instanceId, augmentDefId);

    return this.onInstall(world, entityId, slotKey);
  }

  onInstall(world: WorldState, entityId: EntityId, slotKey: string): GameEvent[] {
    const entity = world.entities.get(entityId);
    if (!entity) return [];

    const slotsComp = getComponent(entity, 'augment_slots');
    const installed = slotsComp?.slots[slotKey as AugmentSlotKey];
    if (!installed) return [];

    const def = this.catalog.augments.get(installed.defId);
    if (!def) return [];

    const events: GameEvent[] = [
      {
        type: 'AugmentInstalled',
        actorId: entityId,
        slotKey: slotKey as AugmentSlotKey,
        augmentDefId: installed.defId,
      },
      {
        type: 'MessageLog',
        message: `Installed ${def.name}.`,
        severity: 'info',
      },
      ...this.factionHookEvents(world, entityId, installed.defId, slotKey, 'install'),
      ...this.syncCorruption(world, entityId),
    ];

    return events;
  }

  onRemove(world: WorldState, entityId: EntityId, slotKey: string): GameEvent[] {
    const entity = world.entities.get(entityId);
    if (!entity) return [];

    const slotsComp = getComponent(entity, 'augment_slots');
    const installed = slotsComp?.slots[slotKey as AugmentSlotKey];
    if (!installed) {
      return [{ type: 'MessageLog', message: 'Slot empty.', severity: 'warning' }];
    }

    const def = this.catalog.augments.get(installed.defId);
    const augmentDefId = installed.defId;
    delete slotsComp!.slots[slotKey as AugmentSlotKey];

    const events: GameEvent[] = [
      {
        type: 'AugmentRemoved',
        actorId: entityId,
        slotKey: slotKey as AugmentSlotKey,
        augmentDefId,
      },
      {
        type: 'MessageLog',
        message: def ? `Removed ${def.name}.` : 'Augment removed.',
        severity: 'info',
      },
      ...this.factionHookEvents(world, entityId, augmentDefId, slotKey, 'remove'),
      ...this.syncCorruption(world, entityId),
    ];

    return events;
  }

  /** Recompute corruption from installed chips; returns level delta applied. */
  corruptionDelta(world: WorldState, entityId: EntityId): number {
    const events = this.syncCorruption(world, entityId);
    const changed = events.find((e): e is import('../events/events.js').CorruptionChangedEvent => e.type === 'CorruptionChanged');
    return changed ? changed.newLevel - changed.previousLevel : 0;
  }

  /** Apply effective corruption and emit CorruptionChanged when the band shifts. */
  syncCorruption(world: WorldState, entityId: EntityId): GameEvent[] {
    const entity = world.entities.get(entityId);
    if (!entity) return [];

    const slotsComp = getComponent(entity, 'augment_slots');
    const costs: number[] = [];
    if (slotsComp) {
      for (const installed of Object.values(slotsComp.slots)) {
        if (!installed) continue;
        const def = this.catalog.augments.get(installed.defId);
        if (def) costs.push(def.corruptionCost);
      }
    }

    const handling = augmentHandlingLevel(world, entityId);
    const config = this.catalog.corruption;
    const newLevel = computeEffectiveCorruption(
      costs,
      handling,
      config,
      config.defaultChassisMultiplier,
    );

    const corruption = ensureCorruptionComponent(world, entityId, config.max);
    const previousLevel = corruption.level;
    corruption.level = newLevel;

    if (previousLevel === newLevel) return [];

    const threshold = thresholdFor(newLevel, config);
    return [
      {
        type: 'CorruptionChanged',
        actorId: entityId,
        previousLevel,
        newLevel,
        thresholdId: threshold?.id,
      },
      {
        type: 'MessageLog',
        message: threshold?.flavor ?? `Corruption ${newLevel}.`,
        severity: newLevel >= 75 ? 'danger' : newLevel >= 50 ? 'warning' : 'info',
      },
    ];
  }

  /** Record active ability use — cooldown + faction onUse hooks. Combat resolves the effect. */
  onActiveUse(
    world: WorldState,
    entityId: EntityId,
    slotKey: AugmentSlotKey,
    abilityId: string,
  ): GameEvent[] {
    const entity = world.entities.get(entityId);
    if (!entity) return [];

    const slotsComp = getComponent(entity, 'augment_slots');
    const installed = slotsComp?.slots[slotKey];
    if (!installed) return [];

    const def = this.catalog.augments.get(installed.defId);
    const active = def?.actives.find((a) => a.id === abilityId);
    if (!active || !def) return [];

    installed.cooldowns[abilityId] = active.cooldownAut;

    return [
      {
        type: 'MessageLog',
        message: `Activated ${active.name}.`,
        severity: 'info',
      },
      ...this.factionHookEvents(world, entityId, installed.defId, slotKey, 'use'),
    ];
  }

  activeCooldownRemaining(installed: import('./augment.js').InstalledAugment, abilityId: string): number {
    return installed.cooldowns[abilityId] ?? 0;
  }

  private factionHookEvents(
    world: WorldState,
    entityId: EntityId,
    augmentDefId: AugmentDefId,
    slotKey: string,
    hookKind: 'install' | 'use' | 'remove',
  ): GameEvent[] {
    if (!this.factionRules) return [];

    const actionKind =
      hookKind === 'install'
        ? 'install_augment'
        : hookKind === 'remove'
          ? 'remove_augment'
          : 'invoke_augment';

    const action: ActionIntent = {
      actorId: entityId,
      kind: actionKind,
      payload: { augmentDefId, slotKey },
    };

    return this.factionRules.applyAugmentFactionHooks(
      world,
      { actorId: entityId, action, relatedDefIds: [augmentDefId] },
      hookKind,
    );
  }
}

export function createAugmentRules(
  catalog: ContentCatalog,
  factionRules?: IFactionRules,
): AugmentRules {
  return new AugmentRules(catalog, factionRules);
}
