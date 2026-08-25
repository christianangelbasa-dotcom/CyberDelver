import type { FloorFeature, FloorState, FloorCell } from '../core/floor.js';
import { getCell } from '../core/floor.js';
import type { FloorId } from '../core/types.js';
import { floorId } from '../core/types.js';
import type { WorldState } from '../core/world.js';
import type {
  ConnectFloorParams,
  GenerateFloorParams,
  IDungeonGenerator,
} from '../interfaces/dungeon.js';
import type { FloorContent, BranchConfig } from './content.js';
import {
  allPassable,
  carveToRegion,
  floodPassable,
  generateBsp,
  getKind,
  idx,
  inGrid,
  neighbors4,
  roomCenterOf,
  setKind,
  type GenGrid,
  type Room,
} from './bsp.js';
import { nextBool, nextFloat, nextInt, pick, pickWeighted, type Weighted } from './rng.js';
import { spawnBudget, depthTableEntries, type SpawnBudget } from './spawn-density.js';
import { resolveTile } from './tiles.js';
import {
  vaultConnectPoints,
  vaultEligible,
  vaultCells,
  type VaultDef,
} from './vaults.js';

export const STREAM_DUNGEON = 'dungeon';
export const STREAM_VAULT = 'vault';
export const STREAM_SPAWN = 'spawn';
export const STREAM_FURNISH = 'furnish';

export function makeFloorId(branchId: string, depth: number): FloorId {
  return floorId(`${branchId}:${depth}`);
}

export function parseFloorId(id: FloorId | string): { branchId: string; depth: number } {
  const s = String(id);
  const i = s.lastIndexOf(':');
  if (i <= 0) throw new Error(`Invalid FloorId '${s}'`);
  const depth = Number(s.slice(i + 1));
  if (!Number.isFinite(depth)) throw new Error(`Invalid FloorId depth '${s}'`);
  return { branchId: s.slice(0, i), depth };
}

export type LootSlot = { x: number; y: number; tableId: string };
export type SpawnSlot = {
  x: number;
  y: number;
  monsterId: string;
  source: 'depth' | 'vault' | 'heat';
};
export type PlacedVault = { id: string; name: string; x: number; y: number };

export type FloorGenMeta = {
  spawnBudget: SpawnBudget;
  spawnSlots: SpawnSlot[];
  lootSlots: LootSlot[];
  vaults: PlacedVault[];
};

export type GeneratedFloor = {
  floor: FloorState;
  meta: FloorGenMeta;
};

type Overlay = {
  tileId: string[];
  vaultMask: boolean[];
};

/**
 * Procedural dungeon generator (DCSS-parallel: BSP rooms + YAML vaults + branch stairs).
 * See docs/generation.md.
 */
export class DungeonGenerator implements IDungeonGenerator {
  lastMeta: FloorGenMeta | null = null;
  private uniquePlaced = new Set<string>();
  private portalsPlaced = new Set<string>();

  constructor(private readonly content: FloorContent) {}

  resetRun(): void {
    this.uniquePlaced.clear();
    this.portalsPlaced.clear();
    this.lastMeta = null;
  }

  generateFloor(params: GenerateFloorParams): FloorState {
    return this.generateDetailed(params).floor;
  }

  generateDetailed(params: GenerateFloorParams): GeneratedFloor {
    const branch = this.requireBranch(params.branchId);
    const { width, height } = branch.mapSize;
    const rngFns = {
      nextInt: (min: number, max: number) => nextInt(params.rng, STREAM_DUNGEON, min, max),
      nextBool: (chance = 0.5) => nextBool(params.rng, STREAM_DUNGEON, chance),
    };

    const { grid, rooms } = generateBsp(width, height, branch.bsp, rngFns);
    const overlay = bakeBaseOverlay(grid, branch, this.content);

    const vaults = this.placeVaults(grid, overlay, rooms, branch, params);
    this.repairConnectivity(grid, rooms, rngFns);
    syncOverlayPassable(grid, overlay, branch, this.content);

    const features: FloorFeature[] = [];
    this.placeStairs(grid, overlay, rooms, branch, params, features);
    this.placeBranchPortals(grid, overlay, rooms, branch, params, features);
    this.furnish(grid, overlay, branch, params);

    const cells = this.bakeCells(grid, overlay, width, height);
    const floor: FloorState = {
      id: params.floorId,
      branchId: params.branchId,
      depth: params.depth,
      width,
      height,
      cells,
      features,
    };

    const budget = spawnBudget({
      heatFile: this.content.heatSpawn,
      heat: 0,
      depth: params.depth,
      baseCount: branch.spawn.baseCount,
      perDepth: branch.spawn.perDepth,
      heatResponse: branch.spawn.heatResponse,
    });
        const lootSlots = collectLootFromVaults(vaults);
    const spawnSlots = this.placeSpawnSlots(floor, overlay, vaults, branch, params, budget.baseCount);

    const meta: FloorGenMeta = {
      spawnBudget: budget,
      spawnSlots,
      lootSlots,
      vaults: vaults.map((v) => ({ id: v.def.id, name: v.def.name, x: v.x, y: v.y })),
    };
    this.lastMeta = meta;
    return { floor, meta };
  }

  connectFloor(world: WorldState, floor: FloorState, params: ConnectFloorParams): void {
    const branch = this.requireBranch(floor.branchId);
    for (const feature of floor.features) {
      if (feature.kind === 'stairs_down') {
        if (params.stairsDown === false || floor.depth >= branch.depths.max) {
          feature.targetFloorId = undefined;
        } else {
          feature.targetFloorId = makeFloorId(floor.branchId, floor.depth + 1);
        }
      }
      if (feature.kind === 'stairs_up') {
        if (params.stairsUp === false) {
          feature.targetFloorId = undefined;
        } else if (floor.depth > branch.depths.min) {
          feature.targetFloorId = makeFloorId(floor.branchId, floor.depth - 1);
        }
      }
      if (feature.kind === 'branch_portal' && feature.defId) {
        const allow = !params.branchPortals || params.branchPortals.includes(feature.defId);
        feature.targetFloorId = allow ? makeFloorId(feature.defId, 1) : undefined;
      }
    }
    world.floors.set(floor.id, floor);
  }

  onBranchReentry(world: WorldState, floorIdValue: FloorId): FloorState {
    const existing = world.floors.get(floorIdValue);
    if (existing) return existing;
    const { branchId, depth } = parseFloorId(floorIdValue);
    return this.generateFloor({
      branchId,
      depth,
      floorId: floorIdValue,
      rng: world.rng,
    });
  }

  private requireBranch(id: string): BranchConfig {
    const branch = this.content.branches.get(id);
    if (!branch) throw new Error(`Unknown branch '${id}'`);
    return branch;
  }

  private placeVaults(
    grid: GenGrid,
    overlay: Overlay,
    rooms: Room[],
    branch: BranchConfig,
    params: GenerateFloorParams,
  ): { def: VaultDef; x: number; y: number }[] {
    const placed: { def: VaultDef; x: number; y: number }[] = [];
    const eligible = this.content.vaults.filter((v) =>
      vaultEligible(v, params.branchId, params.depth, branch.vaultTags),
    );
    const count = nextInt(params.rng, STREAM_VAULT, branch.vaultCount.min, branch.vaultCount.max);
    const usedThisFloor = new Set<string>();

    for (let n = 0; n < count; n++) {
      const pool = eligible.filter((v) => !usedThisFloor.has(v.id) && (!v.unique || !this.uniquePlaced.has(v.id)));
      if (pool.length === 0) break;
      const weighted: Weighted<VaultDef>[] = pool.map((item) => ({ item, weight: item.weight }));
      const vault = pickWeighted(params.rng, STREAM_VAULT, weighted);
      if (nextFloat(params.rng, STREAM_VAULT) > vault.chance) continue;
      const pos = findVaultPosition(grid, overlay, vault, params);
      if (!pos) continue;
      stampVault(grid, overlay, vault, pos.x, pos.y, branch, this.content);
      usedThisFloor.add(vault.id);
      if (vault.unique) this.uniquePlaced.add(vault.id);
      placed.push({ def: vault, x: pos.x, y: pos.y });
      connectVault(grid, vault, pos.x, pos.y, rooms, params);
    }
    return placed;
  }

  private repairConnectivity(grid: GenGrid, rooms: Room[], rngFns: { nextInt(min: number, max: number): number; nextBool(chance?: number): boolean }): void {
    const origin = rooms[0] ? roomCenterOf(rooms[0]) : allPassable(grid)[0];
    if (!origin) return;
    let region = floodPassable(grid, origin.x, origin.y);
    const passable = allPassable(grid);
    for (const cell of passable) {
      if (region.has(idx(grid, cell.x, cell.y))) continue;
      carveToRegion(grid, cell, region, rngFns);
      region = floodPassable(grid, origin.x, origin.y);
    }
  }

  private placeStairs(
    grid: GenGrid,
    overlay: Overlay,
    rooms: Room[],
    branch: BranchConfig,
    params: GenerateFloorParams,
    features: FloorFeature[],
  ): void {
    const shuffled = [...rooms];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = nextInt(params.rng, STREAM_DUNGEON, 0, i);
      const tmp = shuffled[i]!;
      shuffled[i] = shuffled[j]!;
      shuffled[j] = tmp;
    }
    const upRoom = shuffled[0];
    const downRoom = shuffled.find((r) => r.id !== upRoom?.id) ?? shuffled[0];
    if (!upRoom) return;

    const up = findOpenInRoom(grid, overlay, upRoom);
    if (up) {
      overlay.tileId[idx(grid, up.x, up.y)] = 'stairs_up';
      const parent =
        params.parentFloorId ??
        (params.depth > branch.depths.min ? makeFloorId(params.branchId, params.depth - 1) : undefined);
      features.push({ kind: 'stairs_up', x: up.x, y: up.y, targetFloorId: parent });
    }
    if (downRoom && params.depth < branch.depths.max) {
      const down = findOpenInRoom(grid, overlay, downRoom);
      if (down) {
        overlay.tileId[idx(grid, down.x, down.y)] = 'stairs_down';
        features.push({
          kind: 'stairs_down',
          x: down.x,
          y: down.y,
          targetFloorId: makeFloorId(params.branchId, params.depth + 1),
        });
      }
    }
  }

  private placeBranchPortals(
    grid: GenGrid,
    overlay: Overlay,
    rooms: Room[],
    branch: BranchConfig,
    params: GenerateFloorParams,
    features: FloorFeature[],
  ): void {
    for (const entry of branch.childEntries) {
      if (params.depth < entry.minDepth || params.depth > entry.maxDepth) continue;
      const key = `${params.branchId}->${entry.branchId}`;
      if (entry.placement === 'first_eligible' && this.portalsPlaced.has(key)) continue;
      if (entry.placement === 'first_eligible' && params.depth !== entry.minDepth) continue;
      const room = pick(params.rng, STREAM_DUNGEON, rooms);
      const cell = findOpenInRoom(grid, overlay, room);
      if (!cell) continue;
      overlay.tileId[idx(grid, cell.x, cell.y)] = entry.portalTile;
      features.push({
        kind: 'branch_portal',
        x: cell.x,
        y: cell.y,
        defId: entry.branchId,
        targetFloorId: makeFloorId(entry.branchId, 1),
      });
      this.portalsPlaced.add(key);
    }
  }

  private furnish(grid: GenGrid, overlay: Overlay, branch: BranchConfig, params: GenerateFloorParams): void {
    const coverN = branch.coverCount.base + Math.max(0, params.depth - 1) * branch.coverCount.perDepth;
    const hazardN = branch.hazardCount.base + Math.max(0, params.depth - 1) * branch.hazardCount.perDepth;
    const candidates = allPassable(grid).filter((c) => {
      const i = idx(grid, c.x, c.y);
      if (overlay.vaultMask[i]) return false;
      const id = overlay.tileId[i] ?? '';
      if (id.startsWith('stairs') || id.startsWith('portal')) return false;
      const k = getKind(grid, c.x, c.y);
      return k === 'room';
    });

    const coverTile = branch.tileset.cover ?? 'cover_crate';
    for (let n = 0; n < coverN && candidates.length > 0; n++) {
      const j = nextInt(params.rng, STREAM_FURNISH, 0, candidates.length - 1);
      const cell = candidates.splice(j, 1)[0]!;
      overlay.tileId[idx(grid, cell.x, cell.y)] = coverTile;
    }

    const hazards = branch.hazards.filter((h) => params.depth >= h.minDepth);
    if (hazards.length === 0) return;
    for (let n = 0; n < hazardN && candidates.length > 0; n++) {
      const j = nextInt(params.rng, STREAM_FURNISH, 0, candidates.length - 1);
      const cell = candidates.splice(j, 1)[0]!;
      const spec = pickWeighted(
        params.rng,
        STREAM_FURNISH,
        hazards.map((h) => ({ item: h, weight: h.weight })),
      );
      overlay.tileId[idx(grid, cell.x, cell.y)] = spec.tileId;
    }
  }

  private bakeCells(grid: GenGrid, overlay: Overlay, width: number, height: number): FloorCell[] {
    const cells: FloorCell[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const ref = overlay.tileId[idx(grid, x, y)] ?? 'wall';
        const def =
          this.content.tiles.byId.get(ref) ??
          this.content.tiles.byAlias.get(ref) ??
          this.content.tiles.byId.get('wall')!;
        cells.push({
          tileId: def.id,
          items: [],
          flags: [...def.flags],
        });
      }
    }
    return cells;
  }

  private placeSpawnSlots(
    floor: FloorState,
    overlay: Overlay,
    vaults: { def: VaultDef; x: number; y: number }[],
    branch: BranchConfig,
    params: GenerateFloorParams,
    baseCount: number,
  ): SpawnSlot[] {
    const slots: SpawnSlot[] = [];
    const occupied = new Set<number>();

    for (const f of floor.features) occupied.add(f.y * floor.width + f.x);

    for (const pv of vaults) {
      for (const cell of vaultCells(pv.def)) {
        const entry = pv.def.legend.get(cell.glyph);
        if (!entry?.monster) continue;
        const x = pv.x + cell.x;
        const y = pv.y + cell.y;
        slots.push({ x, y, monsterId: entry.monster, source: 'vault' });
        occupied.add(y * floor.width + x);
      }
    }

    const table = depthTableEntries(this.content.heatSpawn, branch.spawn.tableId, params.depth);
    const candidates: { x: number; y: number }[] = [];
    for (let y = 0; y < floor.height; y++) {
      for (let x = 0; x < floor.width; x++) {
        const i = y * floor.width + x;
        if (occupied.has(i) || overlay.vaultMask[i]) continue;
        const cell = getCell(floor, x, y);
        if (!cell || cell.flags.includes('blocked') || cell.flags.includes('hazard')) continue;
        candidates.push({ x, y });
      }
    }

    const remaining = Math.max(0, baseCount - slots.length);
    for (let n = 0; n < remaining && candidates.length > 0 && table.length > 0; n++) {
      const j = nextInt(params.rng, STREAM_SPAWN, 0, candidates.length - 1);
      const cell = candidates.splice(j, 1)[0]!;
      const monster = pickWeighted(
        params.rng,
        STREAM_SPAWN,
        table.map((e) => ({ item: e.monsterId, weight: e.weight })),
      );
      slots.push({ x: cell.x, y: cell.y, monsterId: monster, source: 'depth' });
    }
    return slots;
  }
}

function bakeBaseOverlay(grid: GenGrid, branch: BranchConfig, content: FloorContent): Overlay {
  const n = grid.width * grid.height;
  const tileId = new Array<string>(n);
  const vaultMask = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    const k = grid.kind[i]!;
    if (k === 'door') tileId[i] = resolveTile(content.tiles, branch.tileset, 'door').id;
    else if (k === 'wall') tileId[i] = resolveTile(content.tiles, branch.tileset, 'wall').id;
    else tileId[i] = resolveTile(content.tiles, branch.tileset, 'floor').id;
  }
  return { tileId, vaultMask };
}

function findVaultPosition(
  grid: GenGrid,
  overlay: Overlay,
  vault: VaultDef,
  params: GenerateFloorParams,
): { x: number; y: number } | null {
  const maxX = grid.width - vault.width - 1;
  const maxY = grid.height - vault.height - 1;
  if (maxX < 1 || maxY < 1) return null;
  for (let attempt = 0; attempt < 80; attempt++) {
    const x = nextInt(params.rng, STREAM_VAULT, 1, maxX);
    const y = nextInt(params.rng, STREAM_VAULT, 1, maxY);
    if (vaultFits(grid, overlay, vault, x, y)) return { x, y };
  }
  for (let y = 1; y <= maxY; y++) {
    for (let x = 1; x <= maxX; x++) {
      if (vaultFits(grid, overlay, vault, x, y)) return { x, y };
    }
  }
  return null;
}

function vaultFits(grid: GenGrid, overlay: Overlay, vault: VaultDef, ox: number, oy: number): boolean {
  for (const cell of vaultCells(vault)) {
    const x = ox + cell.x;
    const y = oy + cell.y;
    if (!inGrid(grid, x, y)) return false;
    if (x === 0 || y === 0 || x === grid.width - 1 || y === grid.height - 1) return false;
    if (overlay.vaultMask[idx(grid, x, y)]) return false;
  }
  return true;
}

function stampVault(
  grid: GenGrid,
  overlay: Overlay,
  vault: VaultDef,
  ox: number,
  oy: number,
  branch: BranchConfig,
  content: FloorContent,
): void {
  for (const cell of vaultCells(vault)) {
    const entry = vault.legend.get(cell.glyph);
    if (!entry) continue;
    const x = ox + cell.x;
    const y = oy + cell.y;
    const def = resolveTile(content.tiles, branch.tileset, entry.tile);
    const i = idx(grid, x, y);
    overlay.tileId[i] = def.id;
    overlay.vaultMask[i] = true;
    const blocked = def.flags.includes('blocked');
    const isDoor = def.id === 'door' || entry.tile === 'door';
    setKind(grid, x, y, blocked ? 'wall' : isDoor ? 'door' : 'vault');
  }
}

function connectVault(
  grid: GenGrid,
  vault: VaultDef,
  ox: number,
  oy: number,
  rooms: Room[],
  params: GenerateFloorParams,
): void {
  const rngFns = {
    nextInt: (min: number, max: number) => nextInt(params.rng, STREAM_VAULT, min, max),
    nextBool: (chance = 0.5) => nextBool(params.rng, STREAM_VAULT, chance),
  };
  const origin = rooms[0] ? roomCenterOf(rooms[0]) : { x: ox, y: oy };
  const region = floodPassable(grid, origin.x, origin.y);
  for (const p of vaultConnectPoints(vault)) {
    const x = ox + p.x;
    const y = oy + p.y;
    const already = neighbors4(x, y).some(([nx, ny]) => region.has(idx(grid, nx, ny)));
    if (already) continue;
    carveToRegion(grid, { x, y }, region, rngFns);
  }
}

function findOpenInRoom(grid: GenGrid, overlay: Overlay, room: Room): { x: number; y: number } | undefined {
  const cx = room.x + Math.floor(room.w / 2);
  const cy = room.y + Math.floor(room.h / 2);
  const opts: { x: number; y: number }[] = [];
  for (let y = room.y; y < room.y + room.h; y++) {
    for (let x = room.x; x < room.x + room.w; x++) {
      const k = getKind(grid, x, y);
      if (k !== 'room' && k !== 'corridor' && k !== 'vault' && k !== 'door') continue;
      const id = overlay.tileId[idx(grid, x, y)] ?? '';
      if (id.startsWith('stairs') || id.startsWith('portal') || overlay.vaultMask[idx(grid, x, y)]) continue;
      opts.push({ x, y });
    }
  }
  if (opts.length === 0) return undefined;
  opts.sort((a, b) => Math.abs(a.x - cx) + Math.abs(a.y - cy) - (Math.abs(b.x - cx) + Math.abs(b.y - cy)));
  return opts[0];
}

function collectLootFromVaults(vaults: { def: VaultDef; x: number; y: number }[]): LootSlot[] {
  const loot: LootSlot[] = [];
  for (const pv of vaults) {
    for (const cell of vaultCells(pv.def)) {
      const entry = pv.def.legend.get(cell.glyph);
      if (!entry?.lootTable) continue;
      loot.push({ x: pv.x + cell.x, y: pv.y + cell.y, tableId: entry.lootTable });
    }
  }
  return loot;
}

function syncOverlayPassable(
  grid: GenGrid,
  overlay: Overlay,
  branch: BranchConfig,
  content: FloorContent,
): void {
  const wallTile = resolveTile(content.tiles, branch.tileset, 'wall').id;
  const floorTile = resolveTile(content.tiles, branch.tileset, 'floor').id;
  const doorTile = resolveTile(content.tiles, branch.tileset, 'door').id;
  for (let i = 0; i < grid.kind.length; i++) {
    const k = grid.kind[i]!;
    const walk = k === 'room' || k === 'corridor' || k === 'door' || k === 'vault';
    if (!walk) continue;
    if (overlay.tileId[i] !== wallTile) continue;
    overlay.tileId[i] = k === 'door' ? doorTile : floorTile;
  }
}

export function generateUndercityRun(
  gen: DungeonGenerator,
  seed: string,
  depths: number,
): GeneratedFloor[] {
  gen.resetRun();
  const rng = { masterSeed: seed, streams: {} };
  const out: GeneratedFloor[] = [];
  for (let d = 1; d <= depths; d++) {
    out.push(
      gen.generateDetailed({
        branchId: 'undercity',
        depth: d,
        floorId: makeFloorId('undercity', d),
        rng,
        parentFloorId: d > 1 ? makeFloorId('undercity', d - 1) : undefined,
      }),
    );
  }
  return out;
}
