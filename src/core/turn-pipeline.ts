import type { WorldState } from './world.js';
import type {
  ActionIntent,
  ActionDescriptor,
  EventBus,
  GameEvent,
} from '../events/events.js';
import type { ICombatResolver } from '../interfaces/combat.js';
import type { IItemResolver } from '../interfaces/items.js';
import type { IFactionRules, IHeatRules } from '../interfaces/factions.js';
import type { IMapQuery } from '../interfaces/dungeon.js';
import type { IAIRegistry } from '../interfaces/ai.js';
import { getActionOwner, type ActionOwner } from './action-routing.js';
import { requireComponent, getComponent } from '../entities/entity.js';
import {
  advancePlayerTurnIndex,
  advanceWorldAut,
  addFloorHeat,
  energyCostForAction,
  energyGainForAut,
  getFloorHeat,
} from './clock.js';
import { DEFAULT_CLOCK_CONSTANTS } from './clock.js';

/** Dependencies injected into the turn pipeline. */
export type TurnPipelineDeps = {
  map: IMapQuery;
  combat: ICombatResolver;
  items: IItemResolver;
  factions: IFactionRules;
  heat: IHeatRules;
  ai: IAIRegistry;
  events: EventBus;
};

export type TurnPipelineResult = {
  events: GameEvent[];
  /** False if player action was rejected (turn not consumed). */
  turnConsumed: boolean;
};

type PerformCheck = { ok: true } | { ok: false; reason: string };

/**
 * Orchestrates one player action through the full tick loop.
 * Stub implementation — resolves descriptors and advances clock;
 * subsystem agents flesh out validation/resolution.
 */
export class TurnPipeline {
  constructor(private readonly deps: TurnPipelineDeps) {}

  executePlayerTurn(world: WorldState, intent: ActionIntent): TurnPipelineResult {
    const events: GameEvent[] = [];
    const player = world.entities.get(world.playerId);
    if (!player) {
      return { events, turnConsumed: false };
    }

    const owner = getActionOwner(intent.kind);

    // 1. Validate — only the owning resolver (ARCHITECTURE.md §2.3.1)
    const check = this.canPerformForOwner(world, intent, owner);
    if (!check.ok) {
      const rejected = { type: 'ActionRejected' as const, reason: check.reason, intent };
      this.deps.events.emit(rejected);
      events.push(rejected);
      return { events, turnConsumed: false };
    }

    // 2. Resolve — owning resolver only
    const resolved = this.resolveForOwner(world, intent, owner);
    events.push(...resolved.events);

    const descriptor =
      this.describeForOwner(world, intent, owner) ?? {
        kind: intent.kind,
        autCost: DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST,
        heatGenerated: 0,
        noiseLevel: 'quiet' as const,
      };

    const autCost = resolved.autCostOverride ?? descriptor.autCost;

    // 3. Advance player clock
    const turnActor = requireComponent(player, 'turn_actor');
    const energyCost = energyCostForAction(autCost, turnActor.speed);
    turnActor.energy -= energyCost;
    advanceWorldAut(world.clock, autCost);
    advancePlayerTurnIndex(world.clock);

    const prevHeat = getFloorHeat(world.heat, world.currentFloorId);
    const actionHeat =
      resolved.heatOverride ??
      this.deps.heat.heatForAction(world, {
        floorId: world.currentFloorId,
        source: 'action',
        action: intent,
        actorId: intent.actorId,
      });
    const passiveHeat = this.deps.heat.passiveHeatPerAut(world, world.currentFloorId) * autCost;
    const newHeat = addFloorHeat(world.heat, world.currentFloorId, actionHeat + passiveHeat);
    events.push(
      ...this.deps.factions.onAction(world, { actorId: intent.actorId, action: intent }),
    );

    // 4. NPC energy loop
    this.runNpcTicks(world, autCost, events);

    // 5. Post-tick
    events.push(
      ...this.deps.heat.checkThresholds(world, world.currentFloorId, prevHeat, newHeat),
    );
    events.push(...this.deps.factions.onTurnEnd(world));

    const complete = {
      type: 'TurnComplete' as const,
      playerTurnIndex: world.clock.playerTurnIndex,
      worldAut: world.clock.worldAut,
      floorHeat: newHeat,
    };
    this.deps.events.emit(complete);
    events.push(complete);

    return { events, turnConsumed: true };
  }

  private canPerformForOwner(world: WorldState, intent: ActionIntent, owner: ActionOwner): PerformCheck {
    switch (owner) {
      case 'map':
        return this.deps.map.canPerform(world, intent);
      case 'combat':
        return this.deps.combat.canPerform(world, intent);
      case 'items':
        return this.deps.items.canPerform(world, intent);
      case 'factions':
        return this.deps.factions.canPerform(world, intent);
    }
  }

  private resolveForOwner(
    world: WorldState,
    intent: ActionIntent,
    owner: ActionOwner,
  ): { events: GameEvent[]; autCostOverride?: number; heatOverride?: number } {
    switch (owner) {
      case 'map':
        return this.deps.map.resolve?.(world, intent) ?? { events: [] };
      case 'combat':
        return this.deps.combat.resolve(world, intent);
      case 'items':
        return this.deps.items.resolve(world, intent);
      case 'factions':
        return this.deps.factions.resolve?.(world, intent) ?? { events: [] };
    }
  }

  private describeForOwner(
    world: WorldState,
    intent: ActionIntent,
    owner: ActionOwner,
  ): ActionDescriptor | null {
    switch (owner) {
      case 'map':
        return this.deps.map.describeAction?.(world, intent) ?? null;
      case 'combat':
        return this.deps.combat.describeAction(world, intent);
      case 'items':
        return this.deps.items.describeAction(world, intent);
      case 'factions':
        return this.deps.factions.describeAction?.(world, intent) ?? null;
    }
  }

  private runNpcTicks(world: WorldState, playerAutCost: number, events: GameEvent[]): void {
    let budget = DEFAULT_CLOCK_CONSTANTS.MAX_NPC_ACTIONS_PER_PLAYER_TURN;
    const player = world.entities.get(world.playerId)!;
    const playerActor = requireComponent(player, 'turn_actor');

    this.grantEnergyForAut(world, playerAutCost);

    while (budget-- > 0) {
      const playerMoveCost = energyCostForAction(
        DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST,
        playerActor.speed,
      );
      if (playerActor.energy >= playerMoveCost) break;

      const nextNpc = this.pickNextActor(world);
      if (!nextNpc) break;

      const ai = this.deps.ai.get(requireComponent(nextNpc, 'ai').behaviorId);
      if (!ai) break;

      const { intent } = ai.chooseAction(world, nextNpc.id);
      if (!intent) continue;

      const owner = getActionOwner(intent.kind);
      const check = this.canPerformForOwner(world, intent, owner);
      if (!check.ok) continue;

      const result = this.resolveForOwner(world, intent, owner);
      events.push(...result.events);

      const desc = this.describeForOwner(world, intent, owner);
      const autCost = result.autCostOverride ?? desc?.autCost ?? DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST;
      const actor = requireComponent(nextNpc, 'turn_actor');
      actor.energy -= energyCostForAction(autCost, actor.speed);
      advanceWorldAut(world.clock, autCost);
      this.grantEnergyForAut(world, autCost);

      const prevH = getFloorHeat(world.heat, world.currentFloorId);
      const npcActionHeat = this.deps.heat.heatForAction(world, {
        floorId: world.currentFloorId,
        source: 'action',
        action: intent,
        actorId: nextNpc.id,
      });
      const npcPassiveHeat = this.deps.heat.passiveHeatPerAut(world, world.currentFloorId) * autCost;
      const newH = addFloorHeat(world.heat, world.currentFloorId, npcActionHeat + npcPassiveHeat);
      events.push(...this.deps.heat.checkThresholds(world, world.currentFloorId, prevH, newH));
    }
  }

  private grantEnergyForAut(world: WorldState, aut: number): void {
    for (const entity of world.entities.values()) {
      const actor = getComponent(entity, 'turn_actor');
      if (!actor || actor.stunTurns > 0) continue;
      actor.energy += energyGainForAut(aut, actor.speed);
    }
  }

  private pickNextActor(world: WorldState): import('../entities/entity.js').Entity | null {
    let best: import('../entities/entity.js').Entity | null = null;
    let bestEnergy = -Infinity;

    for (const entity of world.entities.values()) {
      if (entity.id === world.playerId) continue;
      const actor = getComponent(entity, 'turn_actor');
      const ai = getComponent(entity, 'ai');
      if (!actor || !ai || actor.stunTurns > 0) continue;
      if (actor.energy > bestEnergy) {
        bestEnergy = actor.energy;
        best = entity;
      }
    }

    const moveCost = best
      ? energyCostForAction(DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST, requireComponent(best, 'turn_actor').speed)
      : Infinity;

    return bestEnergy >= moveCost ? best : null;
  }
}

/** Describe action without mutating world — for UI previews. */
export function describeIntent(
  world: WorldState,
  deps: Pick<TurnPipelineDeps, 'map' | 'combat' | 'items' | 'factions'>,
  intent: ActionIntent,
): ActionDescriptor | null {
  const owner = getActionOwner(intent.kind);
  switch (owner) {
    case 'map':
      return deps.map.describeAction?.(world, intent) ?? null;
    case 'combat':
      return deps.combat.describeAction(world, intent);
    case 'items':
      return deps.items.describeAction(world, intent);
    case 'factions':
      return deps.factions.describeAction?.(world, intent) ?? null;
  }
}
