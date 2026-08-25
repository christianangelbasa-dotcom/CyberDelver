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
import { requireComponent, getComponent } from '../entities/entity.js';
import {
  advancePlayerTurnIndex,
  advanceWorldAut,
  addFloorHeat,
  energyCostForAction,
  energyGainForAut,
  getFloorHeat,
} from '../core/clock.js';
import { DEFAULT_CLOCK_CONSTANTS } from '../core/clock.js';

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

    // 1. Validate
    const combatCheck = this.deps.combat.canPerform(world, intent);
    const itemCheck = this.deps.items.canPerform(world, intent);
    if (!combatCheck.ok && !itemCheck.ok) {
      const reason = combatCheck.ok ? (itemCheck as { ok: false; reason: string }).reason : combatCheck.reason;
      const rejected = { type: 'ActionRejected' as const, reason, intent };
      this.deps.events.emit(rejected);
      events.push(rejected);
      return { events, turnConsumed: false };
    }

    // 2. Resolve (combat first, then items — agents coordinate via intent.kind)
    const combatResult = this.deps.combat.resolve(world, intent);
    events.push(...combatResult.events);
    const itemResult = this.deps.items.resolve(world, intent);
    events.push(...itemResult.events);

    const descriptor =
      this.deps.combat.describeAction(world, intent) ??
      this.deps.items.describeAction(world, intent) ?? {
        kind: intent.kind,
        autCost: DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST,
        heatGenerated: 0,
        noiseLevel: 'quiet' as const,
      };

    const autCost = combatResult.autCostOverride ?? itemResult.autCostOverride ?? descriptor.autCost;

    // 3. Advance player clock
    const turnActor = requireComponent(player, 'turn_actor');
    const energyCost = energyCostForAction(autCost, turnActor.speed);
    turnActor.energy -= energyCost;
    advanceWorldAut(world.clock, autCost);
    advancePlayerTurnIndex(world.clock);

    const prevHeat = getFloorHeat(world.heat, world.currentFloorId);
    const heatDelta =
      combatResult.heatOverride ??
      itemResult.heatOverride ??
      this.deps.heat.heatForAction(world, {
        floorId: world.currentFloorId,
        source: 'action',
        action: intent,
        actorId: intent.actorId,
      });
    const newHeat = addFloorHeat(world.heat, world.currentFloorId, heatDelta);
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

  private runNpcTicks(world: WorldState, playerAutCost: number, events: GameEvent[]): void {
    let budget = DEFAULT_CLOCK_CONSTANTS.MAX_NPC_ACTIONS_PER_PLAYER_TURN;
    const player = world.entities.get(world.playerId)!;
    const playerActor = requireComponent(player, 'turn_actor');

    // Grant NPCs energy for elapsed aut during player action
    this.grantEnergyForAut(world, playerAutCost);

    while (budget-- > 0) {
      // Player gets next turn when they can afford baseline move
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

      const result = this.deps.combat.resolve(world, intent);
      events.push(...result.events);

      const desc = this.deps.combat.describeAction(world, intent);
      const autCost = result.autCostOverride ?? desc?.autCost ?? DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST;
      const actor = requireComponent(nextNpc, 'turn_actor');
      actor.energy -= energyCostForAction(autCost, actor.speed);
      advanceWorldAut(world.clock, autCost);
      this.grantEnergyForAut(world, autCost);

      const h = addFloorHeat(
        world.heat,
        world.currentFloorId,
        this.deps.heat.heatForAction(world, {
          floorId: world.currentFloorId,
          source: 'action',
          action: intent,
          actorId: nextNpc.id,
        }),
      );
      events.push(
        ...this.deps.heat.checkThresholds(world, world.currentFloorId, h - 1, h),
      );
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
  deps: Pick<TurnPipelineDeps, 'combat' | 'items'>,
  intent: ActionIntent,
): ActionDescriptor | null {
  return deps.combat.describeAction(world, intent) ?? deps.items.describeAction(world, intent);
}
