/**
 * Map-only smoke: MapQuery.resolve + TurnPipeline move/stun gate.
 * Combat, items, factions, and AI remain intentionally stubbed here.
 *
 * Canonical full-resolver integration test: npm run play:smoke
 * Run: npm run map:smoke
 */
import { createEmptyWorldState } from '../core/world.js';
import { entityId, floorId } from '../core/types.js';
import { createEntity, setComponent, requireComponent } from '../entities/entity.js';
import type { FloorState } from '../core/floor.js';
import { TurnPipeline } from '../core/turn-pipeline.js';
import { createEventBus } from '../events/events.js';
import type { ICombatResolver } from '../interfaces/combat.js';
import type { IItemResolver } from '../interfaces/items.js';
import type { IFactionRules } from '../interfaces/factions.js';
import type { IAIRegistry } from '../interfaces/ai.js';
import { createHeatRules, loadHeatConfig } from '../combat/heat-rules.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFloorHeat } from '../core/clock.js';
import { MapQuery } from './map-query.js';

function repoDataRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, '..', '..', 'data');
}

function tinyFloor(id: string): FloorState {
  const width = 5;
  const height = 5;
  const cells = Array.from({ length: width * height }, () => ({
    tileId: 'floor',
    items: [] as never[],
    flags: [] as never[],
  }));
  return { id: floorId(id), branchId: 'undercity', depth: 1, width, height, cells, features: [] };
}

const noopCombat: ICombatResolver = {
  describeAction: () => null,
  canPerform: () => ({ ok: false, reason: 'combat stub' }),
  resolve: () => ({ events: [], consumed: false }),
};

const noopItems: IItemResolver = {
  describeAction: () => null,
  canPerform: () => ({ ok: false, reason: 'items stub' }),
  resolve: () => ({ events: [], consumed: false }),
  identify: () => [],
  createInstance: () => {
    throw new Error('items stub');
  },
};

const noopFactions: IFactionRules = {
  canPerform: () => ({ ok: false, reason: 'factions stub' }),
  onAction: () => [],
  onTurnEnd: () => [],
  evaluateWrath: () => [],
  invokeBoon: () => [],
  applyAugmentFactionHooks: () => [],
  getDefinition: () => undefined,
};

const noopHeat = createHeatRules({ config: loadHeatConfig(repoDataRoot()) });

const noopAi: IAIRegistry = { get: () => undefined };

function main(): void {
  const pid = entityId('player-1');
  const fid = floorId('undercity:1');
  const world = createEmptyWorldState({ seed: 'smoke', createdAt: new Date().toISOString(), playTimeMs: 0 }, pid, fid);
  world.floors.set(fid, tinyFloor('undercity:1'));

  const player = createEntity(pid);
  setComponent(player, { kind: 'player_tag' });
  setComponent(player, { kind: 'position', floorId: fid, x: 2, y: 2 });
  setComponent(player, {
    kind: 'turn_actor',
    speed: 100,
    energy: 1000,
    actionCostMultiplier: 1,
    stunTurns: 0,
  });
  world.entities.set(pid, player);

  const map = new MapQuery();
  const pipeline = new TurnPipeline({
    map,
    combat: noopCombat,
    items: noopItems,
    factions: noopFactions,
    heat: noopHeat,
    ai: noopAi,
    events: createEventBus(),
  });

  const intent = {
    actorId: pid,
    kind: 'move' as const,
    target: { kind: 'direction' as const, dx: 1, dy: 0 },
  };

  const before = { ...requireComponent(player, 'position') };
  const result = pipeline.executePlayerTurn(world, intent);
  const after = requireComponent(player, 'position');

  const moved = result.events.find((e) => e.type === 'EntityMoved');
  const turnDone = result.events.find((e) => e.type === 'TurnComplete');

  const errors: string[] = [];
  if (!result.turnConsumed) errors.push('turn not consumed');
  if (after.x !== 3 || after.y !== 2) errors.push(`position expected (3,2) got (${after.x},${after.y})`);
  if (!moved || moved.type !== 'EntityMoved') errors.push('missing EntityMoved');
  else if (moved.from.x !== 2 || moved.to.x !== 3) errors.push('EntityMoved coords wrong');
  if (!turnDone) errors.push('missing TurnComplete');
  if (before.x === after.x) errors.push('position unchanged');

  // Stun gate: rejected move, position unchanged
  const stunned = createEntity(entityId('stunned'));
  setComponent(stunned, { kind: 'position', floorId: fid, x: 1, y: 1 });
  setComponent(stunned, { kind: 'turn_actor', speed: 100, energy: 1000, actionCostMultiplier: 1, stunTurns: 2 });
  world.entities.set(stunned.id, stunned);
  const stunIntent = { actorId: stunned.id, kind: 'move' as const, target: { kind: 'direction' as const, dx: 1, dy: 0 } };
  const stunCheck = map.canPerform(world, stunIntent);
  if (stunCheck.ok) errors.push('stunned actor should fail canPerform');

  if (errors.length > 0) {
    console.error('map-move-smoke FAILED:', errors.join('; '));
    process.exitCode = 1;
    return;
  }

  console.log('map-move-smoke OK');
  console.log(`  move (${before.x},${before.y}) → (${after.x},${after.y})`);
  console.log(
    `  events: EntityMoved, TurnComplete (worldAut=${turnDone && turnDone.type === 'TurnComplete' ? turnDone.worldAut : '?'}, floorHeat=${getFloorHeat(world.heat, fid).toFixed(2)})`,
  );
}

main();
