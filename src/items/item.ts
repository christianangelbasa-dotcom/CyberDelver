import type {
  DefId,
  IdentificationState,
  ItemDefId,
  ItemInstanceId,
} from '../core/types.js';

/** Runtime item instance — serialized in saves. */
export type ItemInstance = {
  id: ItemInstanceId;
  defId: ItemDefId;
  quantity: number;
  identified: IdentificationState;
  /** Seed for unidentified appearance / fake stats */
  appearanceSeed: number;
  /** Rolled mods, durability, ammo — shape owned by items agent */
  properties: ItemProperties;
};

/** Extensible property bag; combat/items agents narrow per defId. */
export type ItemProperties = {
  durability?: number;
  ammo?: number;
  /** Applied weapon mod def ids */
  mods?: DefId[];
  /** Unknown until identified */
  hiddenProperties?: Record<string, unknown>;
};

/** Reference shape for data/items/*.json — loaded via IContentLoader */
export type ItemDefinition = {
  id: ItemDefId;
  name: string;
  /** Unidentified display name */
  unknownName: string;
  glyph: string;
  tags: ItemTag[];
  equipSlot?: import('../entities/components.js').EquipmentSlotKind;
  stackable: boolean;
  baseProperties: Record<string, unknown>;
};

export type ItemTag =
  | 'weapon'
  | 'armor'
  | 'consumable'
  | 'scanner'
  | 'ammo'
  | 'mod'
  | 'quest'
  | 'augment_chip';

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
