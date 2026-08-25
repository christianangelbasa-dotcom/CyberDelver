import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnBudget } from './spawn-density.js';
import { loadFloorContentFromDisk } from './node-io.js';
import { DungeonGenerator, generateUndercityRun, type GeneratedFloor } from './generator.js';
import { createFog, getFog, markSeen, markVisited, listAutoexploreFrontier } from './fog.js';
import { revealDisk } from './los.js';
import { ASCII_LEGEND, formatFloorHeader, overlaysFromSpawns, renderFloorAscii } from './renderer.js';
import { checkFloorInvariants } from './invariants.js';
import { isPassableCell } from './cells.js';
import { getCell } from '../core/floor.js';

const SEED = 'neon-rain-01';
const LOS_RADIUS = 7;

function repoPaths(): { root: string; dataRoot: string; sampleDir: string } {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = join(here, '..', '..');
  return { root, dataRoot: join(root, 'data'), sampleDir: join(root, 'data', 'floors', 'samples') };
}

function simulateEntranceFog(floor: GeneratedFloor['floor']): ReturnType<typeof createFog> {
  const fog = createFog(floor.width, floor.height);
  const up = floor.features.find((f) => f.kind === 'stairs_up');
  if (!up) return fog;
  revealDisk(floor, up.x, up.y, LOS_RADIUS, (x, y) => markSeen(fog, x, y));
  markVisited(fog, up.x, up.y);
  const passable = (x: number, y: number) => {
    const cell = getCell(floor, x, y);
    return Boolean(cell && isPassableCell(cell));
  };
  const frontier = listAutoexploreFrontier(fog, passable);
  for (const step of frontier.slice(0, 3)) {
    markVisited(fog, step.x, step.y);
  }
  return fog;
}

function fogCounts(floor: GeneratedFloor['floor'], fog: ReturnType<typeof createFog>): string {
  let unexplored = 0;
  let seen = 0;
  let visited = 0;
  for (let y = 0; y < floor.height; y++) {
    for (let x = 0; x < floor.width; x++) {
      const s = getFog(fog, x, y);
      if (s === 'visited') visited++;
      else if (s === 'seen') seen++;
      else unexplored++;
    }
  }
  return `fog tiles  visited=${visited}  seen-not-visited=${seen}  unexplored=${unexplored}`;
}

function renderSample(gen: GeneratedFloor, seed: string, contentTiles: Parameters<typeof renderFloorAscii>[1]): string {
  const up = gen.floor.features.find((f) => f.kind === 'stairs_up');
  const fog = simulateEntranceFog(gen.floor);
  const header = formatFloorHeader(gen.floor, {
    seed,
    vaults: gen.meta.vaults.map((v) => `${v.id}@(${v.x},${v.y})`),
    heat: 0,
    spawnBudget: `base=${gen.meta.spawnBudget.baseCount}  slots=${gen.meta.spawnSlots.length}  loot=${gen.meta.lootSlots.length}  band=${gen.meta.spawnBudget.bandId}`,
  });
  const full = renderFloorAscii(gen.floor, contentTiles, {
    overlays: overlaysFromSpawns(gen.meta.spawnSlots),
    player: up ? { x: up.x, y: up.y } : undefined,
  });
  const fow = renderFloorAscii(gen.floor, contentTiles, {
    fog,
    losOrigin: up,
    losRadius: LOS_RADIUS,
    player: up ? { x: up.x, y: up.y } : undefined,
  });
  return [
    header,
    fogCounts(gen.floor, fog),
    '',
    '-- fully revealed (debug) --',
    full,
    '',
    '-- fog of war from stairs_up (LOS r=7; 3 adjacent tiles visited) --',
    fow,
    '',
    ASCII_LEGEND,
  ].join('\n');
}

function heatTable(content: ReturnType<typeof loadFloorContentFromDisk>): string {
  const uc = content.branches.get('undercity')!;
  const lines = ['Heat × depth spawn budget (undercity, heatResponse=1.0):', 'depth  heat    mul    base  adjusted  extra  band'];
  for (const depth of [1, 2, 3]) {
    for (const heat of [0, 200, 500, 800, 1000]) {
      const b = spawnBudget({
        heatFile: content.heatSpawn,
        heat,
        depth,
        baseCount: uc.spawn.baseCount,
        perDepth: uc.spawn.perDepth,
        heatResponse: uc.spawn.heatResponse,
      });
      lines.push(
        `${String(depth).padStart(5)}  ${String(heat).padStart(4)}  ${b.densityMul.toFixed(2).padStart(5)}  ${String(b.baseCount).padStart(4)}  ${String(b.heatAdjustedCount).padStart(8)}  ${String(b.extraFromHeat).padStart(5)}  ${b.bandId}`,
      );
    }
  }
  return lines.join('\n');
}

function main(): void {
  const { dataRoot, sampleDir } = repoPaths();
  const content = loadFloorContentFromDisk(dataRoot);
  const gen = new DungeonGenerator(content);
  const floors = generateUndercityRun(gen, SEED, 3);

  mkdirSync(sampleDir, { recursive: true });
  const chunks: string[] = [
    `CYBERDELVER sample Undercity 1–3  seed=${SEED}`,
    `Vaults loaded: ${content.vaults.map((v) => v.id).join(', ')}`,
    '',
    heatTable(content),
    '',
  ];

  let failed = false;
  for (const g of floors) {
    const inv = checkFloorInvariants(g.floor);
    if (!inv.ok) {
      failed = true;
      chunks.push(`INVARIANT FAIL ${g.floor.id}: ${inv.errors.join('; ')}`);
    }
    const text = renderSample(g, SEED, content.tiles);
    chunks.push(text, '');
    writeFileSync(join(sampleDir, `undercity-${g.floor.depth}.txt`), text, 'utf8');
  }

  const f2 = floors[1]!;
  const f3 = floors[2]!;
  const hasServer = f2.floor.features.some((f) => f.kind === 'branch_portal' && f.defId === 'server_vaults');
  const hasClinic = f3.floor.features.some((f) => f.kind === 'branch_portal' && f.defId === 'black_clinic');
  if (!hasServer) {
    failed = true;
    chunks.push('INVARIANT FAIL: undercity:2 missing Server Vaults portal');
  }
  if (!hasClinic) {
    failed = true;
    chunks.push('INVARIANT FAIL: undercity:3 missing Black Clinic portal');
  }

  const combined = chunks.join('\n');
  writeFileSync(join(sampleDir, 'undercity-1-3.txt'), combined, 'utf8');
  process.stdout.write(combined + '\n');
  if (failed) {
    process.stderr.write('generation self-check failed\n');
    process.exitCode = 1;
  }
}

main();
