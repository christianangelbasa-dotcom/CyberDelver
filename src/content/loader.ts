import type { AugmentDefId, ItemDefId, MonsterDefId } from '../core/types.js';
import { defId } from '../core/types.js';
import type {
  AIStateMachine,
  EnemyArchetype,
  EnemyArchetypeId,
  EnemyCatalogFile,
  EnemyDefinition,
  EnemySpawnTable,
  EnemySpawnTableFile,
  HeatSpawnPack,
} from '../enemies/types.js';
import type { ContentCatalog, IContentLoader } from '../interfaces/items.js';
import type { AugmentCatalogFile, AugmentDefinition } from '../items/augment.js';
import type { CorruptionConfig } from '../items/corruption.js';
import type { IdentificationConfig } from '../items/identification.js';
import type { ItemCatalogFile, ItemDefinition } from '../items/item.js';
import type { AugmentSlotCatalog } from '../items/slots.js';
import { buildEnemyCatalog, spawnTableKey, type EnemyContentBundle } from './enemy-catalog.js';
import { readJson, type ContentFs, nodeContentFs } from './fs.js';
import {
  assertRefsExist,
  assertSchemaVersion,
  ContentValidationError,
  indexById,
} from './validate.js';

const ITEM_CATALOG_SKIP = new Set(['identification.json', 'combat-flags.json']);

type ArchetypesFile = {
  schemaVersion: number;
  archetypes: EnemyArchetype[];
};

type AIStatesFile = AIStateMachine & {
  schemaVersion: number;
  dcssNote?: string;
  shoutIntent?: unknown;
};

function normalizeItem(def: ItemDefinition): ItemDefinition {
  return { ...def, id: defId(def.id) as ItemDefId };
}

function normalizeAugment(def: AugmentDefinition): AugmentDefinition {
  return {
    ...def,
    id: defId(def.id) as AugmentDefId,
    incompatibleWith: def.incompatibleWith.map((id) => defId(id) as AugmentDefId),
  };
}

function normalizeEnemy(def: EnemyDefinition): EnemyDefinition {
  return {
    ...def,
    id: defId(def.id) as MonsterDefId,
    ai: {
      ...def.ai,
      behaviorId: defId(def.ai.behaviorId),
    },
  };
}

function loadItemCatalogs(fs: ContentFs): Map<ItemDefId, ItemDefinition> {
  const items = new Map<ItemDefId, ItemDefinition>();
  for (const name of fs.list('items')) {
    if (!name.endsWith('.json') || ITEM_CATALOG_SKIP.has(name)) continue;
    const path = `items/${name}`;
    const file = readJson<ItemCatalogFile>(fs, path);
    assertSchemaVersion(file, 1, path);
    if (!Array.isArray(file.entries)) {
      throw new ContentValidationError('missing entries array', path);
    }
    for (const raw of file.entries) {
      const def = normalizeItem(raw);
      if (items.has(def.id)) {
        throw new ContentValidationError(`duplicate item id "${def.id}"`, path);
      }
      items.set(def.id, def);
    }
  }
  return items;
}

function loadAugments(fs: ContentFs): Map<AugmentDefId, AugmentDefinition> {
  const path = 'augments/chips.json';
  const file = readJson<AugmentCatalogFile>(fs, path);
  assertSchemaVersion(file, 1, path);
  const map = new Map<AugmentDefId, AugmentDefinition>();
  for (const raw of file.entries) {
    const def = normalizeAugment(raw);
    if (map.has(def.id)) {
      throw new ContentValidationError(`duplicate augment id "${def.id}"`, path);
    }
    map.set(def.id, def);
  }
  return map;
}

function loadAugmentSlots(fs: ContentFs): AugmentSlotCatalog {
  const path = 'augments/slots.json';
  const catalog = readJson<AugmentSlotCatalog>(fs, path);
  assertSchemaVersion(catalog, 1, path);
  if (!Array.isArray(catalog.slots) || catalog.slots.length === 0) {
    throw new ContentValidationError('slots must be a non-empty array', path);
  }
  return catalog;
}

function loadCorruption(fs: ContentFs): CorruptionConfig {
  const path = 'augments/corruption.json';
  const config = readJson<CorruptionConfig>(fs, path);
  assertSchemaVersion(config, 1, path);
  if (!Array.isArray(config.thresholds) || config.thresholds.length === 0) {
    throw new ContentValidationError('thresholds must be a non-empty array', path);
  }
  return config;
}

function loadIdentification(fs: ContentFs): IdentificationConfig {
  const path = 'items/identification.json';
  const config = readJson<IdentificationConfig>(fs, path);
  assertSchemaVersion(config, 1, path);
  return config;
}

function loadEnemyBundle(fs: ContentFs): EnemyContentBundle {
  const catalogPath = 'enemies/catalog.json';
  const catalogFile = readJson<EnemyCatalogFile>(fs, catalogPath);
  assertSchemaVersion(catalogFile, 1, catalogPath);
  const enemiesRaw = indexById(catalogFile.enemies, catalogPath);
  const enemies = new Map<MonsterDefId, EnemyDefinition>();
  for (const [id, raw] of enemiesRaw) {
    enemies.set(defId(id) as MonsterDefId, normalizeEnemy(raw));
  }

  const archetypesPath = 'enemies/archetypes.json';
  const archetypesFile = readJson<ArchetypesFile>(fs, archetypesPath);
  assertSchemaVersion(archetypesFile, 1, archetypesPath);
  const archetypesRaw = indexById(archetypesFile.archetypes, archetypesPath);
  const archetypes = new Map<EnemyArchetypeId, EnemyArchetype>();
  for (const [id, arch] of archetypesRaw) {
    archetypes.set(id as EnemyArchetypeId, arch);
  }

  const spawnPath = 'enemies/spawn-tables.json';
  const spawnFile = readJson<EnemySpawnTableFile>(fs, spawnPath);
  assertSchemaVersion(spawnFile, 1, spawnPath);
  const spawnTables = new Map<string, EnemySpawnTable>();
  for (const table of spawnFile.tables) {
    const key = spawnTableKey(table.branchId, table.depth);
    if (spawnTables.has(key)) {
      throw new ContentValidationError(`duplicate spawn table "${key}"`, spawnPath);
    }
    spawnTables.set(key, table);
  }

  const heatPacks = new Map<string, HeatSpawnPack>();
  for (const pack of spawnFile.heatPacks) {
    if (heatPacks.has(pack.effectId)) {
      throw new ContentValidationError(`duplicate heat pack "${pack.effectId}"`, spawnPath);
    }
    heatPacks.set(pack.effectId, pack);
  }

  const aiPath = 'enemies/ai-states.json';
  const aiFile = readJson<AIStatesFile>(fs, aiPath);
  assertSchemaVersion(aiFile, 1, aiPath);
  if (!aiFile.id || !Array.isArray(aiFile.states) || !Array.isArray(aiFile.transitions)) {
    throw new ContentValidationError('ai-states missing id, states, or transitions', aiPath);
  }
  const stateMachine: AIStateMachine = {
    id: aiFile.id,
    states: aiFile.states,
    transitions: aiFile.transitions,
  };

  return { enemies, archetypes, spawnTables, heatPacks, stateMachine };
}

function validateCrossRefs(
  items: Map<ItemDefId, ItemDefinition>,
  augments: Map<AugmentDefId, AugmentDefinition>,
  identification: IdentificationConfig,
  enemyBundle: EnemyContentBundle,
): void {
  const itemIds = new Map<string, unknown>([...items].map(([id]) => [id, true]));
  const augmentIds = new Map<string, unknown>([...augments].map(([id]) => [id, true]));
  const enemyIds = new Map<string, unknown>([...enemyBundle.enemies].map(([id]) => [id, true]));

  assertRefsExist([identification.diagnosticKitId], itemIds, 'identification.diagnosticKitId', 'items/identification.json');

  for (const [id, def] of augments) {
    assertRefsExist(def.incompatibleWith, augmentIds, `augment "${id}".incompatibleWith`, 'augments/chips.json');
  }

  for (const enemy of enemyBundle.enemies.values()) {
    if (!enemyBundle.archetypes.has(enemy.archetypeId)) {
      throw new ContentValidationError(
        `enemy "${enemy.id}" references unknown archetype "${enemy.archetypeId}"`,
        'enemies/catalog.json',
      );
    }
  }

  for (const table of enemyBundle.spawnTables.values()) {
    for (const entry of table.entries) {
      assertRefsExist([entry.defId], enemyIds, `spawn table "${table.id}".entries`, 'enemies/spawn-tables.json');
    }
    assertRefsExist(table.uniques.pool, enemyIds, `spawn table "${table.id}".uniques.pool`, 'enemies/spawn-tables.json');
  }

  for (const pack of enemyBundle.heatPacks.values()) {
    for (const member of pack.members) {
      assertRefsExist([member.defId], enemyIds, `heat pack "${pack.effectId}".members`, 'enemies/spawn-tables.json');
    }
  }
}

export function loadContentCatalog(fs: ContentFs): ContentCatalog {
  // Faction defs (`data/factions/*.json`) load via `src/factions/content.ts` — not here.
  // See `loadFactionDefinitions()`; intentional split so IContentLoader stays items/enemies.
  const items = loadItemCatalogs(fs);
  const augments = loadAugments(fs);
  const augmentSlots = loadAugmentSlots(fs);
  const corruption = loadCorruption(fs);
  const identification = loadIdentification(fs);
  const enemyBundle = loadEnemyBundle(fs);

  validateCrossRefs(items, augments, identification, enemyBundle);

  return {
    items,
    augments,
    augmentSlots,
    corruption,
    identification,
    enemies: buildEnemyCatalog(enemyBundle),
  };
}

export class ContentLoader implements IContentLoader {
  private catalog: ContentCatalog | null = null;

  async loadAll(rootPath: string): Promise<ContentCatalog> {
    const catalog = loadContentCatalog(nodeContentFs(rootPath));
    this.catalog = catalog;
    return catalog;
  }

  getItem(defId: ItemDefId): ItemDefinition | undefined {
    return this.catalog?.items.get(defId);
  }

  getAugment(defId: AugmentDefId): AugmentDefinition | undefined {
    return this.catalog?.augments.get(defId);
  }

  /** Full catalog after loadAll — undefined until loaded. */
  getCatalog(): ContentCatalog | undefined {
    return this.catalog ?? undefined;
  }
}

export function createContentLoader(): ContentLoader {
  return new ContentLoader();
}

export async function loadContentFromDisk(rootPath: string): Promise<ContentCatalog> {
  return createContentLoader().loadAll(rootPath);
}

export { ContentValidationError };
