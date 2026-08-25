import type { ColorToken, EntityId, FloorId } from '../core/types.js';
import type { FloorFeature, FloorState } from '../core/floor.js';
import { getCell } from '../core/floor.js';
import type { WorldState } from '../core/world.js';
import { getComponent } from '../entities/entity.js';
import type { ItemDefId } from '../core/types.js';
import type { ItemDefinition } from '../items/item.js';
import { asFogBitset, getFog, type FogBitset, type FogState } from '../gen/fog.js';
import { hasLineOfSight } from '../gen/los.js';
import type { TileCatalog, TileDef } from '../gen/tiles.js';

export type ComposedCell = {
  glyph: string;
  color: ColorToken;
  reverse?: boolean;
};

export type ComposeContext = {
  catalog: TileCatalog;
  fog: FogBitset;
  floorId: FloorId;
  playerId: EntityId;
  playerPos: { x: number; y: number };
  losRadius?: number;
  getItemDef?: (defId: ItemDefId) => ItemDefinition | undefined;
  cursor?: { x: number; y: number; glyph?: string; color?: ColorToken };
  playerDamageFlash?: boolean;
  augmentGlow?: boolean;
};

const FEATURE_GLYPH: Record<FloorFeature['kind'], string> = {
  stairs_up: '<',
  stairs_down: '>',
  branch_portal: '%',
  shop: '_',
  vault_entrance: '+',
};

const DEFAULT_LOS_RADIUS = 7;

/** Build a full-floor composed grid: tile → item → entity → cursor layers. */
export function composeFloorGrid(
  world: WorldState,
  floor: FloorState,
  ctx: ComposeContext,
): ComposedCell[][] {
  const losRadius = ctx.losRadius ?? DEFAULT_LOS_RADIUS;
  const grid: ComposedCell[][] = [];

  for (let y = 0; y < floor.height; y++) {
    const row: ComposedCell[] = [];
    for (let x = 0; x < floor.width; x++) {
      row.push(composeCell(world, floor, x, y, ctx, losRadius));
    }
    grid.push(row);
  }
  return grid;
}

function composeCell(
  world: WorldState,
  floor: FloorState,
  x: number,
  y: number,
  ctx: ComposeContext,
  losRadius: number,
): ComposedCell {
  const fogState = getFog(ctx.fog, x, y);
  const inLos = isInLos(floor, ctx.playerPos, x, y, losRadius);
  let cell = composeTileLayer(floor, x, y, ctx.catalog, fogState, inLos);

  if (fogState !== 'unexplored' && inLos) {
    const itemCell = composeItemLayer(world, floor, x, y, ctx);
    if (itemCell) cell = itemCell;
    const entityCell = composeEntityLayer(world, x, y, ctx, fogState);
    if (entityCell) cell = entityCell;
  }

  if (ctx.cursor && ctx.cursor.x === x && ctx.cursor.y === y) {
    cell = {
      glyph: ctx.cursor.glyph ?? 'X',
      color: ctx.cursor.color ?? 'warning',
    };
  }

  return cell;
}

function composeTileLayer(
  floor: FloorState,
  x: number,
  y: number,
  catalog: TileCatalog,
  fogState: FogState,
  inLos: boolean,
): ComposedCell {
  if (fogState === 'unexplored') {
    return { glyph: catalog.unexploredGlyph, color: catalog.unexploredColor };
  }

  const floorCell = getCell(floor, x, y);
  const def = resolveTileDef(catalog, floorCell?.tileId);
  const feature = floor.features.find((f) => f.x === x && f.y === y);
  const hazard = floorCell?.flags.includes('hazard') ?? false;

  if (fogState === 'seen') {
    if (feature && isLandmarkFeature(feature.kind)) {
      return { glyph: FEATURE_GLYPH[feature.kind], color: catalog.seenColor };
    }
    return {
      glyph: def?.fogGlyph ?? catalog.unexploredGlyph,
      color: inLos ? (def?.color ?? catalog.seenColor) : catalog.seenColor,
    };
  }

  if (feature && isLandmarkFeature(feature.kind)) {
    return {
      glyph: FEATURE_GLYPH[feature.kind],
      color: def?.color ?? 'neon_cyan',
    };
  }

  const color = hazard ? 'sickly_green' : (def?.color ?? 'default');
  return {
    glyph: def?.glyph ?? '?',
    color,
  };
}

function composeItemLayer(
  world: WorldState,
  floor: FloorState,
  x: number,
  y: number,
  ctx: ComposeContext,
): ComposedCell | undefined {
  const floorCell = getCell(floor, x, y);
  if (!floorCell?.items.length) return undefined;

  const topId = floorCell.items[floorCell.items.length - 1]!;
  const instance = world.itemInstances.get(topId);
  if (!instance) return { glyph: '$', color: 'corpo_gold' };

  const def = ctx.getItemDef?.(instance.defId);
  const glyph = def?.glyph ?? '$';
  const color: ColorToken =
    def?.tags.includes('augment_chip') ? 'neon_magenta' : (def?.color ?? 'corpo_gold');

  if (floorCell.items.length > 1) {
    return { glyph: `${glyph}*`, color: 'corpo_gold' };
  }
  return { glyph, color };
}

function composeEntityLayer(
  world: WorldState,
  x: number,
  y: number,
  ctx: ComposeContext,
  fogState: FogState,
): ComposedCell | undefined {
  for (const entity of world.entities.values()) {
    const pos = getComponent(entity, 'position');
    if (!pos || pos.floorId !== ctx.floorId || pos.x !== x || pos.y !== y) continue;

    const isPlayer = entity.id === ctx.playerId || getComponent(entity, 'player_tag');
    if (isPlayer) {
      const color: ColorToken = ctx.playerDamageFlash ? 'blood' : 'neon_cyan';
      let glyph = '@';
      if (ctx.augmentGlow) glyph = '@';
      return { glyph, color, reverse: ctx.augmentGlow };
    }

    if (fogState === 'visited') {
      const rend = getComponent(entity, 'renderable');
      return {
        glyph: rend?.glyph ?? '?',
        color: rend?.color ?? 'default',
      };
    }
  }
  return undefined;
}

function resolveTileDef(catalog: TileCatalog, tileId: string | undefined): TileDef | undefined {
  if (!tileId) return undefined;
  return catalog.byId.get(tileId) ?? catalog.byAlias.get(tileId);
}

function isLandmarkFeature(kind: FloorFeature['kind']): boolean {
  return kind === 'stairs_up' || kind === 'stairs_down' || kind === 'branch_portal';
}

function isInLos(
  floor: FloorState,
  origin: { x: number; y: number },
  x: number,
  y: number,
  radius: number,
): boolean {
  const dx = x - origin.x;
  const dy = y - origin.y;
  if (dx * dx + dy * dy > radius * radius) return false;
  return hasLineOfSight(floor, origin, { x, y });
}

/** Resolve fog bitset for the current floor from world explored memory. */
export function fogForFloor(world: WorldState, floor: FloorState): FogBitset {
  return asFogBitset(world.exploredMemory.get(floor.id), floor.width, floor.height);
}
