import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FloorId } from '../core/types.js';
import type { WorldState } from '../core/world.js';
import { getComponent } from '../entities/entity.js';
import type { Entity } from '../entities/entity.js';
import type { GameEvent } from '../events/events.js';
import type {
  HeatDeltaContext,
  HeatThreshold,
  IHeatRules,
  IHeatSpawnHandler,
} from '../interfaces/factions.js';
import type { ContentCatalog } from '../interfaces/items.js';
import type { ItemDefinition, ItemInstance } from '../items/item.js';

export type HeatConfig = {
  passiveHeatPer100Aut: number;
  thresholds: HeatThreshold[];
  actionHeat: Record<string, number>;
};

export type HeatRulesDeps = {
  config: HeatConfig;
  /** Weapon/hack heat overrides — optional for action-only smoke tests. */
  catalog?: ContentCatalog;
  /** Ambiguity A4 — map agent places spawn slots; heat rules never spawn entities. */
  spawnHandler?: IHeatSpawnHandler;
};

function getEquippedWeapon(
  world: WorldState,
  entity: Entity,
  catalog: ContentCatalog,
  preferRanged: boolean,
): { def: ItemDefinition; instance: ItemInstance; heat: number } | null {
  const equip = getComponent(entity, 'equipment');
  if (!equip) return null;
  for (const slot of ['primary', 'secondary'] as const) {
    const itemId = equip.slots[slot];
    if (!itemId) continue;
    const instance = world.itemInstances.get(itemId);
    if (!instance) continue;
    const def = catalog.items.get(instance.defId);
    if (!def?.weapon) continue;
    const isRanged = def.weapon.range > 1 || def.category === 'ranged';
    if (preferRanged && !isRanged) continue;
    if (!preferRanged && isRanged && def.weapon.skill !== 'melee') continue;
    return { def, instance, heat: def.weapon.heatGenerated };
  }
  return null;
}

function getHackToolHeat(
  world: WorldState,
  entity: Entity,
  catalog: ContentCatalog,
  failed: boolean,
): number | undefined {
  const equip = getComponent(entity, 'equipment');
  if (!equip) return undefined;
  for (const slot of ['utility_1', 'utility_2', 'implant_aux', 'primary', 'secondary'] as const) {
    const itemId = equip.slots[slot];
    if (!itemId) continue;
    const instance = world.itemInstances.get(itemId);
    if (!instance) continue;
    const def = catalog.items.get(instance.defId);
    if (!def?.hack) continue;
    return failed ? def.hack.heatOnFail : def.hack.heatGenerated;
  }
  return undefined;
}

function hackFailed(intent: HeatDeltaContext['action']): boolean {
  if (!intent || intent.kind !== 'hack') return false;
  const outcome = intent.payload?.outcome;
  if (outcome === 'failed' || outcome === 'catastrophic') return true;
  const margin = intent.payload?.margin;
  return typeof margin === 'number' && margin <= -1;
}

export class HeatRules implements IHeatRules {
  private readonly crossedByFloor = new Map<FloorId, Set<string>>();

  constructor(private readonly deps: HeatRulesDeps) {}

  heatForAction(world: WorldState, ctx: HeatDeltaContext): number {
    if (ctx.source !== 'action' || !ctx.action) return 0;

    const { actionHeat } = this.deps.config;
    const intent = ctx.action;
    const actor = world.entities.get(ctx.actorId ?? intent.actorId);

    switch (intent.kind) {
      case 'move':
        return actionHeat.move ?? 0;
      case 'wait':
        return actionHeat.wait ?? 0;
      case 'attack': {
        if (actor && this.deps.catalog) {
          const weapon = getEquippedWeapon(world, actor, this.deps.catalog, false);
          if (weapon) return weapon.heat;
        }
        return actionHeat.attack_melee ?? 5;
      }
      case 'fire': {
        if (actor && this.deps.catalog) {
          const weapon = getEquippedWeapon(world, actor, this.deps.catalog, true);
          if (weapon) return weapon.heat;
        }
        return actionHeat.fire_gun ?? 25;
      }
      case 'hack': {
        const failed = hackFailed(intent);
        if (actor && this.deps.catalog) {
          const toolHeat = getHackToolHeat(world, actor, this.deps.catalog, failed);
          if (toolHeat !== undefined) return toolHeat;
        }
        return failed ? (actionHeat.hack_fail ?? 40) : 0;
      }
      case 'break_door':
        return actionHeat.break_door ?? 30;
      default:
        return 0;
    }
  }

  passiveHeatPerAut(_world: WorldState, _floorId: FloorId): number {
    return this.deps.config.passiveHeatPer100Aut / 100;
  }

  checkThresholds(
    world: WorldState,
    floorId: FloorId,
    previousHeat: number,
    newHeat: number,
  ): GameEvent[] {
    if (newHeat <= previousHeat) return [];

    let crossed = this.crossedByFloor.get(floorId);
    if (!crossed) {
      crossed = new Set();
      this.crossedByFloor.set(floorId, crossed);
    }

    const events: GameEvent[] = [];
    const thresholds = [...this.deps.config.thresholds].sort((a, b) => a.minHeat - b.minHeat);

    for (const threshold of thresholds) {
      if (previousHeat >= threshold.minHeat || newHeat < threshold.minHeat) continue;
      if (crossed.has(threshold.id)) continue;

      crossed.add(threshold.id);
      events.push({
        type: 'HeatThresholdCrossed',
        floorId,
        thresholdId: threshold.id,
        newHeat,
      });

      if (this.deps.spawnHandler) {
        events.push(
          ...this.deps.spawnHandler.handleSpawnRequest(world, {
            floorId,
            effectId: threshold.effectId,
            heat: newHeat,
          }),
        );
      }
    }

    return events;
  }

  /** Reset crossed-threshold memory (e.g. new run or floor regen). */
  resetFloor(floorId: FloorId): void {
    this.crossedByFloor.delete(floorId);
  }
}

export function loadHeatConfig(dataRoot: string): HeatConfig {
  const raw = JSON.parse(readFileSync(join(dataRoot, 'balance/heat.json'), 'utf8')) as HeatConfig;
  if (!Array.isArray(raw.thresholds) || typeof raw.passiveHeatPer100Aut !== 'number') {
    throw new Error('Invalid heat.json — expected passiveHeatPer100Aut and thresholds[]');
  }
  return raw;
}

export function createHeatRules(deps: HeatRulesDeps): HeatRules {
  return new HeatRules(deps);
}
