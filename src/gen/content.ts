import type { BspParams } from './bsp.js';
import type { TileCatalog, TilesFile } from './tiles.js';
import { buildTileCatalog } from './tiles.js';
import type { VaultDef } from './vaults.js';
import { parseVaultYaml } from './vaults.js';
import type { HeatSpawnFile } from './spawn-density.js';

export type ChildEntry = {
  branchId: string;
  portalTile: string;
  minDepth: number;
  maxDepth: number;
  placement: 'first_eligible' | 'chance';
};

export type BranchConfig = {
  id: string;
  name: string;
  kind: 'main' | 'branch';
  depths: { min: number; max: number };
  mapSize: { width: number; height: number };
  bsp: BspParams;
  tileset: Record<string, string>;
  hazards: { tileId: string; weight: number; minDepth: number }[];
  hazardCount: { base: number; perDepth: number };
  coverCount: { base: number; perDepth: number };
  vaultTags: string[];
  vaultCount: { min: number; max: number };
  spawn: { baseCount: number; perDepth: number; heatResponse: number; tableId: string };
  childEntries: ChildEntry[];
};

export type BranchesFile = {
  mainLine: string;
  branches: BranchConfig[];
};

export type FloorContent = {
  tiles: TileCatalog;
  branches: Map<string, BranchConfig>;
  mainLine: string;
  vaults: VaultDef[];
  heatSpawn: HeatSpawnFile;
};

export type ContentFs = {
  readText(relativePath: string): string;
  list(relativeDir: string): string[];
};

export function loadFloorContent(fs: ContentFs): FloorContent {
  const tilesFile = JSON.parse(fs.readText('floors/tiles.json')) as TilesFile;
  const branchesFile = JSON.parse(fs.readText('floors/branches.json')) as BranchesFile;
  const heatSpawn = JSON.parse(fs.readText('floors/heat-spawn.json')) as HeatSpawnFile;
  const vaults: VaultDef[] = [];
  for (const name of fs.list('vaults')) {
    if (!name.endsWith('.yaml') && !name.endsWith('.yml')) continue;
    if (name.startsWith('_')) continue;
    vaults.push(parseVaultYaml(fs.readText(`vaults/${name}`), name));
  }
  const branches = new Map<string, BranchConfig>();
  for (const b of branchesFile.branches) branches.set(b.id, b);
  return {
    tiles: buildTileCatalog(tilesFile),
    branches,
    mainLine: branchesFile.mainLine,
    vaults,
    heatSpawn,
  };
}
