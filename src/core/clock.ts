import type { FloorId } from './types.js';

/** Tunable via data/balance/clock.json — defaults documented in ARCHITECTURE.md */
export const DEFAULT_CLOCK_CONSTANTS = {
  ENERGY_PER_AUT: 10,
  BASELINE_SPEED: 100,
  BASE_MOVE_AUT_COST: 10,
  MAX_NPC_ACTIONS_PER_PLAYER_TURN: 500,
  HEAT_MAX: 1000,
} as const;

export type ClockConstants = typeof DEFAULT_CLOCK_CONSTANTS;

/** Global time counters. See ARCHITECTURE.md §2. */
export type GameClock = {
  /** Monotonic world time in aut; drives NPC scheduling. */
  worldAut: number;
  /** Count of completed player actions this run. */
  playerTurnIndex: number;
};

export type HeatState = {
  /** Per-floor heat values, keyed by FloorId string. */
  byFloor: Map<FloorId, number>;
};

export function createGameClock(): GameClock {
  return { worldAut: 0, playerTurnIndex: 0 };
}

export function createHeatState(): HeatState {
  return { byFloor: new Map() };
}

/**
 * Energy gained when `autElapsed` aut passes for an actor at `speed`.
 * DCSS parallel: faster actors accumulate energy faster.
 */
export function energyGainForAut(
  autElapsed: number,
  speed: number,
  constants: ClockConstants = DEFAULT_CLOCK_CONSTANTS,
): number {
  return autElapsed * constants.ENERGY_PER_AUT * (speed / constants.BASELINE_SPEED);
}

/**
 * Aut cost converted to energy debit for an actor at `speed`.
 */
export function energyCostForAction(
  autCost: number,
  speed: number,
  constants: ClockConstants = DEFAULT_CLOCK_CONSTANTS,
): number {
  return autCost * constants.ENERGY_PER_AUT * (constants.BASELINE_SPEED / speed);
}

export function getFloorHeat(heat: HeatState, floorId: FloorId): number {
  return heat.byFloor.get(floorId) ?? 0;
}

export function addFloorHeat(
  heat: HeatState,
  floorId: FloorId,
  delta: number,
  constants: ClockConstants = DEFAULT_CLOCK_CONSTANTS,
): number {
  const next = Math.max(0, Math.min(constants.HEAT_MAX, getFloorHeat(heat, floorId) + delta));
  heat.byFloor.set(floorId, next);
  return next;
}

export function advanceWorldAut(clock: GameClock, autCost: number): void {
  clock.worldAut += autCost;
}

export function advancePlayerTurnIndex(clock: GameClock): void {
  clock.playerTurnIndex += 1;
}
