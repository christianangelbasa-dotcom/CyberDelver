import type { WorldState } from '../core/world.js';
import type { EntityId, FactionId, FloorId } from '../core/types.js';
import type { ActionIntent, ActionDescriptor, GameEvent } from '../events/events.js';
import type { FactionDefinition } from '../factions/standing.js';

export type StandingDeltaContext = {
  actorId: EntityId;
  action: ActionIntent;
  /** Item/augment def ids involved, if any */
  relatedDefIds?: string[];
};

/** Factions agent implements standing changes, boons, wrath. */
export interface IFactionRules {
  /** Whether intent is legal (invoke_boon). */
  canPerform(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string };

  /** Apply behavior hooks after relevant actions. */
  onAction(world: WorldState, ctx: StandingDeltaContext): GameEvent[];

  /** End-of-player-turn hook for decay/regeneration. */
  onTurnEnd(world: WorldState): GameEvent[];

  /** Check wrath threshold transitions after standing change. */
  evaluateWrath(world: WorldState, factionId: FactionId): GameEvent[];

  /** Activate a boon ability granted by faction standing. */
  invokeBoon(
    world: WorldState,
    factionId: FactionId,
    boonId: string,
    target?: import('../core/types.js').ActionTarget,
  ): GameEvent[];

  /** Apply augment chip faction hooks (install/remove/use). Enforces A3 single patron. */
  applyAugmentFactionHooks(
    world: WorldState,
    ctx: StandingDeltaContext,
    hookKind: 'install' | 'use' | 'remove',
  ): GameEvent[];

  getDefinition(factionId: FactionId): FactionDefinition | undefined;

  /** Optional — boon invocation resolution */
  describeAction?(world: WorldState, intent: ActionIntent): ActionDescriptor | null;
  resolve?(world: WorldState, intent: ActionIntent): { events: GameEvent[]; autCostOverride?: number; heatOverride?: number };
}

export type HeatThreshold = {
  id: string;
  minHeat: number;
  /** Spawn table id, alarm, or faction patrol — balance defines */
  effectId: string;
};

export type HeatDeltaContext = {
  floorId: FloorId;
  source: 'action' | 'passive' | 'environment';
  action?: ActionIntent;
  actorId?: EntityId;
};

/** Balance/combat agent implements heat accrual and threshold effects. */
export interface IHeatRules {
  /** Heat delta for an action before modifiers. */
  heatForAction(world: WorldState, ctx: HeatDeltaContext): number;

  /** Passive drift per aut elapsed on floor (may be 0). */
  passiveHeatPerAut(world: WorldState, floorId: FloorId): number;

  /** Evaluate thresholds after heat change; emits HeatThresholdCrossed + spawn requests (A4). */
  checkThresholds(
    world: WorldState,
    floorId: FloorId,
    previousHeat: number,
    newHeat: number,
  ): GameEvent[];
}

/** Callback for heat-triggered spawns — map/AI agent registers. */
export type HeatSpawnRequest = {
  floorId: FloorId;
  effectId: string;
  heat: number;
};

export interface IHeatSpawnHandler {
  handleSpawnRequest(world: WorldState, request: HeatSpawnRequest): GameEvent[];
}
