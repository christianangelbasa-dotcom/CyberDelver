import type {
  DefId,
  IdentificationState,
  ItemDefId,
  ItemInstanceId,
  SkillId,
} from '../core/types.js';
import type { ColorToken } from '../core/types.js';
import type { EquipmentSlotKind } from '../entities/components.js';
import type { ContentEffect } from './effects.js';
import type { DiceRoll, Handedness, NoiseLevel, SpawnTable, DamageType } from './content.js';

/** Runtime item instance — serialized in saves. */
export type ItemInstance = {
  id: ItemInstanceId;
  defId: ItemDefId;
  quantity: number;
  identified: IdentificationState;
  /** Seed for unidentified appearance / fake stats */
  appearanceSeed: number;
  /** Rolled mods, durability, ammo — never store unidentified true stats here. */
  properties: ItemProperties;
};

export type ItemProperties = {
  durability?: number;
  ammo?: number;
  /** Applied weapon mod def ids */
  mods?: DefId[];
  /** Successful use-identify counter toward rules.usesToFullyIdentify */
  useIdentifyCount?: number;
  /** Per-weapon cook-off meter — combat agent; not floor Heat (combat-consumption §11). */
  weaponHeat?: number;
};

/** Weapon block — melee, ranged, or a hacking tool that also swings. */
export type WeaponProperties = {
  skill: SkillId;
  damage: DiceRoll;
  damageType: DamageType;
  toHitBonus: number;
  autCost: number;
  range: number;
  /** Below this skill level, Combat applies to-hit / delay penalty. */
  minSkill: number;
  noiseLevel: NoiseLevel;
  heatGenerated: number;
  handed: Handedness;
  durability: number;
  ammoType?: ItemDefId | string;
  ammoCapacity?: number;
  effects: ContentEffect[];
};

/** Hacking-tool block — keyed to skill `hacking`. Ambiguity A1: target is entity/tile in LOS. */
export type HackToolProperties = {
  skill: SkillId;
  iceDamage: DiceRoll;
  range: number;
  autCost: number;
  minSkill: number;
  noiseLevel: NoiseLevel;
  heatGenerated: number;
  heatOnFail: number;
  effects: ContentEffect[];
};

export type ConsumableProperties = {
  uses: number;
  autCost: number;
  /** `identify_item` = Diagnostic Kit scan. Other ids are future consumables. */
  effectId: 'identify_item' | string;
  target: 'item' | 'self' | 'tile';
  heatGenerated: number;
  noiseLevel: NoiseLevel;
};

export type AmmoProperties = {
  ammoType: string;
  stackMax: number;
};

export type WeaponModProperties = {
  /** Compatible weapon categories, or ['*'] for any. */
  compatibleCategories: ItemCategory[] | ['*'];
  effects: ContentEffect[];
};

export type ItemCategory =
  | 'melee'
  | 'ranged'
  | 'hacking_tool'
  | 'consumable'
  | 'ammo'
  | 'weapon_mod'
  | 'augment_chip';

/** Reference shape for data/items/*.json — loaded via IContentLoader */
export type ItemDefinition = {
  id: ItemDefId;
  name: string;
  /** Unidentified display name fallback; run appearance pool may override. */
  unknownName: string;
  /** Appearance pool id in data/items/identification.json */
  appearancePool: string;
  glyph: string;
  color: ColorToken;
  tags: ItemTag[];
  category: ItemCategory;
  /** Primary skill this item trains / checks. Weapons and hacking tools require this. */
  skill?: SkillId;
  equipSlot?: EquipmentSlotKind;
  stackable: boolean;
  identifiedByDefault: boolean;
  spawn: SpawnTable;
  description: string;
  weapon?: WeaponProperties;
  hack?: HackToolProperties;
  consumable?: ConsumableProperties;
  ammo?: AmmoProperties;
  weaponMod?: WeaponModProperties;
};

export type ItemTag =
  | 'weapon'
  | 'armor'
  | 'consumable'
  | 'scanner'
  | 'ammo'
  | 'mod'
  | 'quest'
  | 'augment_chip'
  | 'hacking_tool'
  | 'melee'
  | 'ranged'
  | 'two_handed'
  | 'illegal';

export type ItemCatalogFile = {
  schemaVersion: 1;
  entries: ItemDefinition[];
};

export function createItemInstance(
  id: ItemInstanceId,
  defId: ItemDefId,
  appearanceSeed: number,
  quantity = 1,
): ItemInstance {
  return {
    id,
    defId,
    quantity,
    identified: false,
    appearanceSeed,
    properties: {},
  };
}

export function createIdentifiedItemInstance(
  id: ItemInstanceId,
  def: ItemDefinition,
  appearanceSeed: number,
  quantity = 1,
): ItemInstance {
  return {
    id,
    defId: def.id,
    quantity,
    identified: def.identifiedByDefault ? true : false,
    appearanceSeed,
    properties: {
      durability: def.weapon?.durability,
      ammo: def.weapon?.ammoCapacity,
    },
  };
}
