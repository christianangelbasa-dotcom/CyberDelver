/**
 * Save file schema v1 — JSON on disk.
 * See ARCHITECTURE.md §7.
 */

import type { SAVE_SCHEMA_VERSION } from '../core/types.js';
import type {
  EntityId,
  FloorId,
  ItemInstanceId,
  RunMeta,
  SerializableRng,
  WrathState,
} from '../core/types.js';
import type { ComponentKind } from '../entities/components.js';
import type { IdentificationState } from '../core/types.js';
import type { ItemProperties } from '../items/item.js';

/** Root save document. */
export type SaveFileV1 = {
  schemaVersion: typeof SAVE_SCHEMA_VERSION;
  meta: RunMeta;
  clock: SerializedClock;
  playerId: EntityId;
  currentFloorId: FloorId;
  entities: SerializedEntity[];
  itemInstances: SerializedItemInstance[];
  floors: SerializedFloorState[];
  heat: Record<string, number>;
  factionStandings: SerializedFactionStandings;
  exploredMemory: Record<string, SerializedExploredTileSet>;
  rng: SerializableRng;
};

export type SerializedClock = {
  worldAut: number;
  playerTurnIndex: number;
};

export type SerializedEntity = {
  id: EntityId;
  /**
   * Opaque component payloads round-trip verbatim (no per-field save typing).
   * `stats` includes `credits: number` on player — see StatsComponent (ARCHITECTURE §3.5.2).
   */
  components: Partial<Record<ComponentKind, unknown>>;
};

export type SerializedItemInstance = {
  id: ItemInstanceId;
  defId: string;
  quantity: number;
  identified: IdentificationState;
  appearanceSeed: number;
  properties: ItemProperties;
};

export type SerializedFloorState = {
  id: FloorId;
  branchId: string;
  depth: number;
  width: number;
  height: number;
  cells: SerializedFloorCell[];
  features: SerializedFloorFeature[];
};

export type SerializedFloorCell = {
  tileId: string;
  items: ItemInstanceId[];
  flags: string[];
};

export type SerializedFloorFeature = {
  kind: string;
  x: number;
  y: number;
  targetFloorId?: FloorId;
  defId?: string;
};

export type SerializedFactionStandings = {
  entries: SerializedFactionStandingEntry[];
};

export type SerializedFactionStandingEntry = {
  factionId: string;
  standing: number;
  wrath: WrathState;
  unlockedBoonIds: string[];
};

export type SerializedExploredTileSet = {
  encoding: 'coords' | 'rle' | 'bitset';
  data: unknown;
};

/** Supported schema versions for migration routing. */
export type SupportedSaveVersion = typeof SAVE_SCHEMA_VERSION;

export type SaveValidationResult =
  | { ok: true; save: SaveFileV1 }
  | { ok: false; errors: string[] };

/** Stub — save agent implements full round-trip. */
export interface ISaveSerializer {
  serialize(world: import('../core/world.js').WorldState): SaveFileV1;
  deserialize(save: SaveFileV1): import('../core/world.js').WorldState;
  validate(raw: unknown): SaveValidationResult;
}

export const SAVE_FILE_EXTENSION = '.json';
export const SAVE_FILE_PREFIX = 'cyberdelver_save_';
