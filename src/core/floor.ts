import type { FloorId, ItemInstanceId } from './types.js';

/** Map topology for one dungeon floor. Populated by IDungeonGenerator. */
export type FloorState = {
  id: FloorId;
  /** Branch label, e.g. 'undercity', 'server_vaults'. */
  branchId: string;
  depth: number;
  width: number;
  height: number;
  /** Row-major index: index = y * width + x */
  cells: FloorCell[];
  /** Stairs, portals, shops — ids reference content definitions. */
  features: FloorFeature[];
};

export type FloorCell = {
  /** Tile type id from data/floors/tiles.json */
  tileId: string;
  /** Items on ground — see Ambiguity A2 in ARCHITECTURE.md */
  items: ItemInstanceId[];
  /** Optional environmental flags */
  flags: TileFlag[];
};

export type TileFlag =
  | 'blocked'
  | 'cover'
  | 'hazard'
  | 'liquid'
  | 'transparent';

export type FloorFeature = {
  kind: 'stairs_up' | 'stairs_down' | 'branch_portal' | 'shop' | 'vault_entrance';
  x: number;
  y: number;
  targetFloorId?: FloorId;
  defId?: string;
};

export function cellIndex(floor: FloorState, x: number, y: number): number {
  return y * floor.width + x;
}

export function getCell(floor: FloorState, x: number, y: number): FloorCell | undefined {
  if (x < 0 || y < 0 || x >= floor.width || y >= floor.height) return undefined;
  return floor.cells[cellIndex(floor, x, y)];
}

export function inBounds(floor: FloorState, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < floor.width && y < floor.height;
}
