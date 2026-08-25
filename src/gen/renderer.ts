import type { ColorToken, FloorId } from '../core/types.js';
import type { FloorFeature, FloorState } from '../core/floor.js';
import { getCell } from '../core/floor.js';
import type { WorldState } from '../core/world.js';
import { getComponent } from '../entities/entity.js';
import type { FogBitset } from './fog.js';
import { getFog, type FogState } from './fog.js';
import type { TileCatalog } from './tiles.js';

export type RenderCell = {
  glyph: string;
  color: ColorToken;
  fog: FogState;
};

export type RenderOptions = {
  fog?: FogBitset;
  /** If set, tiles outside current LOS still show last-seen (visited/seen) glyphs. */
  losOrigin?: { x: number; y: number };
  losRadius?: number;
  inLos?: (x: number, y: number) => boolean;
  player?: { x: number; y: number };
  overlays?: { x: number; y: number; glyph: string; color?: ColorToken }[];
};

const FEATURE_GLYPH: Record<FloorFeature['kind'], string> = {
  stairs_up: '<',
  stairs_down: '>',
  branch_portal: '%',
  shop: '_',
  vault_entrance: '+',
};

export const ASCII_LEGEND = [
  '#  wall (visited)',
  '.  floor (visited / in LOS)',
  ',  floor (seen, not visited)',
  '   unexplored',
  '+  door',
  '<  stairs up     >  stairs down     %  branch portal',
  '$  loot cache    T  terminal        =  cover',
  '~  toxic runoff  ^  sparking cable  @  player',
  'g  vault-guaranteed spawn (debug overlay)',
].join('\n');

export function renderFloorAscii(
  floor: FloorState,
  catalog: TileCatalog,
  options: RenderOptions = {},
): string {
  const rows: string[] = [];
  for (let y = 0; y < floor.height; y++) {
    let row = '';
    for (let x = 0; x < floor.width; x++) {
      row += renderCell(floor, catalog, x, y, options).glyph;
    }
    rows.push(row);
  }
  return rows.join('\n');
}

export function renderCell(
  floor: FloorState,
  catalog: TileCatalog,
  x: number,
  y: number,
  options: RenderOptions,
): RenderCell {
  const fogState: FogState = options.fog ? getFog(options.fog, x, y) : 'visited';
  if (fogState === 'unexplored') {
    return { glyph: catalog.unexploredGlyph, color: catalog.unexploredColor, fog: 'unexplored' };
  }

  if (options.player && options.player.x === x && options.player.y === y && fogState === 'visited') {
    return { glyph: '@', color: 'neon_cyan', fog: fogState };
  }

  const overlay = options.overlays?.find((o) => o.x === x && o.y === y);
  if (overlay && fogState === 'visited') {
    return { glyph: overlay.glyph, color: overlay.color ?? 'warning', fog: fogState };
  }

  const cell = getCell(floor, x, y);
  const def = cell
    ? (catalog.byId.get(cell.tileId) ?? catalog.byAlias.get(cell.tileId))
    : undefined;
  const feature = floor.features.find((f) => f.x === x && f.y === y);
  const inLosNow = isInLosNow(x, y, options);

  if (fogState === 'seen') {
    if (feature && (feature.kind === 'stairs_up' || feature.kind === 'stairs_down' || feature.kind === 'branch_portal')) {
      return { glyph: FEATURE_GLYPH[feature.kind], color: catalog.seenColor, fog: 'seen' };
    }
    return {
      glyph: def?.fogGlyph ?? catalog.unexploredGlyph,
      color: inLosNow ? (def?.color ?? catalog.seenColor) : catalog.seenColor,
      fog: 'seen',
    };
  }

  if (feature && (feature.kind === 'stairs_up' || feature.kind === 'stairs_down' || feature.kind === 'branch_portal')) {
    return {
      glyph: FEATURE_GLYPH[feature.kind],
      color: def?.color ?? 'neon_cyan',
      fog: fogState,
    };
  }

  return {
    glyph: def?.glyph ?? '?',
    color: def?.color ?? 'default',
    fog: fogState,
  };
}

function isInLosNow(x: number, y: number, options: RenderOptions): boolean {
  if (options.inLos) return options.inLos(x, y);
  if (!options.losOrigin || options.losRadius === undefined) return true;
  const dx = x - options.losOrigin.x;
  const dy = y - options.losOrigin.y;
  return dx * dx + dy * dy <= options.losRadius * options.losRadius;
}

export function overlaysFromSpawns(
  slots: { x: number; y: number; source: string }[],
): RenderOptions['overlays'] {
  return slots
    .filter((s) => s.source === 'vault')
    .map((s) => ({ x: s.x, y: s.y, glyph: 'g', color: 'blood' as ColorToken }));
}

export function actorOverlays(world: WorldState, floorId: FloorId): RenderOptions['overlays'] {
  const out: NonNullable<RenderOptions['overlays']> = [];
  for (const entity of world.entities.values()) {
    const pos = getComponent(entity, 'position');
    if (!pos || pos.floorId !== floorId) continue;
    const rend = getComponent(entity, 'renderable');
    const isPlayer = getComponent(entity, 'player_tag');
    if (isPlayer) continue;
    out.push({ x: pos.x, y: pos.y, glyph: rend?.glyph ?? 'g', color: rend?.color });
  }
  return out;
}

export function formatFloorHeader(
  floor: FloorState,
  extra: { seed?: string; vaults?: string[]; heat?: number; spawnBudget?: string },
): string {
  const vaults = extra.vaults?.length ? extra.vaults.join(', ') : '(none)';
  const feats = floor.features
    .map((f) => `${featureMark(f)}(${f.x},${f.y})`)
    .join('  ');
  return [
    `=== ${floor.branchId}:${floor.depth}  ${floor.width}x${floor.height}${extra.seed ? `  seed=${extra.seed}` : ''} ===`,
    `Vaults: ${vaults}`,
    `Features: ${feats || '(none)'}`,
    extra.spawnBudget ? `Spawn: ${extra.spawnBudget}` : undefined,
    extra.heat !== undefined ? `Heat: ${extra.heat}` : undefined,
  ]
    .filter((l): l is string => Boolean(l))
    .join('\n');
}

function featureMark(f: FloorFeature): string {
  if (f.kind === 'stairs_up') return '<';
  if (f.kind === 'stairs_down') return '>';
  if (f.kind === 'branch_portal') return `%${f.defId ?? ''}`;
  return f.kind;
}
