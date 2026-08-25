/**
 * End-to-end TurnPipeline smoke with real resolvers (not noops).
 * Run: npm run play:smoke
 */
import type { FloorState } from '../core/floor.js';
import { getFloorHeat } from '../core/clock.js';
import type { ContentCatalog } from '../interfaces/items.js';
import {
  defId,
  entityId,
  floorId,
  itemInstanceId,
  type EntityId,
  type FloorId,
  type ItemDefId,
  type MonsterDefId,
} from '../core/types.js';
import { createEmptyWorldState } from '../core/world.js';
import { createEntity, requireComponent, setComponent } from '../entities/entity.js';
import { spawnEnemyFromDef } from '../enemies/spawn.js';
import { createItemInstance } from '../items/item.js';
import { createGameDeps } from './game-deps.js';

function tinyFloor(id: string): FloorState {
  const width = 8;
  const height = 8;
  const cells = Array.from({ length: width * height }, () => ({
    tileId: 'floor',
    items: [] as never[],
    flags: [] as never[],
  }));
  return { id: floorId(id), branchId: 'undercity', depth: 1, width, height, cells, features: [] };
}

function buildSmokeWorld(catalog: ContentCatalog): {
  world: ReturnType<typeof createEmptyWorldState>;
  playerId: EntityId;
  enemyId: EntityId;
  fid: FloorId;
} {
  const pid = entityId('player-smoke');
  const eid = entityId('enemy-smoke');
  const fid = floorId('undercity:1');

  const world = createEmptyWorldState(
    { seed: 'play-smoke', createdAt: new Date().toISOString(), playTimeMs: 0 },
    pid,
    fid,
  );
  world.floors.set(fid, tinyFloor('undercity:1'));

  const player = createEntity(pid);
  setComponent(player, { kind: 'player_tag' });
  setComponent(player, { kind: 'position', floorId: fid, x: 2, y: 2 });
  setComponent(player, {
    kind: 'stats',
    hp: 30,
    maxHp: 30,
    might: 10,
    finesse: 12,
    tech: 8,
    credits: 500,
  });
  setComponent(player, {
    kind: 'turn_actor',
    speed: 100,
    energy: 10_000,
    actionCostMultiplier: 1,
    stunTurns: 0,
  });
  setComponent(player, { kind: 'inventory', itemIds: [], capacity: 20 });
  setComponent(player, {
    kind: 'augment_slots',
    slotCapacity: { combat: 1, neural: 1, dermal: 1 },
    slots: {},
  });
  setComponent(player, { kind: 'equipment', slots: {} });
  setComponent(player, {
    kind: 'skills',
    skills: {
      melee: { level: 5, progress: 0 },
      gunplay: { level: 0, progress: 0 },
      evasion: { level: 3, progress: 0 },
      augment_handling: { level: 1, progress: 0 },
    },
    unspentXp: 0,
  });
  setComponent(player, { kind: 'status_effects', effects: [] });

  const weaponDef = catalog.items.get(defId('gutter_shiv') as ItemDefId);
  if (!weaponDef?.weapon) {
    throw new Error('gutter_shiv missing from content catalog');
  }

  const weaponId = itemInstanceId('smoke-weapon');
  const weaponInstance = createItemInstance(weaponId, weaponDef.id, 1);
  weaponInstance.identified = true;
  weaponInstance.properties.durability = weaponDef.weapon.durability;
  world.itemInstances.set(weaponId, weaponInstance);
  requireComponent(player, 'equipment').slots.primary = weaponId;

  const chipId = itemInstanceId('smoke-chip');
  const chipInstance = createItemInstance(chipId, defId('street_reflex_chip') as ItemDefId, 2);
  world.itemInstances.set(chipId, chipInstance);
  requireComponent(player, 'inventory').itemIds.push(chipId);

  world.entities.set(pid, player);

  const enemyCatalog = catalog.enemies;
  if (!enemyCatalog) {
    throw new Error('Content catalog missing enemies');
  }
  const enemyDef = enemyCatalog.get(defId('watcher_drone') as MonsterDefId);
  if (!enemyDef) {
    throw new Error('watcher_drone missing from content catalog');
  }
  spawnEnemyFromDef(world, enemyDef, {
    entityId: eid,
    floorId: fid,
    x: 4,
    y: 2,
    energy: 5_000,
  });

  return { world, playerId: pid, enemyId: eid, fid };
}

function rejectionReason(events: { type: string; reason?: string }[]): string {
  const rejected = events.find((e) => e.type === 'ActionRejected');
  return rejected?.reason ?? 'unknown';
}

async function main(): Promise<void> {
  const errors: string[] = [];
  const eventTypes: string[] = [];

  try {
    const { catalog, pipeline } = await createGameDeps();
    const { world, playerId, enemyId, fid } = buildSmokeWorld(catalog);
    const initialHeat = getFloorHeat(world.heat, fid);

    const turns = [
      {
        label: 'move',
        intent: {
          actorId: playerId,
          kind: 'move' as const,
          target: { kind: 'direction' as const, dx: 1, dy: 0 },
        },
      },
      { label: 'wait', intent: { actorId: playerId, kind: 'wait' as const } },
      {
        label: 'attack',
        intent: {
          actorId: playerId,
          kind: 'attack' as const,
          target: { kind: 'entity' as const, entityId: enemyId },
        },
      },
      { label: 'wait-2', intent: { actorId: playerId, kind: 'wait' as const } },
      { label: 'wait-3', intent: { actorId: playerId, kind: 'wait' as const } },
    ];

    for (const turn of turns) {
      const result = pipeline.executePlayerTurn(world, turn.intent);
      for (const event of result.events) {
        eventTypes.push(event.type);
      }
      if (!result.turnConsumed) {
        errors.push(`${turn.label}: turn not consumed (${rejectionReason(result.events)})`);
      }
    }

    const pos = requireComponent(world.entities.get(playerId)!, 'position');
    if (pos.x !== 3 || pos.y !== 2) {
      errors.push(`player expected at (3,2), got (${pos.x},${pos.y})`);
    }

    if (!eventTypes.includes('EntityMoved')) {
      errors.push('missing EntityMoved');
    }
    if (!eventTypes.includes('TurnComplete')) {
      errors.push('missing TurnComplete');
    }

    const combatSignals = eventTypes.filter((t) =>
      t === 'EntityDamaged' || t === 'MessageLog' || t === 'EntityDied',
    );
    if (combatSignals.length === 0) {
      errors.push('attack turn produced no combat-related events');
    }

    const finalHeat = getFloorHeat(world.heat, fid);
    if (finalHeat <= initialHeat) {
      errors.push(`heat should increase over turns (${initialHeat} -> ${finalHeat})`);
    }

    const credits = requireComponent(world.entities.get(playerId)!, 'stats').credits;
    if (credits !== 500) {
      errors.push(`starting credits changed unexpectedly (${credits})`);
    }

    const inv = requireComponent(world.entities.get(playerId)!, 'inventory');
    if (!inv.itemIds.includes(itemInstanceId('smoke-chip'))) {
      errors.push('inventory chip missing after smoke turns');
    }

    if (errors.length > 0) {
      console.error('play-smoke FAILED:', errors.join('; '));
      process.exitCode = 1;
      return;
    }

    const turnCount = eventTypes.filter((t) => t === 'TurnComplete').length;
    console.log('play-smoke OK');
    console.log(`  turns: ${turnCount} (move, wait, attack, wait, wait)`);
    console.log(`  player position: (${pos.x},${pos.y})`);
    console.log(`  heat: ${initialHeat.toFixed(2)} -> ${finalHeat.toFixed(2)}`);
    console.log(`  event kinds: ${[...new Set(eventTypes)].sort().join(', ')}`);
  } catch (err) {
    console.error('play-smoke FAILED: uncaught error', err);
    process.exitCode = 1;
  }
}

main();
