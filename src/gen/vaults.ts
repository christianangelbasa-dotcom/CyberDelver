import {
  asBoolean,
  asNumber,
  asRecord,
  asString,
  asStringArray,
  parseYaml,
  type YamlValue,
} from './yaml-lite.js';

export type VaultLegendEntry = {
  tile: string;
  lootTable?: string;
  monster?: string;
  guaranteed: boolean;
};

export type VaultDef = {
  id: string;
  name: string;
  minDepth: number;
  maxDepth: number;
  branches: string[];
  tags: string[];
  weight: number;
  unique: boolean;
  chance: number;
  orientable: boolean;
  connectGlyph: string;
  map: string[];
  width: number;
  height: number;
  legend: Map<string, VaultLegendEntry>;
};

export function parseVaultYaml(text: string, filename: string): VaultDef {
  const root = asRecord(parseYaml(text));
  const id = asString(root.id);
  if (!id) throw new Error(`${filename}: vault missing id`);
  const mapRaw = asString(root.map);
  if (!mapRaw) throw new Error(`${filename}: vault missing map`);
  const map = mapRaw.replace(/\t/g, '  ').split('\n');
  while (map.length > 0 && map[map.length - 1] === '') map.pop();
  const width = map.reduce((m, row) => Math.max(m, [...row].length), 0);
  const height = map.length;
  if (width < 3 || height < 3) {
    throw new Error(`${filename}: vault map too small (${width}x${height})`);
  }
  const padded = map.map((row) => {
    const cells = [...row];
    while (cells.length < width) cells.push(' ');
    return cells.join('');
  });

  const legend = new Map<string, VaultLegendEntry>();
  const legendRaw = asRecord(root.legend ?? {});
  for (const [glyph, spec] of Object.entries(legendRaw)) {
    legend.set(glyph, parseLegendEntry(spec, filename, glyph));
  }

  return {
    id,
    name: asString(root.name, id),
    minDepth: asNumber(root.minDepth, 1),
    maxDepth: asNumber(root.maxDepth, 99),
    branches: asStringArray(root.branches),
    tags: asStringArray(root.tags),
    weight: asNumber(root.weight, 10),
    unique: asBoolean(root.unique, false),
    chance: asNumber(root.chance, 1),
    orientable: asBoolean(root.orientable, false),
    connectGlyph: asString(root.connectGlyph, '+'),
    map: padded,
    width,
    height,
    legend,
  };
}

function parseLegendEntry(spec: YamlValue, filename: string, glyph: string): VaultLegendEntry {
  if (typeof spec === 'string') {
    return { tile: spec, guaranteed: false };
  }
  const rec = asRecord(spec);
  const tile = asString(rec.tile);
  if (!tile) throw new Error(`${filename}: legend '${glyph}' missing tile`);
  const lootTable = rec.lootTable != null ? asString(rec.lootTable) : undefined;
  const monster = rec.monster != null ? asString(rec.monster) : undefined;
  const guaranteed = asBoolean(rec.guaranteed, Boolean(lootTable || monster));
  return { tile, lootTable, monster, guaranteed };
}

export function vaultCells(vault: VaultDef): { x: number; y: number; glyph: string }[] {
  const out: { x: number; y: number; glyph: string }[] = [];
  for (let y = 0; y < vault.height; y++) {
    const row = vault.map[y] ?? '';
    const glyphs = [...row];
    for (let x = 0; x < vault.width; x++) {
      out.push({ x, y, glyph: glyphs[x] ?? ' ' });
    }
  }
  return out;
}

export function vaultConnectPoints(vault: VaultDef): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const g = vault.connectGlyph;
  for (const cell of vaultCells(vault)) {
    if (cell.glyph !== g) continue;
    const edge = cell.x === 0 || cell.y === 0 || cell.x === vault.width - 1 || cell.y === vault.height - 1;
    if (edge) pts.push({ x: cell.x, y: cell.y });
  }
  if (pts.length === 0) {
    for (const cell of vaultCells(vault)) {
      if (cell.glyph === g) pts.push({ x: cell.x, y: cell.y });
    }
  }
  return pts;
}

export function vaultEligible(vault: VaultDef, branchId: string, depth: number, tags: string[]): boolean {
  if (depth < vault.minDepth || depth > vault.maxDepth) return false;
  if (vault.branches.length > 0 && !vault.branches.includes(branchId)) return false;
  if (vault.tags.length === 0) return true;
  return vault.tags.some((t) => tags.includes(t));
}
