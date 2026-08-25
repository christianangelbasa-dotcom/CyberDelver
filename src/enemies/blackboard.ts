import type { Coord, EntityId } from '../core/types.js';
import type { AIStateId } from './types.js';

/**
 * Expected AIComponent.blackboard shape.
 * Architecture leaves blackboard opaque; IEnemyAI should read/write this.
 */
export type EnemyAIBlackboard = {
  state: AIStateId;
  /** Patrol route; empty → random walk (DCSS WANDER). */
  waypoints: Coord[];
  waypointIndex: number;
  home: Coord | null;
  lastKnownPlayer: { x: number; y: number; aut: number } | null;
  alertUntilAut: number;
  lastShoutAut: number;
  shoutedThisAlert: boolean;
  /** Ally whose shout we are answering. */
  respondingTo: EntityId | null;
};

export function createDefaultBlackboard(
  initialState: AIStateId,
  home: Coord | null = null,
): EnemyAIBlackboard {
  return {
    state: initialState,
    waypoints: [],
    waypointIndex: 0,
    home,
    lastKnownPlayer: null,
    alertUntilAut: 0,
    lastShoutAut: -9999,
    shoutedThisAlert: false,
    respondingTo: null,
  };
}

export function isEnemyAIBlackboard(value: unknown): value is EnemyAIBlackboard {
  if (value === null || typeof value !== 'object') return false;
  const b = value as Record<string, unknown>;
  return typeof b.state === 'string' && Array.isArray(b.waypoints);
}
