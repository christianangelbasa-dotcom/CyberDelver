/**
 * Enemy content schema — Entities & Enemies agent.
 *
 * Combat agent owns hit/miss, damage, and status effects. This module owns
 * stat blocks, AI behavior, spawn tables, and monster memory shape.
 *
 * Content lives in data/enemies/*.json and is loaded via IContentLoader.
 */

import type {
  ActionKind,
  ColorToken,
  DefId,
  FactionId,
  MonsterDefId,
  ThreatBand,
} from '../core/types.js';
import { defId } from '../core/types.js';

export const ENEMY_CONTENT_SCHEMA_VERSION = 1 as const;

/** Five playable-depth archetypes. Glyph/color defaults live in data/enemies/archetypes.json. */
export type EnemyArchetypeId =
  | 'security_drone'
  | 'netrunner'
  | 'cyber_dog'
  | 'corpo_merc'
  | 'black_clinic_experiment';

/**
 * DCSS-parallel AI states.
 * patrol/aggro/flee/call-for-backup are the four player-facing verbs;
 * idle/alert/cornered/return are the supporting SEEK / CORNERED / return-to-post states.
 */
export const AI_STATES = [
  'idle',
  'patrol',
  'alert',
  'aggro',
  'call_for_backup',
  'flee',
  'cornered',
  'return',
] as const;

export type AIStateId = (typeof AI_STATES)[number];

/** IAIRegistry keys used by the depth 1–3 catalog. */
export const ENEMY_BEHAVIOR_IDS = {
  securityDrone: defId('ai.security_drone'),
  cyberDog: defId('ai.cyber_dog'),
  corpoMerc: defId('ai.corpo_merc'),
  netrunner: defId('ai.netrunner'),
  clinicExperiment: defId('ai.clinic_experiment'),
  uniqueHunter: defId('ai.unique_hunter'),
} as const;

/**
 * Call-for-backup until architect promotes `shout` to ActionKind.
 * IEnemyAI emits wait with this payload; IEnemyAI.onNoise fans it out.
 */
export const SHOUT_INTENT = {
  kind: 'wait' as const satisfies ActionKind,
  payloadKey: 'aiVerb',
  payloadValue: 'shout',
};

export type ThreatRating = {
  band: ThreatBand;
  /** 1–10, for sorting and OOD comparison. Uniques typically 8+. */
  rank: number;
};

export type EnemyFlag =
  | 'flying'
  | 'mindless'
  | 'shouts'
  | 'pack'
  | 'erratic'
  | 'unique'
  | 'stationary'
  | 'sees_heat';

/**
 * Attack slot — identity, range, and tags only.
 * Do NOT put damage dice or status-effect payloads here (Combat agent).
 */
export type EnemyAttackDef = {
  id: string;
  kind: Extract<ActionKind, 'attack' | 'fire' | 'hack'> | 'melee' | 'ranged' | 'signal';
  range: number;
  /** Combat agent interprets tags (shock, kinetic, glitch, …). */
  tags: string[];
  /** Default aut cost hint for ActionDescriptor; combat may override. */
  autCost: number;
  noiseLevel: 'silent' | 'quiet' | 'loud' | 'deafening';
  /** States in which IEnemyAI prefers this slot. */
  preferredIn?: AIStateId[];
};

export type PerceptionDef = {
  /** LOS tiles the actor will notice the player. */
  sight: number;
  /** Chebyshev radius for onNoise / shout propagation. */
  hear: number;
};

export type EnemyAIProfile = {
  /** Maps to IAIRegistry behaviorId. */
  behaviorId: DefId;
  initialState: AIStateId;
  perception: PerceptionDef;
  /** 0 = never flees. Compared against hp/maxHp. */
  fleeHpPercent: number;
  shoutRadius: number;
  shoutCooldownAut: number;
  flags: EnemyFlag[];
};

export type EnemySpawnHint = {
  nativeDepth: [number, number];
  branches: string[];
  /** Relative weight inside a native spawn table. */
  weight: number;
  /** If true, only placed via unique / OOD rolls, never native weight. */
  uniqueOnly?: boolean;
};

export type EnemyDefinition = {
  id: MonsterDefId;
  name: string;
  article: 'a' | 'an' | 'the';
  flavor: string;
  archetypeId: EnemyArchetypeId;
  glyph: string;
  color: ColorToken;
  stats: EnemyStatBlock;
  threat: ThreatRating;
  ai: EnemyAIProfile;
  attacks: EnemyAttackDef[];
  factionId: FactionId;
  hostility: 'player' | 'neutral' | 'allied';
  spawn: EnemySpawnHint;
  unique: boolean;
  /** Items agent owns drop contents; this is a cross-ref only. */
  lootTableId?: string;
};

/** Runtime StatsComponent seed — no derived combat math. */
export type EnemyStatBlock = {
  hp: number;
  might: number;
  finesse: number;
  tech: number;
  /** 100 = baseline human. */
  speed: number;
};

export type EnemyArchetype = {
  id: EnemyArchetypeId;
  name: string;
  defaultGlyph: string;
  defaultColor: ColorToken;
  defaultFlags: EnemyFlag[];
  notes: string;
};

export type AITransitionWhen =
  | 'powered_or_disturbed'
  | 'sees_player'
  | 'noise_in_range'
  | 'ally_shout'
  | 'packmate_aggro'
  | 'lost_sight'
  | 'can_shout'
  | 'shout_done'
  | 'hp_below_flee'
  | 'hp_above_flee'
  | 'cannot_flee'
  | 'can_flee'
  | 'reached_safety'
  | 'reached_home'
  | 'alert_expired'
  | 'cornered_timeout';

export type AITransition = {
  from: AIStateId | '*';
  to: AIStateId;
  when: AITransitionWhen;
  /** Skip this edge unless the enemy has the flag. */
  requiresFlag?: EnemyFlag;
  /** Skip this edge if fleeHpPercent === 0. */
  requiresFlee?: boolean;
};

export type AIStateDef = {
  id: AIStateId;
  dcssParallel: string;
  summary: string;
  /** ActionKind the AI prefers while in this state (shout uses wait + payload). */
  preferredAction: ActionKind | 'shout';
};

export type AIStateMachine = {
  id: string;
  states: AIStateDef[];
  transitions: AITransition[];
};

export type SpawnWeightEntry = {
  defId: MonsterDefId;
  weight: number;
  /** Inclusive pack size; omit for always-solo. */
  pack?: [number, number];
};

export type SpawnPopulation = {
  min: number;
  max: number;
  packChance: number;
  maxPackSize: number;
};

export type OutOfDepthRules = {
  /** Chance per generated floor to inject one OOD pick. */
  chance: number;
  /** Extra depth to peek (e.g. [1, 2] means tables at depth+1 or depth+2). */
  depthDelta: [number, number];
};

export type UniqueSpawnRules = {
  chance: number;
  /** Pool of unique defIds eligible on this table. */
  pool: MonsterDefId[];
};

/** Floor population table — distinct from items SpawnTable (per-def depth/weight). */
export type EnemySpawnTable = {
  id: string;
  branchId: string;
  depth: number;
  population: SpawnPopulation;
  entries: SpawnWeightEntry[];
  outOfDepth: OutOfDepthRules;
  uniques: UniqueSpawnRules;
};

/** Heat-threshold packs referenced by data/balance/heat.json effectId (Ambiguity A4). */
export type HeatSpawnPack = {
  effectId: string;
  description: string;
  members: Array<{ defId: MonsterDefId; count: number }>;
};

export type EnemySpawnTableFile = {
  schemaVersion: typeof ENEMY_CONTENT_SCHEMA_VERSION;
  tables: EnemySpawnTable[];
  heatPacks: HeatSpawnPack[];
};

export type EnemyCatalogFile = {
  schemaVersion: typeof ENEMY_CONTENT_SCHEMA_VERSION;
  enemies: EnemyDefinition[];
};

/** Content-loader surface for this domain — IContentLoader should expose it. */
export interface IEnemyCatalog {
  get(id: MonsterDefId): EnemyDefinition | undefined;
  all(): readonly EnemyDefinition[];
  archetype(id: EnemyArchetypeId): EnemyArchetype | undefined;
  spawnTable(branchId: string, depth: number): EnemySpawnTable | undefined;
  heatPack(effectId: string): HeatSpawnPack | undefined;
  stateMachine(): AIStateMachine;
}
