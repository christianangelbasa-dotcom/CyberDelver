import type { AITransition, AIStateMachine, AIStateId } from '../types.js';
import type { AIContext } from './context.js';
import { AI_TUNING } from './context.js';

function matchesTransition(ctx: AIContext, edge: AITransition): boolean {
  const { def, blackboard: bb, world } = ctx;
  const ai = def.ai;

  if (edge.requiresFlag && !ai.flags.includes(edge.requiresFlag)) return false;
  if (edge.requiresFlee && ai.fleeHpPercent === 0) return false;

  switch (edge.when) {
    case 'sees_player':
      return ctx.seesPlayer;
    case 'lost_sight':
      return !ctx.seesPlayer && bb.state === 'aggro';
    case 'hp_below_flee':
      return ai.fleeHpPercent > 0 && ctx.hpPercent <= ai.fleeHpPercent;
    case 'hp_above_flee':
      return ai.fleeHpPercent > 0 && ctx.hpPercent > ai.fleeHpPercent;
    case 'can_shout':
      return (
        ai.flags.includes('shouts') &&
        bb.state === 'aggro' &&
        !bb.shoutedThisAlert &&
        world.clock.worldAut - bb.lastShoutAut >= ai.shoutCooldownAut
      );
    case 'shout_done':
      return false;
    case 'alert_expired':
      return bb.state === 'alert' && world.clock.worldAut >= bb.alertUntilAut;
    case 'cannot_flee':
      return bb.state === 'flee' && !ctx.hasFleePath;
    case 'can_flee':
      return bb.state === 'cornered' && ctx.hasFleePath;
    case 'reached_safety':
      return bb.state === 'flee' && ctx.playerDistance >= AI_TUNING.FLEE_SAFETY_DISTANCE;
    case 'reached_home':
      return bb.state === 'return' && ctx.atHome;
    case 'powered_or_disturbed':
      return bb.state === 'idle' && ctx.playerAdjacent;
    case 'noise_in_range':
    case 'ally_shout':
    case 'packmate_aggro':
      return false;
    case 'cornered_timeout':
      return bb.state === 'cornered' && world.clock.worldAut >= bb.alertUntilAut;
    default:
      return false;
  }
}

function onEnterState(ctx: AIContext, next: AIStateId): void {
  const { blackboard: bb, world } = ctx;

  if (next === 'alert' && bb.state !== 'alert') {
    bb.alertUntilAut = world.clock.worldAut + AI_TUNING.ALERT_DURATION_AUT;
  }
  if (next === 'cornered') {
    bb.alertUntilAut = world.clock.worldAut + AI_TUNING.CORNERED_REEVAL_AUT;
  }
  if (next === 'return' && bb.state === 'alert') {
    bb.shoutedThisAlert = false;
  }
  if (next === 'patrol' && bb.state === 'return') {
    bb.shoutedThisAlert = false;
    bb.respondingTo = null;
  }
}

/** Evaluate transitions in declaration order (data/enemies/ai-states.json). */
export function applyTransitions(ctx: AIContext, machine: AIStateMachine): AIStateId {
  const current = ctx.blackboard.state;

  for (const edge of machine.transitions) {
    if (edge.from !== current && edge.from !== '*') continue;
    if (!matchesTransition(ctx, edge)) continue;
    onEnterState(ctx, edge.to);
    ctx.blackboard.state = edge.to;
    return edge.to;
  }

  return current;
}

/** Side effects when perception updates before transitions. */
export function updatePerception(ctx: AIContext): void {
  const { blackboard: bb, world, playerPos, seesPlayer } = ctx;

  if (seesPlayer && playerPos) {
    bb.lastKnownPlayer = {
      x: playerPos.x,
      y: playerPos.y,
      aut: world.clock.worldAut,
    };
  }
}
