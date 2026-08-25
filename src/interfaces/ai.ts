import type { WorldState } from '../core/world.js';
import type { EntityId } from '../core/types.js';
import type { ActionIntent } from '../events/events.js';

export type AIActionResult = {
  intent: ActionIntent | null;
  /** Debug / logging */
  reason?: string;
};

/** Enemy AI agent implements — one action per NPC turn. */
export interface IEnemyAI {
  /** Choose next action for NPC when it has sufficient energy. */
  chooseAction(world: WorldState, entityId: EntityId): AIActionResult;

  /** Reset blackboard on floor entry, alert allies, etc. */
  onFloorEnter?(world: WorldState, entityId: EntityId): void;

  /** React to noise/heat events within perception range. */
  onNoise?(world: WorldState, entityId: EntityId, noiseLevel: string, sourceId?: EntityId): void;
}

/** Registry mapping behaviorId → AI implementation. */
export interface IAIRegistry {
  get(behaviorId: import('../core/types.js').BehaviorId): IEnemyAI | undefined;
}
