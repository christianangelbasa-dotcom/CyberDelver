import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ContentCatalog } from '../interfaces/items.js';
import { loadContentFromDisk } from './loader.js';

const MIN_WEAPONS = 15;
const MIN_CHIPS = 15;
const MIN_ENEMIES = 11;

function repoDataRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, '..', '..', 'data');
}

function weaponCount(items: Iterable<{ category: string }>): number {
  let n = 0;
  for (const item of items) {
    if (item.category === 'melee' || item.category === 'ranged' || item.category === 'hacking_tool') {
      n++;
    }
  }
  return n;
}

function countUndercitySpawnTables(catalog: ContentCatalog): number {
  const ec = catalog.enemies;
  if (!ec) return 0;
  let n = 0;
  for (let depth = 1; depth <= 10; depth++) {
    if (ec.spawnTable('undercity', depth)) n++;
  }
  return n;
}

function countHeatPacks(catalog: ContentCatalog): number {
  const ec = catalog.enemies;
  if (!ec) return 0;
  const known = ['spawn_patrol_drone', 'spawn_elite_squad', 'floor_lockdown_alarm'];
  return known.filter((id) => ec.heatPack(id)).length;
}

async function main(): Promise<void> {
  const dataRoot = process.argv[2] ?? repoDataRoot();
  const catalog = await loadContentFromDisk(dataRoot);

  const weapons = weaponCount(catalog.items.values());
  const chips = catalog.augments.size;
  const enemies = catalog.enemies?.all().length ?? 0;

  const lines = [
    'CYBERDELVER content loader smoke test',
    `data root: ${dataRoot}`,
    '',
    `items (total):     ${catalog.items.size}`,
    `weapons:           ${weapons}`,
    `augments (chips):  ${chips}`,
    `enemies:           ${enemies}`,
    `augment slots:     ${catalog.augmentSlots.slots.length}`,
    `corruption bands:  ${catalog.corruption.thresholds.length}`,
    `identify pools:    ${Object.keys(catalog.identification.pools).length}`,
    `spawn tables:      ${countUndercitySpawnTables(catalog)}`,
    `heat packs:        ${countHeatPacks(catalog)}`,
    `ai states:         ${catalog.enemies?.stateMachine().states.length ?? 0}`,
  ];

  process.stdout.write(lines.join('\n') + '\n');

  const failures: string[] = [];
  if (weapons < MIN_WEAPONS) failures.push(`weapons ${weapons} < ${MIN_WEAPONS}`);
  if (chips < MIN_CHIPS) failures.push(`chips ${chips} < ${MIN_CHIPS}`);
  if (enemies < MIN_ENEMIES) failures.push(`enemies ${enemies} < ${MIN_ENEMIES}`);

  if (failures.length > 0) {
    process.stderr.write(`smoke test FAILED: ${failures.join('; ')}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write('smoke test OK\n');
  }
}

void main();
