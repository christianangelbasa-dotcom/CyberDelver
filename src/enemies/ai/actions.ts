import type { ActionIntent } from '../../events/events.js';
import type { EntityId } from '../../core/types.js';
import type { AIActionResult } from '../../interfaces/ai.js';
import { SHOUT_INTENT, type AIStateId, type EnemyAttackDef } from '../types.js';
import type { AIContext } from './context.js';
import { canStepTo, chebyshev, DIRECTIONS } from './context.js';

export function buildMoveIntent(entityId: EntityId, dx: number, dy: number): ActionIntent {
  return {
    actorId: entityId,
    kind: 'move',
    target: { kind: 'direction', dx, dy },
  };
}

export function buildWaitIntent(entityId: EntityId, payload?: Record<string, unknown>): ActionIntent {
  return {
    actorId: entityId,
    kind: 'wait',
    payload,
  };
}

export function buildShoutIntent(entityId: EntityId): ActionIntent {
  return buildWaitIntent(entityId, { [SHOUT_INTENT.payloadKey]: SHOUT_INTENT.payloadValue });
}

function attackKindToIntent(attack: EnemyAttackDef): 'attack' | 'fire' | 'hack' {
  if (attack.kind === 'ranged' || attack.kind === 'fire') return 'fire';
  if (attack.kind === 'hack') return 'hack';
  return 'attack';
}

export function buildAttackIntent(
  entityId: EntityId,
  targetId: EntityId,
  attack: EnemyAttackDef,
): ActionIntent {
  return {
    actorId: entityId,
    kind: attackKindToIntent(attack),
    target: { kind: 'entity', entityId: targetId },
    payload: { attackId: attack.id },
  };
}

export type AttackPickOptions = {
  preferHack?: boolean;
  state: AIStateId;
};

export function pickAttack(
  ctx: AIContext,
  map: import('../../interfaces/dungeon.js').IMapQuery,
  options: AttackPickOptions,
): EnemyAttackDef | null {
  const { def, playerPos, pos, world } = ctx;
  if (!playerPos) return null;

  const dist = chebyshev(pos, playerPos);
  const los = map.hasLineOfSight(world, pos.floorId, pos, playerPos);

  const candidates = def.attacks.filter((a) => {
    if (a.kind === 'signal') return false;
    if (a.preferredIn && !a.preferredIn.includes(options.state)) return false;
    if (dist > a.range) return false;
    if (a.kind !== 'hack' && !los) return false;
    return true;
  });

  if (candidates.length === 0) return null;

  const sortKey = (a: EnemyAttackDef): number => {
    let score = 0;
    if (a.kind === 'hack' && options.preferHack) score += 30;
    if (a.kind === 'ranged' || a.kind === 'fire') score += 20;
    if (options.state === 'flee' && (a.kind === 'ranged' || a.kind === 'fire' || a.kind === 'hack')) {
      score += 15;
    }
    if (a.kind === 'melee' || a.kind === 'attack') score += 5;
    return score;
  };

  candidates.sort((a, b) => sortKey(b) - sortKey(a));
  return candidates[0] ?? null;
}

export function stepToward(ctx: AIContext, target: { x: number; y: number }): ActionIntent | null {
  const { world, map, entityId, pos } = ctx;
  let best: { dx: number; dy: number; dist: number } | null = null;

  for (const { dx, dy } of DIRECTIONS) {
    const nx = pos.x + dx;
    const ny = pos.y + dy;
    if (!canStepTo(world, map, entityId, pos.floorId, nx, ny)) continue;
    const dist = chebyshev({ x: nx, y: ny }, target);
    if (!best || dist < best.dist) best = { dx, dy, dist };
  }

  if (!best) return null;
  return buildMoveIntent(entityId, best.dx, best.dy);
}

export function stepAway(ctx: AIContext, threat: { x: number; y: number }): ActionIntent | null {
  const { world, map, entityId, pos } = ctx;
  const current = chebyshev(pos, threat);
  let best: { dx: number; dy: number; dist: number } | null = null;

  for (const { dx, dy } of DIRECTIONS) {
    const nx = pos.x + dx;
    const ny = pos.y + dy;
    if (!canStepTo(world, map, entityId, pos.floorId, nx, ny)) continue;
    const dist = chebyshev({ x: nx, y: ny }, threat);
    if (dist <= current) continue;
    if (!best || dist > best.dist) best = { dx, dy, dist };
  }

  if (!best) return null;
  return buildMoveIntent(entityId, best.dx, best.dy);
}

export function randomStep(ctx: AIContext): ActionIntent | null {
  const { world, map, entityId, pos } = ctx;
  const valid = DIRECTIONS.filter(({ dx, dy }) =>
    canStepTo(world, map, entityId, pos.floorId, pos.x + dx, pos.y + dy),
  );
  if (valid.length === 0) return null;
  const pick = valid[Math.floor(Math.random() * valid.length)]!;
  return buildMoveIntent(entityId, pick.dx, pick.dy);
}

export function patrolStep(ctx: AIContext): ActionIntent | null {
  const bb = ctx.blackboard;
  if (bb.waypoints.length > 0) {
    const wp = bb.waypoints[bb.waypointIndex]!;
    if (ctx.pos.x === wp.x && ctx.pos.y === wp.y) {
      bb.waypointIndex = (bb.waypointIndex + 1) % bb.waypoints.length;
    }
    const next = bb.waypoints[bb.waypointIndex]!;
    const step = stepToward(ctx, next);
    if (step) return step;
  }
  return randomStep(ctx);
}

export function noAction(reason: string): AIActionResult {
  return { intent: null, reason };
}

export function withIntent(intent: ActionIntent, reason?: string): AIActionResult {
  return { intent, reason };
}
