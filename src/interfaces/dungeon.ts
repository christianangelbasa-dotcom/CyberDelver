import type { FloorState } from '../core/floor.js';
import type { WorldState } from '../core/world.js';
import type { FloorId } from '../core/types.js';
import type { SerializableRng } from '../core/types.js';
import type { ActionIntent, ActionDescriptor, GameEvent } from '../events/events.js';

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
  /**
   * Cover at defender tile. Combat maps to EV bonus (docs/combat-consumption.md §9):
   * none=0, half=8, full=15 — no separate coverModifier API.
   */
  coverAt(world: WorldState, floorId: FloorId, x: number, y: number): 'none' | 'half' | 'full';
  entitiesAt(world: WorldState, floorId: FloorId, x: number, y: number): import('../core/types.js').EntityId[];
  /** Validates move, wait, autoexplore_step — ARCHITECTURE.md §2.3.1 */
  canPerform(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string };
  /** Optional — map agent implements move/wait resolution */
  describeAction?(world: WorldState, intent: ActionIntent): ActionDescriptor | null;
  resolve?(world: WorldState, intent: ActionIntent): { events: GameEvent[]; autCostOverride?: number; heatOverride?: number };
}

export type MapMutation =
  | { kind: 'set_tile'; floorId: FloorId; x: number; y: number; tileId: string }
  | { kind: 'add_feature'; floorId: FloorId; feature: import('../core/floor.js').FloorFeature };

/** Map agent may expose mutators separately from queries. */
export interface IMapMutator {
  apply(world: WorldState, mutation: MapMutation): void;
}
