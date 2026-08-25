import type {
  BehaviorId,
  ColorToken,
  EntityId,
  FactionId,
  FloorId,
  ItemInstanceId,
  MonsterDefId,
  SkillId,
  ThreatBand,
} from '../core/types.js';
import type { InstalledAugment } from '../items/augment.js';

/** Discriminator keys for the component map. */
export type ComponentKind =
  | 'position'
  | 'renderable'
  | 'stats'
  | 'turn_actor'
  | 'player_tag'
  | 'monster_tag'
  | 'inventory'
  | 'equipment'
  | 'augment_slots'
  | 'faction_affiliation'
  | 'ai'
  | 'memory'
  | 'skills'
  | 'status_effects'
  | 'netrunner'
  | 'cyber_corruption'
  | 'item'; // optional ground-item entity pattern (Ambiguity A2)

export type Component =
  | PositionComponent
  | RenderableComponent
  | StatsComponent
  | TurnActorComponent
  | PlayerTag
  | MonsterTag
  | InventoryComponent
  | EquipmentComponent
  | AugmentSlotsComponent
  | FactionAffiliationComponent
  | AIComponent
  | MemoryComponent
  | SkillsComponent
  | StatusEffectsComponent
  | NetrunnerComponent
  | CyberCorruptionComponent
  | ItemComponent;

export type PositionComponent = {
  kind: 'position';
  floorId: FloorId;
  x: number;
  y: number;
};

export type RenderableComponent = {
  kind: 'renderable';
  glyph: string;
  color: ColorToken;
};

/** Run-start credits before chassis/origin bootstrap (Balance agent may override). */
export const DEFAULT_STARTING_CREDITS = 0;

export type StatsComponent = {
  kind: 'stats';
  hp: number;
  maxHp: number;
  /** Base stats before equipment/augments — exact set TBD by combat agent */
  might: number;
  finesse: number;
  tech: number;
  /**
   * Spendable currency (Q3). Player entity only — shops/economy read this field.
   * NPCs/monsters: always 0 (they do not spend credits).
   */
  credits: number;
  /** Derived combat values may be cached here or computed on read */
};

export type TurnActorComponent = {
  kind: 'turn_actor';
  /** 100 = baseline human speed (DCSS parallel) */
  speed: number;
  /** Accumulated action energy; reset semantics in turn pipeline */
  energy: number;
  /** Aut cost multiplier from slow/haste effects */
  actionCostMultiplier: number;
  /** Turns remaining unable to act (stun, jack-in helpless, etc.) */
  stunTurns: number;
};

export type PlayerTag = {
  kind: 'player_tag';
};

export type MonsterTag = {
  kind: 'monster_tag';
  defId: MonsterDefId;
  /** True when this instance is a named unique (DCSS unique-monster parallel). */
  unique?: boolean;
};

export type InventoryComponent = {
  kind: 'inventory';
  /** Ordered list; capacity enforced by IItemResolver */
  itemIds: ItemInstanceId[];
  capacity: number;
};

export type EquipmentSlotKind =
  | 'primary'
  | 'secondary'
  | 'armor'
  | 'implant_aux'
  | 'utility_1'
  | 'utility_2';

export type EquipmentComponent = {
  kind: 'equipment';
  slots: Partial<Record<EquipmentSlotKind, ItemInstanceId>>;
};

/** Slot kinds defined in data/augments/slots.json */
export type AugmentSlotKind = string;

/**
 * Key in AugmentSlotsComponent.slots.
 * - capacity 1 → bare kind (`neural`)
 * - capacity n>1 → `{kind}_{index}` (`neural_0`, `neural_1`)
 */
export type AugmentSlotKey = string;

export type AugmentSlotsComponent = {
  kind: 'augment_slots';
  /** Per-chassis max slots — from chassis content (A8 resolved) */
  slotCapacity: Partial<Record<AugmentSlotKind, number>>;
  slots: Partial<Record<AugmentSlotKey, InstalledAugment>>;
};

export type FactionAffiliationComponent = {
  kind: 'faction_affiliation';
  factionId: FactionId;
  /** Hostility toward other faction ids or 'player' */
  hostility: 'player' | 'neutral' | 'allied' | Record<FactionId, 'hostile' | 'neutral' | 'allied'>;
};

export type AIComponent = {
  kind: 'ai';
  behaviorId: BehaviorId;
  /** Opaque at the ECS boundary; IEnemyAI should treat this as EnemyAIBlackboard. */
  blackboard: Record<string, unknown>;
};

/**
 * Player monster memory — DCSS parallel: seen species stay known (glyph, color,
 * danger) even off-screen, and last-known instance tiles are recalled in fog.
 */
export type MemoryComponent = {
  kind: 'memory';
  knownTypes: MonsterTypeMemory[];
  sightings: MonsterSighting[];
  /** Run-scoped unique lock so named enemies do not respawn. */
  uniqueSpawnLog: UniqueSpawnLog;
};

export type MonsterTypeMemory = {
  defId: MonsterDefId;
  threat: ThreatBand;
  threatRank: number;
  glyph: string;
  color: ColorToken;
  name: string;
  firstSeenFloorId: FloorId;
  firstSeenAut: number;
  timesSeen: number;
  timesKilled: number;
};

/** Last-known position of a specific enemy, including when it left LOS. */
export type MonsterSighting = {
  entityId: EntityId;
  defId: MonsterDefId;
  floorId: FloorId;
  lastKnownX: number;
  lastKnownY: number;
  lastSeenAut: number;
  threat: ThreatBand;
  glyph: string;
  color: ColorToken;
  alive: boolean;
};

export type UniqueSpawnLog = {
  spawned: MonsterDefId[];
  killed: MonsterDefId[];
};

export type SkillEntry = {
  level: number;
  /** XP progress toward next level — training rules Ambiguity A6 */
  progress: number;
};

export type SkillsComponent = {
  kind: 'skills';
  skills: Partial<Record<SkillId, SkillEntry>>;
  /** Unspent skill XP pool if using manual allocation */
  unspentXp: number;
};

export type StatusEffectInstance = {
  effectId: string;
  /** Remaining duration in aut, or turns — combat agent defines */
  remainingAut: number;
  stacks: number;
  sourceId?: EntityId;
};

export type StatusEffectsComponent = {
  kind: 'status_effects';
  effects: StatusEffectInstance[];
};

/** Active when Ambiguity A1 resolved toward tactical overlay or separate plane */
export type NetrunnerComponent = {
  kind: 'netrunner';
  jackedIn: boolean;
  /** Target network id or floor overlay id */
  networkId?: string;
  /** Aut remaining on current hack action */
  hackProgressAut?: number;
};

export type CyberCorruptionComponent = {
  kind: 'cyber_corruption';
  /** 0..max; corruption meter from augment stacking */
  level: number;
  max: number;
};

/** Alternative ground-item representation (Ambiguity A2) */
export type ItemComponent = {
  kind: 'item';
  itemInstanceId: ItemInstanceId;
};
