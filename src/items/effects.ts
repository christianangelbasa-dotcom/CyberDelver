/**
 * Data-driven effect vocabulary.
 * Generic kinds are resolved from stats/skills.
 * `needsCombatLogic` kinds are flagged to the Combat Agent — see data/items/combat-flags.json.
 */

export type EffectTarget = 'self' | 'target' | 'aoe' | 'weapon';

/** Effects Combat must implement beyond reading stat/skill mods. */
export const COMBAT_LOGIC_EFFECT_IDS = [
  'emp_burst',
  'overheat',
  'stun_on_hit',
  'knockback',
  'cone_attack',
  'burst_fire',
  'armor_pierce',
  'bleed',
  'hijack_drone',
  'ice_pierce',
  'silent_hack',
  'hack_as_melee',
  'cloak',
  'speed_overclock',
  'weakspot',
  'ice_shield',
  'regeneration',
  'heat_reduction',
  'stat_drain',
  'stat_flicker',
  'glitch_misfire',
  'random_stun',
  'forced_glitch_uninstall',
  'permanent_stat_drain',
  'damage_reduction',
] as const;

export type CombatLogicEffectId = (typeof COMBAT_LOGIC_EFFECT_IDS)[number];

/** Effects IItemResolver / IAugmentRules can apply without a combat special case. */
export const GENERIC_EFFECT_IDS = [
  'stat_mod',
  'skill_mod',
  'speed_mod',
  'heat_mod',
  'hp_max_mod',
  'damage_mod',
  'to_hit_mod',
  'aut_cost_mod',
  'noise_mod',
  'armor_mod',
  'durability_mod',
  'corruption_resist',
] as const;

export type GenericEffectId = (typeof GENERIC_EFFECT_IDS)[number];

export type EffectId = CombatLogicEffectId | GenericEffectId;

export type EffectParams = Record<string, number | string | boolean>;

export type ContentEffect = {
  id: EffectId;
  /** When true, Combat Agent must implement resolution — do not treat as a stat sticker. */
  needsCombatLogic: boolean;
  target?: EffectTarget;
  params?: EffectParams;
};

export function isCombatLogicEffect(id: string): id is CombatLogicEffectId {
  return (COMBAT_LOGIC_EFFECT_IDS as readonly string[]).includes(id);
}
