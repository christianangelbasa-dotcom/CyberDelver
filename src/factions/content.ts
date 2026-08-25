import type { ContentFs } from '../content/fs.js';
import { readJson } from '../content/fs.js';
import { assertSchemaVersion, ContentValidationError } from '../content/validate.js';
import { factionId, type FactionId } from '../core/types.js';
import type { FactionDefinition } from './standing.js';

export type FactionDefinitionFile = FactionDefinition & {
  schemaVersion: number;
};

function normalizeFaction(raw: FactionDefinitionFile): FactionDefinition {
  return {
    id: factionId(raw.id),
    name: raw.name,
    maxStanding: raw.maxStanding,
    boons: raw.boons,
    behaviorHooks: raw.behaviorHooks,
    wrathConfig: raw.wrathConfig,
    patron: raw.patron,
    abbrev: raw.abbrev,
  };
}

/** Load all `data/factions/*.json` definitions.
 *
 * Intentional split from `IContentLoader.loadAll()` in `src/content/loader.ts`:
 * faction defs are consumed by `FactionRules` at bootstrap, not the items/enemies
 * catalog surface. Call both loaders where a full content bundle is needed.
 */
export function loadFactionDefinitions(fs: ContentFs): Map<FactionId, FactionDefinition> {
  const map = new Map<FactionId, FactionDefinition>();
  for (const name of fs.list('factions')) {
    if (!name.endsWith('.json')) continue;
    const path = `factions/${name}`;
    const file = readJson<FactionDefinitionFile>(fs, path);
    assertSchemaVersion(file, 1, path);
    const def = normalizeFaction(file);
    if (map.has(def.id)) {
      throw new ContentValidationError(`duplicate faction id "${def.id}"`, path);
    }
    map.set(def.id, def);
  }
  return map;
}

/** Patron factions participate in player standing (A3 single active patron). */
export function isPatronFaction(def: FactionDefinition | undefined): boolean {
  if (!def) return false;
  return def.patron === true;
}

/** NPC hostility factions — affiliation component only, no player standing. */
export function isNpcFaction(def: FactionDefinition | undefined): boolean {
  return def !== undefined && !isPatronFaction(def);
}
