import type { WorldState } from '../core/world.js';
import type { Entity } from '../entities/entity.js';
import { getComponent, requireComponent } from '../entities/entity.js';
import type { ContentCatalog } from '../interfaces/items.js';
import type { IMapQuery } from '../interfaces/dungeon.js';
import type { ContentEffect } from '../items/effects.js';
import type { ItemDefinition, ItemInstance, WeaponProperties } from '../items/item.js';
import type { GameEvent } from '../events/events.js';
import type { CombatBalance } from './balance.js';
import { rollPercent, rollDice } from './dice.js';
import { applyStatus, defaultDuration } from './status.js';
import { isElectronicTarget } from './stats.js';

export type EffectContext = {
  world: WorldState;
  catalog: ContentCatalog;
  map: IMapQuery;
  balance: CombatBalance;
  attacker: Entity;
  target?: Entity;
  weapon?: WeaponProperties;
  weaponInstance?: ItemInstance;
  events: GameEvent[];
};

function paramNum(params: ContentEffect['params'], key: string, fallback: number): number {
  const v = params?.[key];
  return typeof v === 'number' ? v : fallback;
}

function paramBool(params: ContentEffect['params'], key: string, fallback: boolean): boolean {
  const v = params?.[key];
  return typeof v === 'boolean' ? v : fallback;
}

export function mergeWeaponEffects(
  weaponDef: ItemDefinition,
  instance: ItemInstance | undefined,
  catalog: ContentCatalog,
): ContentEffect[] {
  const effects = [...(weaponDef.weapon?.effects ?? [])];
  if (!instance?.properties.mods) return effects;
  for (const modId of instance.properties.mods) {
    const modDef = [...catalog.items.values()].find((d) => d.id === modId);
    if (modDef?.weaponMod?.effects) effects.push(...modDef.weaponMod.effects);
  }
  return effects;
}

export function resolveContentEffects(ctx: EffectContext, effects: ContentEffect[]): void {
  for (const effect of effects) {
    if (!effect.needsCombatLogic) continue;
    resolveCombatLogicEffect(ctx, effect);
  }
}

function resolveCombatLogicEffect(ctx: EffectContext, effect: ContentEffect): void {
  const chance = paramNum(effect.params, 'chance', 1);
  if (chance < 1 && rollPercent(ctx.world.rng, 'combat_effects') > chance * 100) {
    return;
  }

  switch (effect.id) {
    case 'bleed':
      if (ctx.target) {
        applyStatus(ctx.target, 'bleed', {
          durationAut: paramNum(effect.params, 'durationAut', defaultDuration(ctx.balance, 'bleed')),
          stacks: paramNum(effect.params, 'stacks', 1),
          maxStacks: 5,
          sourceId: ctx.attacker.id,
        });
      }
      break;
    case 'stun_on_hit':
      if (ctx.target) {
        applyStatus(ctx.target, 'emp', {
          durationAut: paramNum(effect.params, 'durationAut', 20),
          stacks: 1,
          maxStacks: 1,
          sourceId: ctx.attacker.id,
        });
      }
      break;
    case 'emp_burst':
      applyEmpBurst(ctx, effect);
      break;
    case 'knockback':
      applyKnockback(ctx, effect);
      break;
    case 'armor_pierce':
      // Handled inline during damage — store on ctx via weapon pierce accumulator
      break;
    case 'overheat':
      applyWeaponOverheat(ctx, effect);
      break;
    case 'weakspot':
      // Handled inline during damage calc when flagged
      break;
    default:
      break;
  }
}

function applyEmpBurst(ctx: EffectContext, effect: ContentEffect): void {
  const radius = paramNum(effect.params, 'radius', 1);
  const durationAut = paramNum(effect.params, 'durationAut', defaultDuration(ctx.balance, 'emp_burst'));
  const selfRisk = paramBool(effect.params, 'selfRisk', false);
  const pos = requireComponent(ctx.attacker, 'position');
  const floorId = pos.floorId;

  for (const entity of ctx.world.entities.values()) {
    if (entity.id === ctx.attacker.id && !selfRisk) continue;
    const epos = getComponent(entity, 'position');
    if (!epos || epos.floorId !== floorId) continue;
    const dist = Math.max(Math.abs(epos.x - pos.x), Math.abs(epos.y - pos.y));
    if (dist > radius) continue;
    const valid =
      isElectronicTarget(entity, ctx.catalog) || getComponent(entity, 'augment_slots');
    if (!valid) continue;
    applyStatus(entity, 'emp_burst', {
      durationAut,
      stacks: 1,
      maxStacks: 1,
      sourceId: ctx.attacker.id,
    });
  }

  ctx.events.push({
    type: 'MessageLog',
    message: 'EMP burst ripples through chrome.',
    severity: 'warning',
  });
}

function applyKnockback(ctx: EffectContext, effect: ContentEffect): void {
  if (!ctx.target) return;
  const tiles = paramNum(effect.params, 'tiles', 1);
  const apos = getComponent(ctx.attacker, 'position');
  const tpos = getComponent(ctx.target, 'position');
  if (!apos || !tpos || apos.floorId !== tpos.floorId) return;

  const dx = Math.sign(tpos.x - apos.x);
  const dy = Math.sign(tpos.y - apos.y);
  const nx = tpos.x + dx * tiles;
  const ny = tpos.y + dy * tiles;

  if (!ctx.map.isPassable(ctx.world, tpos.floorId, nx, ny)) return;
  const occupants = ctx.map.entitiesAt(ctx.world, tpos.floorId, nx, ny);
  if (occupants.some((id) => id !== ctx.target!.id)) return;

  const from = { floorId: tpos.floorId, x: tpos.x, y: tpos.y };
  tpos.x = nx;
  tpos.y = ny;
  ctx.events.push({
    type: 'EntityMoved',
    entityId: ctx.target.id,
    from,
    to: { floorId: tpos.floorId, x: nx, y: ny },
  });
}

function applyWeaponOverheat(ctx: EffectContext, effect: ContentEffect): void {
  if (!ctx.weaponInstance) return;
  const heatPerShot = paramNum(effect.params, 'heatPerShot', 1);
  const misfireAt = paramNum(effect.params, 'misfireAt', 100);
  const coolPerWait = paramNum(effect.params, 'coolPerWait', 5);
  void coolPerWait;

  const current = ctx.weaponInstance.properties.weaponHeat ?? 0;
  const next = current + heatPerShot;
  ctx.weaponInstance.properties.weaponHeat = next;

  if (next >= misfireAt) {
    ctx.weaponInstance.properties.weaponHeat = 0;
    const selfDamage = paramNum(effect.params, 'selfDamage', 0);
    if (selfDamage > 0) {
      const stats = getComponent(ctx.attacker, 'stats');
      if (stats) {
        stats.hp = Math.max(0, stats.hp - selfDamage);
        ctx.events.push({
          type: 'EntityDamaged',
          entityId: ctx.attacker.id,
          amount: selfDamage,
          damageType: 'thermal',
        });
      }
    }
    ctx.events.push({
      type: 'MessageLog',
      message: 'Weapon overheats — shot cooks off!',
      severity: 'danger',
    });
  }
}

export function armorPierceFromEffects(effects: ContentEffect[]): number {
  let pierce = 0;
  for (const e of effects) {
    if (e.id === 'armor_pierce') {
      pierce += paramNum(e.params, 'ignoreArmor', paramNum(e.params, 'amount', 0));
    }
    if (e.id === 'weakspot') {
      pierce += paramNum(e.params, 'armorPierce', 0);
    }
  }
  return pierce;
}

export function weaponOverheatMisfire(
  instance: ItemInstance | undefined,
  effects: ContentEffect[],
): boolean {
  if (!instance) return false;
  const heat = instance.properties.weaponHeat ?? 0;
  for (const e of effects) {
    if (e.id !== 'overheat') continue;
    const misfireAt = paramNum(e.params, 'misfireAt', 100);
    if (heat >= misfireAt) return true;
  }
  return false;
}

export function coolWeaponOnWait(instance: ItemInstance | undefined, effects: ContentEffect[]): void {
  if (!instance) return;
  for (const e of effects) {
    if (e.id !== 'overheat') continue;
    const cool = paramNum(e.params, 'coolPerWait', 5);
    const current = instance.properties.weaponHeat ?? 0;
    instance.properties.weaponHeat = Math.max(0, current - cool);
  }
}

export function rollIceDamage(
  world: WorldState,
  iceDamage: import('../items/content.js').DiceRoll,
): number {
  return rollDice(world.rng, 'combat_hack', iceDamage);
}
