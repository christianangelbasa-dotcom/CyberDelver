import type { WorldState } from '../../core/world.js';
import type { EntityId, FloorId } from '../../core/types.js';
import type { Entity } from '../../entities/entity.js';
import { getComponent, requireComponent } from '../../entities/entity.js';
import type { IMapQuery } from '../../interfaces/dungeon.js';
import type { IEnemyCatalog } from '../types.js';
import type { EnemyDefinition } from '../types.js';
import { createDefaultBlackboard, type EnemyAIBlackboard } from '../blackboard.js';

export const AI_TUNING = {
  ALERT_DURATION_AUT: 150,
  CORNERED_REEVAL_AUT: 40,
  FLEE_SAFETY_DISTANCE: 6,
} as const;

export type AIDeps = {
  map: IMapQuery;
  catalog: IEnemyCatalog;
};

export type AIContext = {
  world: WorldState;
  entity: Entity;
  entityId: EntityId;
  def: EnemyDefinition;
  blackboard: EnemyAIBlackboard;
  map: IMapQuery;
  pos: { floorId: FloorId; x: number; y: number };
  playerPos: { x: number; y: number } | null;
  seesPlayer: boolean;
  playerDistance: number;
  hpPercent: number;
  atHome: boolean;
  hasFleePath: boolean;
  playerAdjacent: boolean;
};

export function readBlackboard(raw: Record<string, unknown>, initialState: EnemyDefinition['ai']['initialState'], home: { x: number; y: number } | null): EnemyAIBlackboard {
  const b = raw as Partial<EnemyAIBlackboard>;
  if (typeof b.state === 'string' && Array.isArray(b.waypoints)) {
    return b as EnemyAIBlackboard;
  }
  return createDefaultBlackboard(initialState, home);
}

export function writeBlackboard(component: { blackboard: Record<string, unknown> }, bb: EnemyAIBlackboard): void {
  component.blackboard = { ...bb };
}

export function buildContext(
  world: WorldState,
  entityId: EntityId,
  map: IMapQuery,
  catalog: IEnemyCatalog,
): AIContext | null {
  const entity = world.entities.get(entityId);
  if (!entity) return null;

  const tag = getComponent(entity, 'monster_tag');
  const ai = getComponent(entity, 'ai');
  const pos = getComponent(entity, 'position');
  const stats = getComponent(entity, 'stats');
  if (!tag || !ai || !pos || !stats) return null;

  const def = catalog.get(tag.defId);
  if (!def) return null;

  const home = readBlackboard(ai.blackboard, def.ai.initialState, null).home;
  const blackboard = readBlackboard(ai.blackboard, def.ai.initialState, home);

  const player = world.entities.get(world.playerId);
  const playerPosComp = player ? getComponent(player, 'position') : undefined;
  const sameFloor = playerPosComp?.floorId === pos.floorId;
  const playerPos = sameFloor && playerPosComp ? { x: playerPosComp.x, y: playerPosComp.y } : null;

  const playerDistance = playerPos ? chebyshev(pos, playerPos) : Infinity;
  const seesPlayer =
    playerPos !== null &&
    playerDistance <= def.ai.perception.sight &&
    map.hasLineOfSight(world, pos.floorId, pos, playerPos);

  const hpPercent = stats.maxHp > 0 ? (stats.hp / stats.maxHp) * 100 : 100;
  const atHome =
    blackboard.home !== null &&
    pos.x === blackboard.home.x &&
    pos.y === blackboard.home.y;

  const hasFleePath = playerPos ? hasEscapeStep(world, map, entityId, pos, playerPos) : false;
  const playerAdjacent = playerPos !== null && playerDistance <= 1;

  return {
    world,
    entity,
    entityId,
    def,
    blackboard,
    map,
    pos,
    playerPos,
    seesPlayer,
    playerDistance,
    hpPercent,
    atHome,
    hasFleePath,
    playerAdjacent,
  };
}

export function chebyshev(
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

export function manhattan(
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

const DIRECTIONS = [
  { dx: 0, dy: -1 },
  { dx: 1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 1, dy: -1 },
  { dx: 1, dy: 1 },
  { dx: -1, dy: 1 },
  { dx: -1, dy: -1 },
] as const;

export { DIRECTIONS };

export function canStepTo(
  world: WorldState,
  map: IMapQuery,
  entityId: EntityId,
  floorId: FloorId,
  x: number,
  y: number,
): boolean {
  if (!map.inBounds(world, floorId, x, y)) return false;
  if (!map.isPassable(world, floorId, x, y)) return false;
  const occupants = map.entitiesAt(world, floorId, x, y);
  return !occupants.some((id) => id !== entityId);
}

function hasEscapeStep(
  world: WorldState,
  map: IMapQuery,
  entityId: EntityId,
  pos: { floorId: FloorId; x: number; y: number },
  threat: { x: number; y: number },
): boolean {
  const current = chebyshev(pos, threat);
  for (const { dx, dy } of DIRECTIONS) {
    const nx = pos.x + dx;
    const ny = pos.y + dy;
    if (!canStepTo(world, map, entityId, pos.floorId, nx, ny)) continue;
    if (chebyshev({ x: nx, y: ny }, threat) > current) return true;
  }
  return false;
}

export function getPlayerEntity(world: WorldState): Entity | undefined {
  return world.entities.get(world.playerId);
}

export function persistContext(ctx: AIContext): void {
  const ai = requireComponent(ctx.entity, 'ai');
  writeBlackboard(ai, ctx.blackboard);
}
