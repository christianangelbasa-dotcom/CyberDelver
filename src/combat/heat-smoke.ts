/**
 * Smoke: IHeatRules passive drift, action heat, threshold crossings.
 * Run: npm run heat:smoke
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFloorHeat } from '../core/clock.js';
import { createEmptyWorldState } from '../core/world.js';
import { entityId, floorId } from '../core/types.js';
import { createEntity, setComponent } from '../entities/entity.js';
import type { FloorState } from '../core/floor.js';
import { TurnPipeline } from '../core/turn-pipeline.js';
import { createEventBus } from '../events/events.js';
import { createHeatRules, loadHeatConfig } from './heat-rules.js';
import { MapQuery } from '../gen/map-query.js';
import type { ICombatResolver } from '../interfaces/combat.js';
import type { IItemResolver } from '../interfaces/items.js';
import type { IFactionRules } from '../interfaces/factions.js';
import type { IAIRegistry } from '../interfaces/ai.js';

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

const noopAi: IAIRegistry = { get: () => undefined };

function main(): void {
  const dataRoot = repoDataRoot();
  const config = loadHeatConfig(dataRoot);
  const heat = createHeatRules({ config });

  const errors: string[] = [];

  // --- unit: action heat defaults (ARCHITECTURE §2.4.2) ---
  const world = createEmptyWorldState(
    { seed: 'heat-smoke', createdAt: new Date().toISOString(), playTimeMs: 0 },
    entityId('player'),
    floorId('undercity:1'),
  );
  const fid = floorId('undercity:1');

  if (heat.heatForAction(world, { floorId: fid, source: 'action', action: { actorId: entityId('p'), kind: 'attack' } }) !== 5) {
    errors.push('attack heat expected 5');
  }
  if (heat.heatForAction(world, { floorId: fid, source: 'action', action: { actorId: entityId('p'), kind: 'fire' } }) !== 25) {
    errors.push('fire heat expected 25');
  }
  if (
    heat.heatForAction(world, {
      floorId: fid,
      source: 'action',
      action: { actorId: entityId('p'), kind: 'hack', payload: { outcome: 'failed' } },
    }) !== 40
  ) {
    errors.push('hack_fail heat expected 40');
  }
  if (heat.heatForAction(world, { floorId: fid, source: 'action', action: { actorId: entityId('p'), kind: 'break_door' } }) !== 30) {
    errors.push('break_door heat expected 30');
  }

  // --- unit: threshold crossings ---
  const thresholdEvents = heat.checkThresholds(world, fid, 0, 850);
  const crossed = thresholdEvents.filter((e) => e.type === 'HeatThresholdCrossed');
  if (crossed.length !== 3) errors.push(`expected 3 HeatThresholdCrossed, got ${crossed.length}`);
  const ids = crossed.map((e) => (e.type === 'HeatThresholdCrossed' ? e.thresholdId : ''));
  for (const expected of ['patrol_ping', 'elite_response', 'lockdown']) {
    if (!ids.includes(expected)) errors.push(`missing threshold ${expected}`);
  }

  // --- integration: passive drift via TurnPipeline wait loop ---
  const pid = entityId('player-1');
  const runWorld = createEmptyWorldState(
    { seed: 'heat-smoke', createdAt: new Date().toISOString(), playTimeMs: 0 },
    pid,
    fid,
  );
  runWorld.floors.set(fid, tinyFloor('undercity:1'));

  const player = createEntity(pid);
  setComponent(player, { kind: 'player_tag' });
  setComponent(player, { kind: 'position', floorId: fid, x: 2, y: 2 });
  setComponent(player, {
    kind: 'turn_actor',
    speed: 100,
    energy: 100_000,
    actionCostMultiplier: 1,
    stunTurns: 0,
  });
  runWorld.entities.set(pid, player);

  const pipelineHeat = createHeatRules({ config });
  const pipeline = new TurnPipeline({
    map: new MapQuery(),
    combat: noopCombat,
    items: noopItems,
    factions: noopFactions,
    heat: pipelineHeat,
    ai: noopAi,
    events: createEventBus(),
  });

  const waitTurns = 50;
  for (let i = 0; i < waitTurns; i++) {
    pipeline.executePlayerTurn(runWorld, {
      actorId: pid,
      kind: 'wait',
    });
  }

  const floorHeat = getFloorHeat(runWorld.heat, fid);
  if (floorHeat <= 0) {
    errors.push(`passive drift: expected heat > 0 after ${waitTurns} waits, got ${floorHeat}`);
  }

  if (errors.length > 0) {
    console.error('heat-smoke FAILED:', errors.join('; '));
    process.exitCode = 1;
    return;
  }

  console.log('heat-smoke OK');
  console.log(`  action heat: attack=5 fire=25 hack_fail=40 break_door=30`);
  console.log(`  thresholds crossed: ${ids.join(', ')}`);
  console.log(`  passive drift: ${floorHeat.toFixed(2)} heat after ${waitTurns} waits`);
}

main();
