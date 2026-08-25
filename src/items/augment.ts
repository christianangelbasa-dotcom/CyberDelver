import type { AugmentDefId, SkillId } from '../core/types.js';
import type { ColorToken } from '../core/types.js';
import type { AugmentSlotKind } from '../entities/components.js';
import type { ContentEffect } from './effects.js';
import type { NoiseLevel, SpawnTable, StatId } from './content.js';

/** Runtime installed augment on an entity slot. */
export type InstalledAugment = {
  instanceId: string;
  defId: AugmentDefId;
  /** Cooldowns for active abilities, in aut remaining */
  cooldowns: Record<string, number>;
  /** Per-install rolled variance if any */
  properties: Record<string, unknown>;
};

export type AugmentPassive =
  | { kind: 'stat_mod'; stat: StatId; amount: number }
  | { kind: 'skill_mod'; skill: SkillId; amount: number }
  | { kind: 'armor_mod'; amount: number }
  | { kind: 'damage_mod'; against: 'melee' | 'ranged' | 'hack'; amount: number }
  | { kind: 'to_hit_mod'; against: 'melee' | 'ranged' | 'hack'; amount: number }
  | { kind: 'aut_cost_mod'; against: 'melee' | 'ranged' | 'hack' | 'move'; amount: number }
  | { kind: 'heat_mod'; amount: number }
  | { kind: 'corruption_resist'; amount: number }
  | { kind: 'hp_max_mod'; amount: number }
  | { kind: 'speed_mod'; amount: number };

export type AugmentActive = {
  id: string;
  name: string;
  autCost: number;
  cooldownAut: number;
  heatGenerated: number;
  noiseLevel: NoiseLevel;
  effect: ContentEffect;
};

export type AugmentTrigger = {
  event: 'on_hit' | 'on_crit' | 'on_damage_taken' | 'on_hack' | 'on_kill';
  chance: number;
  cooldownAut: number;
  effect: ContentEffect;
};

/** Reference shape for data/augments/*.json */
export type AugmentDefinition = {
  id: AugmentDefId;
  name: string;
  unknownName: string;
  appearancePool: string;
  glyph: string;
  color: ColorToken;
  slot: AugmentSlotKind;
  tags: AugmentTag[];
  /** Standing deltas on install/use — applied via IAugmentRules + IFactionRules */
  factionHooks?: AugmentFactionHook[];
  corruptionCost: number;
  /** Skill `augment_handling` below this applies an extra corruption surcharge (data, not code). */
  minAugmentHandling: number;
  incompatibleWith: AugmentDefId[];
  identifiedByDefault: boolean;
  spawn: SpawnTable;
  description: string;
  passives: AugmentPassive[];
  actives: AugmentActive[];
  triggers: AugmentTrigger[];
};

export type AugmentTag =
  | 'combat'
  | 'neural'
  | 'stealth'
  | 'hacking'
  | 'illegal'
  | 'purist_banned'
  | 'augment_chip'
  | 'active'
  | 'passive';

export type AugmentFactionHook = {
  factionId: string;
  onInstall?: number;
  onUse?: number;
  onRemove?: number;
};

export type AugmentCatalogFile = {
  schemaVersion: 1;
  entries: AugmentDefinition[];
};

export function createInstalledAugment(
  instanceId: string,
  defId: AugmentDefId,
): InstalledAugment {
  return {
    instanceId,
    defId,
    cooldowns: {},
    properties: {},
  };
}

export function collectAugmentCombatEffects(def: AugmentDefinition): ContentEffect[] {
  const fromActives = def.actives.map((a) => a.effect);
  const fromTriggers = def.triggers.map((t) => t.effect);
  return [...fromActives, ...fromTriggers].filter((e) => e.needsCombatLogic);
}
