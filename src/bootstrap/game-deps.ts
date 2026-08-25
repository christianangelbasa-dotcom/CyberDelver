import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TurnPipeline, type TurnPipelineDeps } from '../core/turn-pipeline.js';
import { createContentLoader } from '../content/loader.js';
import type { ContentCatalog } from '../interfaces/items.js';
import { nodeContentFs } from '../content/fs.js';
import { loadFactionDefinitions } from '../factions/content.js';
import { createFactionRules } from '../factions/rules.js';
import { createItemResolver } from '../items/resolver.js';
import { createCombatResolver } from '../combat/resolver.js';
import { createHeatRules, loadHeatConfig } from '../combat/heat-rules.js';
import { createEnemyAIRegistry } from '../enemies/ai/registry.js';
import { MapQuery } from '../gen/map-query.js';
import { createEventBus, type EventBus } from '../events/events.js';

/** Resolve `data/` from compiled output (`dist/bootstrap/`). */
export function repoDataRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, '..', '..', 'data');
}

export type GameDepsBundle = {
  catalog: ContentCatalog;
  deps: TurnPipelineDeps;
  pipeline: TurnPipeline;
};

export type CreateGameDepsOptions = {
  dataRoot?: string;
  events?: EventBus;
};

/** Wire real subsystem resolvers into a TurnPipeline from loaded content. */
export async function createGameDeps(options: CreateGameDepsOptions = {}): Promise<GameDepsBundle> {
  const dataRoot = options.dataRoot ?? repoDataRoot();
  const loader = createContentLoader();
  const catalog = await loader.loadAll(dataRoot);
  const factionDefs = loadFactionDefinitions(nodeContentFs(dataRoot));

  const map = new MapQuery();
  const factions = createFactionRules({ definitions: factionDefs, catalog });
  const items = createItemResolver(catalog, factions);
  const combat = createCombatResolver({ map, catalog });
  const heat = createHeatRules({ config: loadHeatConfig(dataRoot), catalog });
  const enemyCatalog = catalog.enemies;
  if (!enemyCatalog) {
    throw new Error('Content catalog missing enemies — loadAll should populate catalog.enemies');
  }
  const ai = createEnemyAIRegistry({ map, catalog: enemyCatalog });
  const events = options.events ?? createEventBus();

  const deps: TurnPipelineDeps = { map, combat, items, factions, heat, ai, events };
  return { catalog, deps, pipeline: new TurnPipeline(deps) };
}
