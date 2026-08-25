import type { WorldState } from '../../core/world.js';
import type { EntityId } from '../../core/types.js';
import type { AIActionResult, IEnemyAI } from '../../interfaces/ai.js';
import { getComponent } from '../../entities/entity.js';
import type { BehaviorProfile } from './profiles.js';
import {
  buildShoutIntent,
  buildWaitIntent,
  noAction,
  patrolStep,
  pickAttack,
  randomStep,
  stepAway,
  stepToward,
  withIntent,
  buildAttackIntent,
} from './actions.js';
import { AI_TUNING, buildContext, chebyshev, persistContext, type AIDeps, type AIContext } from './context.js';
import { applyTransitions, updatePerception } from './transitions.js';

export class StandardEnemyAI implements IEnemyAI {
  constructor(
    private readonly deps: AIDeps,
    private readonly profile: BehaviorProfile,
  ) {}

  chooseAction(world: WorldState, entityId: EntityId): AIActionResult {
    const ctx = buildContext(world, entityId, this.deps.map, this.deps.catalog);
    if (!ctx) return noAction('missing context');

    updatePerception(ctx);
    applyTransitions(ctx, this.deps.catalog.stateMachine());

    const state = ctx.blackboard.state;

    if (state === 'call_for_backup') {
      ctx.blackboard.state = 'aggro';
      ctx.blackboard.shoutedThisAlert = true;
      ctx.blackboard.lastShoutAut = world.clock.worldAut;
      persistContext(ctx);
      return withIntent(buildShoutIntent(entityId), 'call_for_backup');
    }

    let result: AIActionResult;

    switch (state) {
      case 'idle':
        result = withIntent(buildWaitIntent(entityId), 'idle');
        break;
      case 'patrol':
        result = this.moveOrWait(ctx, patrolStep(ctx), 'patrol');
        break;
      case 'alert':
        result = this.alertAction(ctx);
        break;
      case 'aggro':
        result = this.aggroAction(ctx);
        break;
      case 'flee':
        result = this.fleeAction(ctx);
        break;
      case 'cornered':
        result = this.corneredAction(ctx);
        break;
      case 'return':
        result = this.returnAction(ctx);
        break;
      default:
        result = noAction(`unknown state ${state}`);
    }

    persistContext(ctx);
    return result;
  }

  onNoise(
    world: WorldState,
    entityId: EntityId,
    noiseLevel: string,
    sourceId?: EntityId,
  ): void {
    if (sourceId === entityId) return;

    const ctx = buildContext(world, entityId, this.deps.map, this.deps.catalog);
    if (!ctx) return;

    const source = sourceId ? world.entities.get(sourceId) : undefined;
    const sourcePos = source ? getComponent(source, 'position') : undefined;
    if (!source || !sourcePos || sourcePos.floorId !== ctx.pos.floorId) return;

    const dist = chebyshev(ctx.pos, sourcePos);
    const hear =
      noiseLevel === 'deafening'
        ? ctx.def.ai.perception.hear * 2
        : ctx.def.ai.perception.hear;
    if (dist > hear) return;

    const bb = ctx.blackboard;
    const isShout = noiseLevel === 'deafening' || noiseLevel === 'loud';

    if (this.profile.packHunter && isShout && sourceId) {
      const sourceFaction = getComponent(source, 'faction_affiliation');
      const selfFaction = getComponent(ctx.entity, 'faction_affiliation');
      const sameFaction =
        sourceFaction &&
        selfFaction &&
        sourceFaction.factionId === selfFaction.factionId;

      if (sameFaction && (bb.state === 'patrol' || bb.state === 'alert')) {
        bb.state = 'aggro';
        if (ctx.playerPos) {
          bb.lastKnownPlayer = {
            x: ctx.playerPos.x,
            y: ctx.playerPos.y,
            aut: world.clock.worldAut,
          };
        }
        bb.respondingTo = sourceId;
        persistContext(ctx);
        return;
      }
    }

    if (bb.state === 'idle' && (isShout || ctx.playerAdjacent)) {
      bb.state = 'alert';
      bb.alertUntilAut = world.clock.worldAut + AI_TUNING.ALERT_DURATION_AUT;
      bb.lastKnownPlayer = {
        x: sourcePos.x,
        y: sourcePos.y,
        aut: world.clock.worldAut,
      };
      persistContext(ctx);
      return;
    }

    if (bb.state === 'patrol' || bb.state === 'return') {
      if (isShout && ctx.def.ai.flags.includes('shouts')) {
        bb.state = 'alert';
      } else if (bb.state === 'patrol') {
        bb.state = 'alert';
      }
      bb.alertUntilAut = world.clock.worldAut + AI_TUNING.ALERT_DURATION_AUT;
      bb.lastKnownPlayer = {
        x: sourcePos.x,
        y: sourcePos.y,
        aut: world.clock.worldAut,
      };
      persistContext(ctx);
    }
  }

  private alertAction(ctx: AIContext): AIActionResult {
    const target = ctx.blackboard.lastKnownPlayer ?? ctx.playerPos;
    if (!target) return withIntent(buildWaitIntent(ctx.entityId), 'alert-wait');
    return this.moveOrWait(ctx, stepToward(ctx, target), 'alert-seek');
  }

  private aggroAction(ctx: AIContext): AIActionResult {
    if (this.profile.erratic && Math.random() < 0.35) {
      const erratic = randomStep(ctx);
      if (erratic) return withIntent(erratic, 'aggro-erratic');
    }

    const attack = pickAttack(ctx, this.deps.map, {
      preferHack: this.profile.preferHack,
      state: 'aggro',
    });
    if (attack && ctx.seesPlayer) {
      return withIntent(
        buildAttackIntent(ctx.entityId, ctx.world.playerId, attack),
        `aggro-${attack.id}`,
      );
    }

    if (ctx.playerPos) {
      return this.moveOrWait(ctx, stepToward(ctx, ctx.playerPos), 'aggro-chase');
    }

    return withIntent(buildWaitIntent(ctx.entityId), 'aggro-wait');
  }

  private fleeAction(ctx: AIContext): AIActionResult {
    const attack = pickAttack(ctx, this.deps.map, {
      preferHack: this.profile.preferHack,
      state: 'flee',
    });
    if (attack && ctx.seesPlayer && ctx.playerDistance <= attack.range) {
      return withIntent(
        buildAttackIntent(ctx.entityId, ctx.world.playerId, attack),
        `flee-${attack.id}`,
      );
    }

    if (ctx.playerPos) {
      return this.moveOrWait(ctx, stepAway(ctx, ctx.playerPos), 'flee');
    }

    return withIntent(buildWaitIntent(ctx.entityId), 'flee-wait');
  }

  private corneredAction(ctx: AIContext): AIActionResult {
    const attack = pickAttack(ctx, this.deps.map, {
      preferHack: this.profile.preferHack,
      state: 'cornered',
    });
    if (attack && ctx.seesPlayer) {
      return withIntent(
        buildAttackIntent(ctx.entityId, ctx.world.playerId, attack),
        `cornered-${attack.id}`,
      );
    }
    return withIntent(buildWaitIntent(ctx.entityId), 'cornered');
  }

  private returnAction(ctx: AIContext): AIActionResult {
    const home = ctx.blackboard.home;
    if (home) {
      return this.moveOrWait(ctx, stepToward(ctx, home), 'return-home');
    }
    return this.moveOrWait(ctx, patrolStep(ctx), 'return-patrol');
  }

  private moveOrWait(
    ctx: AIContext,
    move: import('../../events/events.js').ActionIntent | null,
    reason: string,
  ): AIActionResult {
    if (move) return withIntent(move, reason);
    return withIntent(buildWaitIntent(ctx.entityId), `${reason}-blocked`);
  }
}

export function createStandardAI(deps: AIDeps, profile: BehaviorProfile): IEnemyAI {
  return new StandardEnemyAI(deps, profile);
}
