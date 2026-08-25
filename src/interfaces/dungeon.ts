import type { FloorState } from '../core/floor.js';
import type { WorldState } from '../core/world.js';
import type { FloorId } from '../core/types.js';
import type { SerializableRng } from '../core/types.js';

/** Map / dungeon generation agent implements. */
export interface IDungeonGenerator {
  /** Generate a new floor from branch config and depth. */
  generateFloor(params: GenerateFloorParams): FloorState;

  /** Place player stairs, branch portals, vault entrances. */
  connectFloor(
    world: WorldState,
    floor: FloorState,
    params: ConnectFloorParams,
  ): void;

  /** Optional: regenerate or restore branch floor on re-entry (Ambiguity A7). */
  onBranchReentry?(world: WorldState, floorId: FloorId): FloorState;
}

export type GenerateFloorParams = {
  branchId: string;
  depth: number;
  floorId: FloorId;
  rng: SerializableRng;
  /** Upstream floor for stair continuity */
  parentFloorId?: FloorId;
};

export type ConnectFloorParams = {
  stairsUp?: boolean;
  stairsDown?: boolean;
  branchPortals?: string[];
};

/** Read-only map queries — map agent implements. */
export interface IMapQuery {
  inBounds(world: WorldState, floorId: FloorId, x: number, y: number): boolean;
  isPassable(world: WorldState, floorId: FloorId, x: number, y: number): boolean;
  hasLineOfSight(
    world: WorldState,
    floorId: FloorId,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): boolean;
  /** Cover modifier for ranged — combat uses result */
  coverAt(world: WorldState, floorId: FloorId, x: number, y: number): 'none' | 'half' | 'full';
  entitiesAt(world: WorldState, floorId: FloorId, x: number, y: number): import('../core/types.js').EntityId[];
}

export type MapMutation =
  | { kind: 'set_tile'; floorId: FloorId; x: number; y: number; tileId: string }
  | { kind: 'add_feature'; floorId: FloorId; feature: import('../core/floor.js').FloorFeature };

/** Map agent may expose mutators separately from queries. */
export interface IMapMutator {
  apply(world: WorldState, mutation: MapMutation): void;
}
