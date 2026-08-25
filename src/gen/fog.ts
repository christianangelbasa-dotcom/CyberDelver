import type { FloorId } from '../core/types.js';
import type { ExploredTileSet } from '../core/world.js';

/** Three-state fog for autoexplore / remembered map (design.md Autoexplore). */
export type FogState = 'unexplored' | 'seen' | 'visited';

export type FogBitsetData = {
  width: number;
  height: number;
  /** Packed bytes 0–255, bit i = tile i seen. */
  seen: number[];
  visited: number[];
};

export type FogBitset = {
  encoding: 'bitset';
  data: FogBitsetData;
};

export function createFog(width: number, height: number): FogBitset {
  const bytes = Math.ceil((width * height) / 8);
  return {
    encoding: 'bitset',
    data: {
      width,
      height,
      seen: new Array<number>(bytes).fill(0),
      visited: new Array<number>(bytes).fill(0),
    },
  };
}

export function asFogBitset(set: ExploredTileSet | undefined, width: number, height: number): FogBitset {
  if (set && set.encoding === 'bitset' && isFogData(set.data)) {
    return set as FogBitset;
  }
  return createFog(width, height);
}

function isFogData(data: unknown): data is FogBitsetData {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as FogBitsetData;
  return Array.isArray(d.seen) && Array.isArray(d.visited) && typeof d.width === 'number';
}

function bitIndex(fog: FogBitset, x: number, y: number): { byte: number; mask: number } | null {
  if (x < 0 || y < 0 || x >= fog.data.width || y >= fog.data.height) return null;
  const i = y * fog.data.width + x;
  return { byte: i >> 3, mask: 1 << (i & 7) };
}

function getBit(arr: number[], byte: number, mask: number): boolean {
  return ((arr[byte] ?? 0) & mask) !== 0;
}

function setBit(arr: number[], byte: number, mask: number): void {
  arr[byte] = (arr[byte] ?? 0) | mask;
}

export function getFog(fog: FogBitset, x: number, y: number): FogState {
  const idx = bitIndex(fog, x, y);
  if (!idx) return 'unexplored';
  if (getBit(fog.data.visited, idx.byte, idx.mask)) return 'visited';
  if (getBit(fog.data.seen, idx.byte, idx.mask)) return 'seen';
  return 'unexplored';
}

export function markSeen(fog: FogBitset, x: number, y: number): void {
  const idx = bitIndex(fog, x, y);
  if (!idx) return;
  setBit(fog.data.seen, idx.byte, idx.mask);
}

/** Standing on / autoexploring a tile implies it is also seen. */
export function markVisited(fog: FogBitset, x: number, y: number): void {
  const idx = bitIndex(fog, x, y);
  if (!idx) return;
  setBit(fog.data.seen, idx.byte, idx.mask);
  setBit(fog.data.visited, idx.byte, idx.mask);
}

export function fogForWorld(
  exploredMemory: Map<FloorId, ExploredTileSet>,
  floorId: FloorId,
  width: number,
  height: number,
): FogBitset {
  const existing = exploredMemory.get(floorId);
  const fog = asFogBitset(existing, width, height);
  exploredMemory.set(floorId, fog);
  return fog;
}

const DIRS4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Autoexplore frontier: passable tiles that are not visited and touch a visited tile.
 * Includes seen-but-not-visited (mapped from LOS) and completely unexplored neighbours.
 */
export function listAutoexploreFrontier(
  fog: FogBitset,
  passable: (x: number, y: number) => boolean,
): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = 0; y < fog.data.height; y++) {
    for (let x = 0; x < fog.data.width; x++) {
      if (!passable(x, y)) continue;
      if (getFog(fog, x, y) === 'visited') continue;
      let touchesVisited = false;
      for (const [dx, dy] of DIRS4) {
        if (getFog(fog, x + dx, y + dy) === 'visited' && passable(x + dx, y + dy)) {
          touchesVisited = true;
          break;
        }
      }
      if (touchesVisited) out.push({ x, y });
    }
  }
  return out;
}
