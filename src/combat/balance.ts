import type { StatId } from '../items/content.js';

export type EnemyAttackProfile = {
  dice: number;
  sides: number;
  bonus: number;
  statScale: number;
  stat: StatId;
};

export type CombatBalance = {
  schemaVersion: 1;
  HIT_BASE: number;
  HIT_SLOPE: number;
  MIN_HIT: number;
  MAX_HIT: number;
  AC_PER_POINT: number;
  STATUS_TICK_INTERVAL: number;
  MIN_SKILL_HIT_PENALTY: number;
  SKILL_TRAIN_PROGRESS: number;
  SKILL_LEVEL_THRESHOLD: number;
  HACK_AUT_COST: number;
  HACK_PARTIAL_HEAT: number;
  HACK_FAIL_HEAT: number;
  HACK_CATASTROPHIC_HEAT: number;
  JACK_IN_AUT_COST: number;
  JACK_OUT_AUT_COST: number;
  BREAK_DOOR_AUT_COST: number;
  BREAK_DOOR_HEAT: number;
  STUNNED_TARGET_HIT_BONUS: number;
  GLITCH_HIT_PENALTY: number;
  AUGMENT_OVERCLOCK_DAMAGE_MULT: number;
  HACKED_EV_PENALTY: number;
  HACKED_ICE_PENALTY: number;
  SHIELD_BOOST_AC: number;
  EVASION_BOOST_EV: number;
  enemyAttacks: Record<string, EnemyAttackProfile>;
  statusDefaults: Record<string, number>;
};

export const DEFAULT_COMBAT_BALANCE: CombatBalance = {
  schemaVersion: 1,
  HIT_BASE: 50,
  HIT_SLOPE: 2,
  MIN_HIT: 5,
  MAX_HIT: 95,
  AC_PER_POINT: 0.05,
  STATUS_TICK_INTERVAL: 10,
  MIN_SKILL_HIT_PENALTY: 5,
  SKILL_TRAIN_PROGRESS: 1,
  SKILL_LEVEL_THRESHOLD: 100,
  HACK_AUT_COST: 12,
  HACK_PARTIAL_HEAT: 10,
  HACK_FAIL_HEAT: 20,
  HACK_CATASTROPHIC_HEAT: 40,
  JACK_IN_AUT_COST: 8,
  JACK_OUT_AUT_COST: 5,
  BREAK_DOOR_AUT_COST: 15,
  BREAK_DOOR_HEAT: 30,
  STUNNED_TARGET_HIT_BONUS: 10,
  GLITCH_HIT_PENALTY: 15,
  AUGMENT_OVERCLOCK_DAMAGE_MULT: 1.2,
  HACKED_EV_PENALTY: 5,
  HACKED_ICE_PENALTY: 3,
  SHIELD_BOOST_AC: 5,
  EVASION_BOOST_EV: 8,
  enemyAttacks: {
    melee: { dice: 1, sides: 6, bonus: 0, statScale: 0.25, stat: 'might' },
    ranged: { dice: 1, sides: 4, bonus: 0, statScale: 0.25, stat: 'finesse' },
    hack: { dice: 1, sides: 4, bonus: 0, statScale: 0.5, stat: 'tech' },
    signal: { dice: 0, sides: 0, bonus: 0, statScale: 0, stat: 'tech' },
  },
  statusDefaults: {
    emp: 30,
    emp_burst: 30,
    hacked_lock: 30,
    hacked: 100,
    trace: 100,
    overheat: 50,
    burn: 50,
    bleed: 50,
    corruption_drain: 500,
    shield_boost: 100,
    evasion_boost: 100,
    augment_overclock: 100,
    glitch: 100,
    stat_flicker: 20,
    stat_flicker_cd: 80,
    random_stun: 20,
  },
};

export function mergeCombatBalance(partial: Partial<CombatBalance>): CombatBalance {
  return { ...DEFAULT_COMBAT_BALANCE, ...partial };
}
