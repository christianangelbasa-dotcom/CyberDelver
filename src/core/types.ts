/** Branded ID types — stable across save/load. */

export type EntityId = string & { readonly __brand: 'EntityId' };
export type ItemInstanceId = string & { readonly __brand: 'ItemInstanceId' };
export type FloorId = string & { readonly __brand: 'FloorId' };
export type FactionId = string & { readonly __brand: 'FactionId' };
export type DefId = string & { readonly __brand: 'DefId' };

export function entityId(id: string): EntityId {
  return id as EntityId;
}

export function itemInstanceId(id: string): ItemInstanceId {
  return id as ItemInstanceId;
}

export function floorId(id: string): FloorId {
  return id as FloorId;
}

export function factionId(id: string): FactionId {
  return id as FactionId;
}

export function defId(id: string): DefId {
  return id as DefId;
}

/** Semantic version of save schema. Bump on breaking save changes. */
export const SAVE_SCHEMA_VERSION = 1 as const;
export type SaveSchemaVersion = typeof SAVE_SCHEMA_VERSION;

/** ANSI color token names — UI maps to actual escape codes. */
export type ColorToken =
  | 'default'
  | 'neon_cyan'
  | 'neon_magenta'
  | 'chrome'
  | 'blood'
  | 'static'
  | 'warning'
  | 'corpo_gold'
  | 'sickly_green'
  | 'dim'
  | 'netrunner_blue';

export type Coord = {
  x: number;
  y: number;
};

/** DCSS-style skill identifiers. Content may extend via data files. */
export type SkillId =
  | 'melee'
  | 'gunplay'
  | 'hacking'
  | 'augment_handling'
  | 'stealth'
  | 'evasion';

export type ChassisId = DefId;
export type OriginId = DefId;
export type MonsterDefId = DefId;
export type ItemDefId = DefId;
export type AugmentDefId = DefId;
export type BehaviorId = DefId;

/** Player-facing monster danger — stored on MemoryComponent even off-screen. */
export type ThreatBand = 'trivial' | 'low' | 'moderate' | 'high' | 'extreme' | 'unique';

export type ActionKind =
  | 'move'
  | 'wait'
  | 'attack'
  | 'fire'
  | 'use_item'
  | 'equip'
  | 'unequip'
  | 'pickup'
  | 'drop'
  | 'install_augment'
  | 'remove_augment'
  | 'invoke_augment'
  | 'hack'
  | 'break_door'
  | 'jack_in'
  | 'jack_out'
  | 'invoke_boon'
  | 'autoexplore_step';

export type ActionTarget =
  | { kind: 'entity'; entityId: EntityId }
  | { kind: 'tile'; floorId: FloorId; x: number; y: number }
  | { kind: 'item'; itemInstanceId: ItemInstanceId }
  | { kind: 'direction'; dx: number; dy: number }
  | { kind: 'none' };

export type WrathState = 'none' | 'simmering' | 'active';

export type IdentificationState = boolean | 'partial';

/** Serializable RNG stream counters for deterministic replay. */
export type RngStreams = Record<string, number>;

export type SerializableRng = {
  masterSeed: string;
  streams: RngStreams;
};

export type RunMeta = {
  seed: string;
  createdAt: string;
  playTimeMs: number;
  chassisId?: ChassisId;
  originId?: OriginId;
};
