import type { GameClock, HeatState } from './clock.js';
import type {
  EntityId,
  FloorId,
  ItemInstanceId,
  RunMeta,
  SerializableRng,
} from './types.js';
import type { Entity } from '../entities/entity.js';
import type { ItemInstance } from '../items/item.js';
import type { FactionStandingState } from '../factions/standing.js';
import type { FloorState } from './floor.js';

/** Authoritative in-memory game snapshot. See ARCHITECTURE.md §4. */
export type WorldState = {
  meta: RunMeta;
  clock: GameClock;
  heat: HeatState;
  rng: SerializableRng;
  playerId: EntityId;
  currentFloorId: FloorId;
  entities: Map<EntityId, Entity>;
  itemInstances: Map<ItemInstanceId, ItemInstance>;
  floors: Map<FloorId, FloorState>;
  factionStandings: FactionStandingState;
  /** Per-floor explored tile memory for autoexplore / fog-of-war. */
  exploredMemory: Map<FloorId, ExploredTileSet>;
};

/** Compact explored-tile storage — map agent may replace with bitset impl. */
export type ExploredTileSet = {
  /** RLE or bitset encoding; 'coords' acceptable for stub phase. */
  encoding: 'coords' | 'rle' | 'bitset';
  data: unknown;
};

export function createEmptyWorldState(meta: RunMeta, playerId: EntityId, currentFloorId: FloorId): WorldState {
  return {
    meta,
    clock: { worldAut: 0, playerTurnIndex: 0 },
    heat: { byFloor: new Map() },
    rng: { masterSeed: meta.seed, streams: {} },
    playerId,
    currentFloorId,
    entities: new Map(),
    itemInstances: new Map(),
    floors: new Map(),
    factionStandings: { entries: new Map() },
    exploredMemory: new Map(),
  };
}

export function getEntity(world: WorldState, id: EntityId): Entity | undefined {
  return world.entities.get(id);
}

export function getPlayer(world: WorldState): Entity {
  const player = world.entities.get(world.playerId);
  if (!player) {
    throw new Error(`Player entity ${world.playerId} not found`);
  }
  return player;
}

export function getCurrentFloor(world: WorldState): FloorState {
  const floor = world.floors.get(world.currentFloorId);
  if (!floor) {
    throw new Error(`Current floor ${world.currentFloorId} not found`);
  }
  return floor;
}

export function getItemInstance(world: WorldState, id: ItemInstanceId): ItemInstance | undefined {
  return world.itemInstances.get(id);
}
