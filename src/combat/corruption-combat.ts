import type { WorldState } from '../core/world.js';
import type { Entity } from '../entities/entity.js';
import { getComponent } from '../entities/entity.js';
import type { StatsComponent, StatusEffectInstance } from '../entities/components.js';
import type { ContentCatalog } from '../interfaces/items.js';
import type { ContentEffect } from '../items/effects.js';
import { thresholdFor } from '../items/corruption.js';
import { nextFloat } from '../gen/rng.js';
import type { CombatBalance } from './balance.js';
import { applyStatus, getStatus, hasStatus } from './status.js';

const FLICKER_RNG = 'combat_corruption';

/** stacks = statIndex * 10 + magnitude (statIndex 0=might, 1=finesse, 2=tech). */
export function encodeFlickerStacks(statIndex: number, magnitude: number): number {
  return statIndex * 10 + magnitude;
}

export function decodeFlickerStacks(stacks: number): { statIndex: number; magnitude: number } {
  return { statIndex: Math.floor(stacks / 10), magnitude: stacks % 10 };
}

export function revertStatFlicker(entity: Entity, effect: StatusEffectInstance): void {
  const stats = getComponent(entity, 'stats');
  if (!stats) return;
  const { statIndex, magnitude } = decodeFlickerStacks(effect.stacks);
  if (magnitude <= 0) return;
  if (statIndex === 0) stats.might = Math.max(0, stats.might - magnitude);
  else if (statIndex === 1) stats.finesse = Math.max(0, stats.finesse - magnitude);
  else stats.tech = Math.max(0, stats.tech - magnitude);
}

function pickRandomStatIndex(world: WorldState): number {
  return Math.floor(nextFloat(world.rng, FLICKER_RNG) * 3);
}

function drainStat(stats: StatsComponent, pick: number, amount: number): void {
  if (pick === 0) stats.might = Math.max(1, stats.might - amount);
  else if (pick === 1) stats.finesse = Math.max(1, stats.finesse - amount);
  else stats.tech = Math.max(1, stats.tech - amount);
}

function statLabel(pick: number): string {
  if (pick === 0) return 'might';
  if (pick === 1) return 'finesse';
  return 'tech';
}

export function activeCorruptionEffects(entity: Entity, catalog: ContentCatalog): ContentEffect[] {
  const corruption = getComponent(entity, 'cyber_corruption');
  if (!corruption) return [];
  const threshold = thresholdFor(corruption.level, catalog.corruption);
  return threshold?.effects.filter((e) => e.needsCombatLogic) ?? [];
}

export function rollGlitchMisfire(
  world: WorldState,
  entity: Entity,
  catalog: ContentCatalog,
): boolean {
  for (const effect of activeCorruptionEffects(entity, catalog)) {
    if (effect.id !== 'glitch_misfire') continue;
    const chance = typeof effect.params?.chance === 'number' ? effect.params.chance : 0.15;
    if (nextFloat(world.rng, 'combat_corruption') < chance) return true;
  }
  return false;
}

export function rollRandomStun(
  world: WorldState,
  entity: Entity,
  catalog: ContentCatalog,
  _balance: CombatBalance,
): boolean {
  for (const effect of activeCorruptionEffects(entity, catalog)) {
    if (effect.id !== 'random_stun') continue;
    const chance = typeof effect.params?.chance === 'number' ? effect.params.chance : 0.08;
    const durationAut =
      typeof effect.params?.durationAut === 'number' ? effect.params.durationAut : 20;
    if (nextFloat(world.rng, FLICKER_RNG) < chance) {
      applyStatus(entity, 'random_stun', { durationAut, stacks: 1, maxStacks: 1 });
      return true;
    }
  }
  return false;
}

export function tickCorruptionEffects(
  world: WorldState,
  entity: Entity,
  catalog: ContentCatalog,
  balance: CombatBalance,
  autElapsed: number,
): string[] {
  const messages: string[] = [];
  for (const effect of activeCorruptionEffects(entity, catalog)) {
    switch (effect.id) {
      case 'stat_drain':
        tickStatDrain(world, entity, effect, autElapsed, messages);
        break;
      case 'stat_flicker':
        tickStatFlicker(world, entity, effect, autElapsed, messages);
        break;
      case 'forced_glitch_uninstall':
        tickForcedUninstall(world, entity, effect, autElapsed, messages);
        break;
      case 'permanent_stat_drain':
        tickPermanentStatDrain(world, entity, effect, messages);
        break;
      default:
        break;
    }
  }
  void balance;
  return messages;
}

function tickStatDrain(
  world: WorldState,
  entity: Entity,
  effect: ContentEffect,
  autElapsed: number,
  messages: string[],
): void {
  const tickAut = typeof effect.params?.tickAut === 'number' ? effect.params.tickAut : 100;
  if (autElapsed < tickAut) return;
  if (nextFloat(world.rng, 'combat_corruption') > autElapsed / tickAut) return;
  const stats = getComponent(entity, 'stats');
  if (!stats) return;
  const amount = typeof effect.params?.amount === 'number' ? effect.params.amount : 1;
  const pick = pickRandomStatIndex(world);
  drainStat(stats, pick, amount);
  applyStatus(entity, 'corruption_drain', {
    durationAut: 500,
    stacks: 1,
    maxStacks: 1,
    replace: true,
  });
  messages.push('Corruption drains a stat.');
}

function tickStatFlicker(
  world: WorldState,
  entity: Entity,
  effect: ContentEffect,
  _autElapsed: number,
  messages: string[],
): void {
  const intervalAut = typeof effect.params?.intervalAut === 'number' ? effect.params.intervalAut : 80;
  const magnitude = typeof effect.params?.magnitude === 'number' ? effect.params.magnitude : 1;
  const flickerAut = Math.min(20, Math.max(5, Math.floor(intervalAut / 4)));

  // Active lie — wait for scheduler to revert when stat_flicker expires.
  if (hasStatus(entity, 'stat_flicker')) return;

  // Cooldown between proc attempts (remainingAut decremented by scheduler).
  if (getStatus(entity, 'stat_flicker_cd')) return;

  applyStatus(entity, 'stat_flicker_cd', { durationAut: intervalAut, stacks: 1, maxStacks: 1, replace: true });

  if (nextFloat(world.rng, FLICKER_RNG) > 0.3) return;

  const stats = getComponent(entity, 'stats');
  if (!stats) return;

  const pick = pickRandomStatIndex(world);
  if (pick === 0) stats.might += magnitude;
  else if (pick === 1) stats.finesse += magnitude;
  else stats.tech += magnitude;

  applyStatus(entity, 'stat_flicker', {
    durationAut: flickerAut,
    stacks: encodeFlickerStacks(pick, magnitude),
    maxStacks: 999,
    replace: true,
  });
  messages.push('Stats flicker on the HUD.');
}

function tickForcedUninstall(
  world: WorldState,
  entity: Entity,
  effect: ContentEffect,
  autElapsed: number,
  messages: string[],
): void {
  const chancePer100 = typeof effect.params?.chancePer100Aut === 'number' ? effect.params.chancePer100Aut : 0.05;
  const rolls = autElapsed / 100;
  if (nextFloat(world.rng, 'combat_corruption') > chancePer100 * rolls) return;
  const slots = getComponent(entity, 'augment_slots');
  if (!slots) return;
  const keys = Object.keys(slots.slots).filter((k) => slots.slots[k as keyof typeof slots.slots]);
  if (keys.length === 0) return;
  const key = keys[Math.floor(nextFloat(world.rng, 'combat_corruption') * keys.length)]!;
  delete slots.slots[key as keyof typeof slots.slots];
  const stats = getComponent(entity, 'stats');
  if (stats) stats.hp = Math.max(0, stats.hp - 5);
  messages.push('A chip glitches out of its slot!');
}

function tickPermanentStatDrain(
  world: WorldState,
  entity: Entity,
  effect: ContentEffect,
  messages: string[],
): void {
  if (nextFloat(world.rng, 'combat_corruption') > 0.01) return;
  const stats = getComponent(entity, 'stats');
  if (!stats) return;
  const amount = typeof effect.params?.amount === 'number' ? effect.params.amount : 1;
  const pick = pickRandomStatIndex(world);
  drainStat(stats, pick, amount);
  messages.push(`Permanent corruption damage — ${statLabel(pick)} reduced.`);
}
