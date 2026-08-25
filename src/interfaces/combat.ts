import type { WorldState } from '../core/world.js';
import type { EntityId } from '../core/types.js';
import type { ActionIntent, ActionDescriptor, GameEvent } from '../events/events.js';

export type CombatResult = {
  events: GameEvent[];
  /** Aut cost override if action consumed variable time (e.g. slow weapon) */
  autCostOverride?: number;
  heatOverride?: number;
  /** False if action fizzled (miss, invalid target) but turn may still advance */
  consumed: boolean;
};

/** Combat agent implements hit resolution, damage, death. */
export interface ICombatResolver {
  /** Describe action cost/noise before resolution (for UI preview). */
  describeAction(world: WorldState, intent: ActionIntent): ActionDescriptor | null;

  /** Whether intent is legal before spending a turn. */
  canPerform(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string };

  /** Resolve combat portions of an intent; emits damage/death events. */
  resolve(world: WorldState, intent: ActionIntent): CombatResult;
}

export type StatusTickResult = {
  events: GameEvent[];
  autConsumed: number;
};

/** DoT/HoT and effect expiry at aut boundaries — combat agent implements. */
export interface IStatusEffectScheduler {
  tickThroughAut(world: WorldState, fromAut: number, toAut: number): StatusTickResult;
}

export type AttackPreview = {
  hitChance: number;
  damageRange: [number, number];
  warnings: string[];
};

/** Optional UI helper — combat agent may implement. */
export interface ICombatPreview {
  previewAttack(
    world: WorldState,
    attackerId: EntityId,
    targetId: EntityId,
  ): AttackPreview;
}
