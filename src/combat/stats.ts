import type { SkillId } from '../core/types.js';
import type { Entity } from '../entities/entity.js';
import { getComponent } from '../entities/entity.js';
import type { ContentCatalog } from '../interfaces/items.js';
import type { AugmentPassive } from '../items/augment.js';
import type { CombatBalance } from './balance.js';
import { hasStatus, statusStacks } from './status.js';

export type CombatDerivedStats = {
  meleeAttack: number;
  gunAttack: number;
  evasion: number;
  armorClass: number;
  hackAttack: number;
  iceDefense: number;
  damageMultiplier: number;
  toHitBonus: number;
};

function skillLevel(entity: Entity, skill: SkillId): number {
  return getComponent(entity, 'skills')?.skills[skill]?.level ?? 0;
}

function collectPassives(entity: Entity, catalog: ContentCatalog): AugmentPassive[] {
  const slots = getComponent(entity, 'augment_slots');
  if (!slots) return [];
  const out: AugmentPassive[] = [];
  for (const installed of Object.values(slots.slots)) {
    if (!installed) continue;
    const def = catalog.augments.get(installed.defId);
    if (def) out.push(...def.passives);
  }
  return out;
}

function passiveSum(
  passives: AugmentPassive[],
  filter: (p: AugmentPassive) => boolean,
): number {
  let sum = 0;
  for (const p of passives) {
    if (filter(p)) sum += 'amount' in p ? p.amount : 0;
  }
  return sum;
}

export function deriveCombatStats(
  entity: Entity,
  catalog: ContentCatalog,
  balance: CombatBalance,
  coverEv = 0,
): CombatDerivedStats {
  const stats = getComponent(entity, 'stats');
  const might = stats?.might ?? 0;
  const finesse = stats?.finesse ?? 0;
  const tech = stats?.tech ?? 0;
  const passives = collectPassives(entity, catalog);

  const mightBonus = passiveSum(passives, (p) => p.kind === 'stat_mod' && p.stat === 'might');
  const finesseBonus = passiveSum(passives, (p) => p.kind === 'stat_mod' && p.stat === 'finesse');
  const techBonus = passiveSum(passives, (p) => p.kind === 'stat_mod' && p.stat === 'tech');

  const meleeSkill = skillLevel(entity, 'melee');
  const gunSkill = skillLevel(entity, 'gunplay');
  const evasionSkill = skillLevel(entity, 'evasion');
  const hackSkill = skillLevel(entity, 'hacking');

  const meleeAttack =
    might +
    mightBonus +
    meleeSkill * 2 +
    passiveSum(passives, (p) => p.kind === 'to_hit_mod' && p.against === 'melee');
  const gunAttack =
    finesse +
    finesseBonus +
    gunSkill * 2 +
    passiveSum(passives, (p) => p.kind === 'to_hit_mod' && p.against === 'ranged');

  let evasion =
    finesse +
    finesseBonus +
    evasionSkill * 2 +
    coverEv +
    passiveSum(passives, (p) => p.kind === 'to_hit_mod' && p.against === 'melee');

  let armorClass = passiveSum(passives, (p) => p.kind === 'armor_mod');

  let hackAttack =
    tech +
    techBonus +
    hackSkill * 2 +
    passiveSum(passives, (p) => p.kind === 'to_hit_mod' && p.against === 'hack');

  let iceDefense = tech + techBonus;

  if (hasStatus(entity, 'hacked')) {
    evasion -= balance.HACKED_EV_PENALTY;
    iceDefense -= balance.HACKED_ICE_PENALTY;
  }
  if (hasStatus(entity, 'shield_boost')) {
    armorClass += balance.SHIELD_BOOST_AC;
  }
  if (hasStatus(entity, 'evasion_boost')) {
    evasion += balance.EVASION_BOOST_EV;
  }

  let damageMultiplier = 1;
  for (const p of passives) {
    if (p.kind === 'damage_mod') damageMultiplier += p.amount / 100;
  }
  if (hasStatus(entity, 'augment_overclock')) {
    damageMultiplier *= balance.AUGMENT_OVERCLOCK_DAMAGE_MULT;
  }

  let toHitBonus = 0;
  if (hasStatus(entity, 'glitch')) {
    toHitBonus -= balance.GLITCH_HIT_PENALTY;
  }

  return {
    meleeAttack,
    gunAttack,
    evasion,
    armorClass,
    hackAttack,
    iceDefense,
    damageMultiplier,
    toHitBonus,
  };
}

export function getSkillLevel(entity: Entity, skill: SkillId): number {
  return skillLevel(entity, skill);
}

export function iceDefenseFor(entity: Entity, catalog: ContentCatalog, balance: CombatBalance): number {
  const derived = deriveCombatStats(entity, catalog, balance);
  const monster = getComponent(entity, 'monster_tag');
  if (monster && catalog.enemies) {
    const tech = getComponent(entity, 'stats')?.tech ?? 0;
    return Math.max(derived.iceDefense, Math.floor(tech / 2));
  }
  return derived.iceDefense;
}

export function isElectronicTarget(entity: Entity, catalog: ContentCatalog): boolean {
  const monster = getComponent(entity, 'monster_tag');
  if (!monster || !catalog.enemies) return false;
  const def = catalog.enemies.get(monster.defId);
  if (!def) return false;
  if (def.archetypeId === 'security_drone') return true;
  return def.ai.flags.includes('flying') && def.ai.flags.includes('mindless');
}

export function stunnedTargetBonus(target: Entity, balance: CombatBalance): number {
  const actor = getComponent(target, 'turn_actor');
  if (actor && actor.stunTurns > 0) return balance.STUNNED_TARGET_HIT_BONUS;
  if (hasStatus(target, 'emp') || hasStatus(target, 'emp_burst') || hasStatus(target, 'hacked_lock')) {
    return balance.STUNNED_TARGET_HIT_BONUS;
  }
  return 0;
}

export function overclockStacks(entity: Entity): number {
  return statusStacks(entity, 'augment_overclock');
}
