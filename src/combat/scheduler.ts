import type { WorldState } from '../core/world.js';
import type { GameEvent } from '../events/events.js';
import type { IStatusEffectScheduler, StatusTickResult } from '../interfaces/combat.js';
import type { ContentCatalog } from '../interfaces/items.js';
import { getComponent } from '../entities/entity.js';
import { DEFAULT_COMBAT_BALANCE, type CombatBalance } from './balance.js';
import { tickCorruptionEffects, revertStatFlicker } from './corruption-combat.js';
import {
  computeDotDamage,
  dotDamageType,
  isDotEffect,
  removeStatus,
  tickStunTurns,
} from './status.js';

export type StatusEffectSchedulerDeps = {
  catalog: ContentCatalog;
  balance?: CombatBalance;
};

function applyDotDamage(
  world: WorldState,
  events: GameEvent[],
  entityId: import('../core/types.js').EntityId,
  amount: number,
  damageType: string,
): void {
  const entity = world.entities.get(entityId);
  if (!entity) return;
  const stats = getComponent(entity, 'stats');
  if (!stats) return;
  stats.hp = Math.max(0, stats.hp - amount);
  events.push({
    type: 'EntityDamaged',
    entityId,
    amount,
    damageType,
  });
  if (stats.hp <= 0) {
    events.push({ type: 'EntityDied', entityId });
  }
}

function applyRegeneration(
  world: WorldState,
  events: GameEvent[],
  entityId: import('../core/types.js').EntityId,
  amount: number,
): void {
  const entity = world.entities.get(entityId);
  if (!entity) return;
  const stats = getComponent(entity, 'stats');
  if (!stats) return;
  const before = stats.hp;
  stats.hp = Math.min(stats.maxHp, stats.hp + amount);
  const healed = stats.hp - before;
  if (healed > 0) {
    events.push({
      type: 'EntityDamaged',
      entityId,
      amount: -healed,
      damageType: 'heal',
    });
  }
}

export class StatusEffectScheduler implements IStatusEffectScheduler {
  private readonly balance: CombatBalance;

  constructor(private readonly deps: StatusEffectSchedulerDeps) {
    this.balance = deps.balance ?? DEFAULT_COMBAT_BALANCE;
  }

  tickThroughAut(world: WorldState, fromAut: number, toAut: number): StatusTickResult {
    const events: GameEvent[] = [];
    const step = this.balance.STATUS_TICK_INTERVAL;
    let t = fromAut;
    let elapsed = 0;

    while (t < toAut) {
      const chunk = Math.min(step, toAut - t);
      t += chunk;
      elapsed += chunk;

      for (const entity of world.entities.values()) {
        tickStunTurns(entity, chunk);

        const status = getComponent(entity, 'status_effects');
        if (status) {
          for (const effect of [...status.effects]) {
            if (isDotEffect(effect.effectId)) {
              const dmg = computeDotDamage(effect);
              if (dmg > 0) {
                applyDotDamage(world, events, entity.id, dmg, dotDamageType(effect.effectId));
              }
            }

            if (effect.effectId === 'augment_overclock') {
              // Overclock adds overheat stack per tick interval (combat.md §6)
              const existing = status.effects.find((e) => e.effectId === 'overheat');
              if (existing) {
                existing.stacks = Math.min(10, existing.stacks + 1);
              } else {
                status.effects.push({
                  effectId: 'overheat',
                  remainingAut: this.balance.statusDefaults.overheat ?? 50,
                  stacks: 1,
                });
              }
            }

            effect.remainingAut -= chunk;
            if (effect.remainingAut <= 0) {
              if (effect.effectId === 'stat_flicker') {
                revertStatFlicker(entity, effect);
              }
              removeStatus(entity, effect.effectId);
              if (effect.effectId === 'corruption_drain') {
                restoreCorruptionDrainStats(entity);
              }
            }
          }
        }

        this.tickInstalledRegeneration(world, entity, events, chunk);

        const corruptionMsgs = tickCorruptionEffects(
          world,
          entity,
          this.deps.catalog,
          this.balance,
          chunk,
        );
        for (const msg of corruptionMsgs) {
          events.push({ type: 'MessageLog', message: msg, severity: 'warning' });
        }
      }
    }

    return { events, autConsumed: elapsed };
  }

  private tickInstalledRegeneration(
    world: WorldState,
    entity: import('../entities/entity.js').Entity,
    events: GameEvent[],
    autElapsed: number,
  ): void {
    const slots = getComponent(entity, 'augment_slots');
    if (!slots) return;

    for (const installed of Object.values(slots.slots)) {
      if (!installed) continue;
      const def = this.deps.catalog.augments.get(installed.defId);
      if (!def) continue;

      const regenTrigger = def.triggers.find((t) => t.effect.id === 'regeneration');
      const regenActive = def.actives.find((a) => a.effect.id === 'regeneration');
      const regen = regenTrigger?.effect ?? regenActive?.effect;
      if (!regen) continue;

      const perAut = typeof regen.params?.perAut === 'number' ? regen.params.perAut : 0.05;
      if (perAut > 0) {
        applyRegeneration(world, events, entity.id, Math.max(1, Math.floor(perAut * autElapsed)));
      }
    }
  }
}

function restoreCorruptionDrainStats(entity: import('../entities/entity.js').Entity): void {
  const stats = getComponent(entity, 'stats');
  if (!stats) return;
  stats.might += 1;
  stats.finesse += 1;
  stats.tech += 1;
}

export function createStatusEffectScheduler(deps: StatusEffectSchedulerDeps): StatusEffectScheduler {
  return new StatusEffectScheduler(deps);
}
