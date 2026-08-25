import type { Entity } from '../entities/entity.js';
import { getComponent } from '../entities/entity.js';
import type { ContentCatalog } from '../interfaces/items.js';
import type { EnemyAttackDef } from '../enemies/types.js';
import type { DiceRoll } from '../items/content.js';
import type { CombatBalance } from './balance.js';
import { rollDice } from './dice.js';
import type { SerializableRng } from '../core/types.js';

export function findEnemyAttack(
  entity: Entity,
  attackId: string,
  catalog: ContentCatalog,
): { attack: EnemyAttackDef; defId: import('../core/types.js').MonsterDefId } | null {
  const tag = getComponent(entity, 'monster_tag');
  if (!tag || !catalog.enemies) return null;
  const def = catalog.enemies.get(tag.defId);
  if (!def) return null;
  const attack = def.attacks.find((a) => a.id === attackId);
  if (!attack) return null;
  return { attack, defId: tag.defId };
}

export function enemyAttackKind(attack: EnemyAttackDef): string {
  if (attack.kind === 'melee' || attack.kind === 'attack') return 'melee';
  if (attack.kind === 'ranged' || attack.kind === 'fire') return 'ranged';
  if (attack.kind === 'hack') return 'hack';
  return attack.kind;
}

export function enemyAttackDice(
  attack: EnemyAttackDef,
  attacker: Entity,
  balance: CombatBalance,
): DiceRoll {
  const kind = enemyAttackKind(attack);
  const profile = balance.enemyAttacks[kind] ?? balance.enemyAttacks.melee!;
  const stats = getComponent(attacker, 'stats');
  const statVal =
    profile.stat === 'might'
      ? (stats?.might ?? 0)
      : profile.stat === 'finesse'
        ? (stats?.finesse ?? 0)
        : (stats?.tech ?? 0);
  const statBonus = Math.floor(statVal * profile.statScale);

  let bonus = profile.bonus + statBonus;
  if (attack.tags.includes('shock')) bonus += 1;
  if (attack.tags.includes('kinetic')) bonus += 0;

  return { dice: profile.dice, sides: profile.sides, bonus };
}

export function rollEnemyDamage(
  rng: SerializableRng,
  attack: EnemyAttackDef,
  attacker: Entity,
  balance: CombatBalance,
): number {
  const dice = enemyAttackDice(attack, attacker, balance);
  return Math.max(1, rollDice(rng, 'combat_enemy', dice));
}

export function enemyAttackDamageType(attack: EnemyAttackDef): string {
  if (attack.tags.includes('shock')) return 'electric';
  if (attack.tags.includes('glitch')) return 'emp';
  return 'physical';
}

export function enemyAttackSkill(attack: EnemyAttackDef): 'melee' | 'gunplay' | 'hacking' {
  const kind = enemyAttackKind(attack);
  if (kind === 'ranged') return 'gunplay';
  if (kind === 'hack') return 'hacking';
  return 'melee';
}
