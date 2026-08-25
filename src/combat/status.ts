import type { EntityId } from '../core/types.js';
import type { Entity } from '../entities/entity.js';
import { getComponent, setComponent } from '../entities/entity.js';
import type { StatusEffectInstance, StatusEffectsComponent } from '../entities/components.js';
import { DEFAULT_CLOCK_CONSTANTS } from '../core/clock.js';
import type { CombatBalance } from './balance.js';

const DOT_EFFECTS = new Set(['overheat', 'burn', 'bleed']);
const STUN_STATUS = new Set(['emp', 'emp_burst', 'hacked_lock', 'random_stun']);

export function ensureStatusComponent(entity: Entity): StatusEffectsComponent {
  let status = getComponent(entity, 'status_effects');
  if (!status) {
    status = { kind: 'status_effects', effects: [] };
    setComponent(entity, status);
  }
  return status;
}

export function hasStatus(entity: Entity, effectId: string): boolean {
  const status = getComponent(entity, 'status_effects');
  return Boolean(status?.effects.some((e) => e.effectId === effectId));
}

export function statusStacks(entity: Entity, effectId: string): number {
  const status = getComponent(entity, 'status_effects');
  const found = status?.effects.find((e) => e.effectId === effectId);
  return found?.stacks ?? 0;
}

export function getStatus(entity: Entity, effectId: string): StatusEffectInstance | undefined {
  return getComponent(entity, 'status_effects')?.effects.find((e) => e.effectId === effectId);
}

export function defaultDuration(balance: CombatBalance, effectId: string): number {
  return balance.statusDefaults[effectId] ?? 50;
}

export function applyStatus(
  entity: Entity,
  effectId: string,
  opts: {
    durationAut: number;
    stacks?: number;
    maxStacks?: number;
    sourceId?: EntityId;
    replace?: boolean;
  },
): void {
  const status = ensureStatusComponent(entity);
  const existing = status.effects.find((e) => e.effectId === effectId);
  const stacks = opts.stacks ?? 1;
  const maxStacks = opts.maxStacks ?? stacks;

  if (existing && !opts.replace) {
    existing.remainingAut = Math.max(existing.remainingAut, opts.durationAut);
    existing.stacks = Math.min(maxStacks, existing.stacks + stacks);
    if (opts.sourceId) existing.sourceId = opts.sourceId;
  } else if (existing && opts.replace) {
    existing.remainingAut = opts.durationAut;
    existing.stacks = Math.min(maxStacks, stacks);
    if (opts.sourceId) existing.sourceId = opts.sourceId;
  } else {
    status.effects.push({
      effectId,
      remainingAut: opts.durationAut,
      stacks: Math.min(maxStacks, stacks),
      sourceId: opts.sourceId,
    });
  }

  if (STUN_STATUS.has(effectId)) {
    applyStunFromAut(entity, opts.durationAut);
  }
}

export function applyStunFromAut(entity: Entity, durationAut: number): void {
  const actor = getComponent(entity, 'turn_actor');
  if (!actor) return;
  const turns = Math.ceil(durationAut / DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST);
  actor.stunTurns = Math.max(actor.stunTurns, turns);
}

export function removeStatus(entity: Entity, effectId: string): void {
  const status = getComponent(entity, 'status_effects');
  if (!status) return;
  status.effects = status.effects.filter((e) => e.effectId !== effectId);
}

export function isDotEffect(effectId: string): boolean {
  return DOT_EFFECTS.has(effectId);
}

export function dotDamageType(effectId: string): string {
  switch (effectId) {
    case 'bleed':
      return 'physical';
    case 'burn':
    case 'overheat':
      return 'thermal';
    default:
      return 'physical';
  }
}

export function computeDotDamage(effect: StatusEffectInstance): number {
  switch (effect.effectId) {
    case 'bleed':
      return effect.stacks * 2;
    case 'burn':
      return effect.stacks * 3;
    case 'overheat':
      return effect.stacks * 2;
    default:
      return 0;
  }
}

export function tickStunTurns(entity: Entity, autElapsed: number): void {
  const actor = getComponent(entity, 'turn_actor');
  if (!actor || actor.stunTurns <= 0) return;
  const turnsElapsed = Math.floor(autElapsed / DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST);
  if (turnsElapsed > 0) {
    actor.stunTurns = Math.max(0, actor.stunTurns - turnsElapsed);
  }
}

export { DOT_EFFECTS, STUN_STATUS };
