import type { ColorToken } from '../core/types.js';
import type { TileFlag } from '../core/floor.js';

export type TileDef = {
  id: string;
  aliases: string[];
  glyph: string;
  fogGlyph: string;
  color: ColorToken;
  flags: TileFlag[];
};

export type TileCatalog = {
  unexploredGlyph: string;
  unexploredColor: ColorToken;
  seenColor: ColorToken;
  byId: Map<string, TileDef>;
  byAlias: Map<string, TileDef>;
};

export type TilesFile = {
  legend: {
    unexploredGlyph: string;
    unexploredColor: ColorToken;
    seenColor: ColorToken;
  };
  tiles: TileDef[];
};

const COLOR_TOKENS: ReadonlySet<string> = new Set([
  'default',
  'neon_cyan',
  'neon_magenta',
  'chrome',
  'blood',
  'static',
  'warning',
  'corpo_gold',
  'sickly_green',
  'dim',
  'netrunner_blue',
]);

function asColor(value: string, fallback: ColorToken): ColorToken {
  return COLOR_TOKENS.has(value) ? (value as ColorToken) : fallback;
}

export function buildTileCatalog(file: TilesFile): TileCatalog {
  const byId = new Map<string, TileDef>();
  const byAlias = new Map<string, TileDef>();
  for (const tile of file.tiles) {
    const def: TileDef = {
      ...tile,
      color: asColor(tile.color, 'default'),
      flags: [...tile.flags],
    };
    byId.set(def.id, def);
    byAlias.set(def.id, def);
    for (const alias of def.aliases) {
      byAlias.set(alias, def);
    }
  }
  return {
    unexploredGlyph: file.legend.unexploredGlyph,
    unexploredColor: asColor(file.legend.unexploredColor, 'default'),
    seenColor: asColor(file.legend.seenColor, 'static'),
    byId,
    byAlias,
  };
}

export function resolveTile(catalog: TileCatalog, tileset: Record<string, string>, ref: string): TileDef {
  const mapped = tileset[ref] ?? ref;
  const def = catalog.byAlias.get(mapped) ?? catalog.byId.get(mapped) ?? catalog.byAlias.get(ref);
  if (!def) {
    throw new Error(`Unknown tile ref '${ref}' (mapped '${mapped}')`);
  }
  return def;
}
