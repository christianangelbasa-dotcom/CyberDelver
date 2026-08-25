/**
 * Minimal UI demo — renders a static WorldState snapshot to stdout.
 * Run: npm run ui:demo
 */
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import type { FloorState } from '../core/floor.js';
import { createEmptyWorldState } from '../core/world.js';
import { entityId, factionId, floorId, itemInstanceId } from '../core/types.js';
import { createEntity, setComponent } from '../entities/entity.js';
import { createFactionStandingEntry } from '../factions/standing.js';
import { createEventBus } from '../events/events.js';
import { createFog, markSeen, markVisited } from '../gen/fog.js';
import { revealDisk } from '../gen/los.js';
import { buildTileCatalog, type TilesFile } from '../gen/tiles.js';
import { createUiRenderer } from './renderer.js';

function loadTileCatalog(): ReturnType<typeof buildTileCatalog> {
  const root = join(process.cwd(), 'data');
  const raw = readFileSync(join(root, 'floors', 'tiles.json'), 'utf8');
  return buildTileCatalog(JSON.parse(raw) as TilesFile);
}

function demoFloor(id: string): FloorState {
  const width = 40;
  const height = 24;
  const cells = Array.from({ length: width * height }, (_, i) => {
    const x = i % width;
    const y = Math.floor(i / width);
    const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    const hazard = x === 10 && y === 8;
    return {
      tileId: border ? 'wall' : hazard ? 'toxic_runoff' : 'floor',
      items: x === 15 && y === 12 ? [itemInstanceId('loot-1')] : [],
      flags: hazard ? (['hazard'] as const) : [],
    };
  });

  return {
    id: floorId(id),
    branchId: 'undercity',
    depth: 3,
    width,
    height,
    cells: cells.map((c) => ({ ...c, flags: [...c.flags] })),
    features: [{ kind: 'stairs_down', x: 38, y: 12 }],
  };
}

function main(): void {
  const catalog = loadTileCatalog();
  const pid = entityId('player-demo');
  const fid = floorId('undercity:3');
  const floor = demoFloor('undercity:3');

  const world = createEmptyWorldState(
    { seed: 'ui-demo', createdAt: new Date().toISOString(), playTimeMs: 0, chassisId: undefined, originId: undefined },
    pid,
    fid,
  );
  world.floors.set(fid, floor);
  world.clock.playerTurnIndex = 847;
  world.heat.byFloor.set(fid, 312);

  const player = createEntity(pid);
  setComponent(player, { kind: 'player_tag' });
  setComponent(player, { kind: 'position', floorId: fid, x: 20, y: 12 });
  setComponent(player, {
    kind: 'stats',
    hp: 42,
    maxHp: 55,
    might: 10,
    finesse: 12,
    tech: 8,
    credits: 1240,
  });
  setComponent(player, {
    kind: 'turn_actor',
    speed: 100,
    energy: 100,
    actionCostMultiplier: 1,
    stunTurns: 0,
  });
  setComponent(player, {
    kind: 'augment_slots',
    slotCapacity: { neural: 1, combat: 1, skeletal: 1, dermal: 1 },
    slots: {
      neural: { instanceId: 'a1', defId: 'black_ice_dampener' as never, cooldowns: {}, properties: {} },
      combat: { instanceId: 'a2', defId: 'reflex_booster' as never, cooldowns: {}, properties: {} },
      dermal: { instanceId: 'a3', defId: 'subdermal_plating' as never, cooldowns: {}, properties: {} },
    },
  });
  setComponent(player, { kind: 'cyber_corruption', level: 18, max: 40 });

  const drone = createEntity(entityId('drone-1'));
  setComponent(drone, { kind: 'position', floorId: fid, x: 24, y: 10 });
  setComponent(drone, { kind: 'renderable', glyph: 'g', color: 'neon_magenta' });
  setComponent(drone, { kind: 'monster_tag', defId: 'patrol_drone' as never });

  world.entities.set(pid, player);
  world.entities.set(drone.id, drone);

  world.itemInstances.set(itemInstanceId('loot-1'), {
    id: itemInstanceId('loot-1'),
    defId: 'credits_cache' as never,
    quantity: 1,
    identified: true,
    appearanceSeed: 1,
    properties: {},
  });

  const ripper = factionId('ripper_doc');
  world.factionStandings.entries.set(ripper, {
    ...createFactionStandingEntry(ripper),
    standing: 12,
    wrath: 'none',
    unlockedBoonIds: ['ripper_discount'],
  });

  const fog = createFog(floor.width, floor.height);
  revealDisk(floor, 20, 12, 7, (x, y) => markSeen(fog, x, y));
  markVisited(fog, 20, 12);
  for (let y = 10; y <= 14; y++) {
    for (let x = 18; x <= 22; x++) markVisited(fog, x, y);
  }
  world.exploredMemory.set(fid, fog);

  const bus = createEventBus();
  const ui = createUiRenderer(bus, {
    content: {
      tileCatalog: catalog,
      getItemDef: () => ({ glyph: '$', color: 'corpo_gold', tags: ['quest'], name: 'Cache' } as never),
    },
    viewportWidth: 79,
    viewportHeight: 12,
    messageLogLines: 2,
  });

  bus.emit({
    type: 'MessageLog',
    message: 'The patrol drone sparks as your blade finds its power cell.',
    severity: 'info',
  });
  bus.emit({
    type: 'MessageLog',
    message: 'Heat rises. Something heavier is routing toward your grid.',
    severity: 'warning',
  });

  process.stdout.write(ui.render(world));
  process.stdout.write('\n');
}

main();
