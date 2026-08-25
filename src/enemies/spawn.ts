import type { WorldState } from '../core/world.js';
import type { Coord, EntityId, FloorId } from '../core/types.js';
import { entityId as toEntityId } from '../core/types.js';
import { createEntity, setComponent } from '../entities/entity.js';
import type { Entity } from '../entities/entity.js';
import { createDefaultBlackboard } from './blackboard.js';
import type { EnemyDefinition } from './types.js';

export type SpawnEnemyOptions = {
  entityId?: EntityId;
  floorId: FloorId;
  x: number;
  y: number;
  /** Override catalog unique flag for this instance. */
  unique?: boolean;
  /** Patrol anchor; defaults to spawn tile. */
  home?: Coord;
  /** Starting turn energy (default 0). */
  energy?: number;
};

/**
 * Instantiate a monster entity from catalog def — components only.
 * Does not place on dungeon gen grids; caller adds to WorldState.entities.
 */
export function spawnEnemyFromDef(
  world: WorldState,
  def: EnemyDefinition,
  options: SpawnEnemyOptions,
): Entity {
  const id = options.entityId ?? toEntityId(crypto.randomUUID());
  const home = options.home ?? { x: options.x, y: options.y };
  const blackboard = createDefaultBlackboard(def.ai.initialState, home);

  const entity = createEntity(id);

  setComponent(entity, {
    kind: 'position',
    floorId: options.floorId,
    x: options.x,
    y: options.y,
  });
  setComponent(entity, {
    kind: 'renderable',
    glyph: def.glyph,
    color: def.color,
  });
  setComponent(entity, {
    kind: 'stats',
    hp: def.stats.hp,
    maxHp: def.stats.hp,
    might: def.stats.might,
    finesse: def.stats.finesse,
    tech: def.stats.tech,
    credits: 0,
  });
  setComponent(entity, {
    kind: 'turn_actor',
    speed: def.stats.speed,
    energy: options.energy ?? 0,
    actionCostMultiplier: 1,
    stunTurns: 0,
  });
  setComponent(entity, {
    kind: 'monster_tag',
    defId: def.id,
    unique: options.unique ?? def.unique,
  });
  setComponent(entity, {
    kind: 'faction_affiliation',
    factionId: def.factionId,
    hostility: def.hostility,
  });
  setComponent(entity, {
    kind: 'ai',
    behaviorId: def.ai.behaviorId,
    blackboard: blackboard as unknown as Record<string, unknown>,
  });
  setComponent(entity, {
    kind: 'status_effects',
    effects: [],
  });

  world.entities.set(id, entity);
  return entity;
}
