import type { FloorId } from '../core/types.js';
import { getCell } from '../core/floor.js';
import { getFloorHeat } from '../core/clock.js';
import type { WorldState } from '../core/world.js';
import { getComponent } from '../entities/entity.js';
import type { GameEvent } from '../events/events.js';
import type { HeatSpawnRequest, IHeatSpawnHandler } from '../interfaces/factions.js';
import { isPassableCell } from './cells.js';
import type { FloorContent } from './content.js';
import { asFogBitset, getFog } from './fog.js';
import { extraCountForEffect } from './spawn-density.js';
import { nextInt } from './rng.js';
import { STREAM_SPAWN, type SpawnSlot } from './generator.js';

export type PendingSpawn = SpawnSlot & {
  floorId: FloorId;
  effectId: string;
  heat: number;
};

/**
 * Map-side handler for Ambiguity A4: IHeatRules emits HeatSpawnRequest;
 * this places slots. Combat/AI instantiates monsters from `drainPendingSpawns`.
 */
export class HeatSpawnPlacer implements IHeatSpawnHandler {
  private pending: PendingSpawn[] = [];

  constructor(private readonly content: FloorContent) {}

  drainPendingSpawns(): PendingSpawn[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  handleSpawnRequest(world: WorldState, request: HeatSpawnRequest): GameEvent[] {
    const floor = world.floors.get(request.floorId);
    if (!floor) return [];

    const counts = extraCountForEffect(this.content.heatSpawn, request.effectId, (min, max) =>
      nextInt(world.rng, STREAM_SPAWN, min, max),
    );
    if (counts.length === 0) return [];

    const player = world.entities.get(world.playerId);
    const playerPos = player ? getComponent(player, 'position') : undefined;
    const fog = asFogBitset(world.exploredMemory.get(request.floorId), floor.width, floor.height);
    const minGap = this.content.heatSpawn.minEmptyTilesBetweenSpawns;
    const preferUnexplored = this.content.heatSpawn.preferUnexplored;

    const candidates: { x: number; y: number; score: number }[] = [];
    for (let y = 0; y < floor.height; y++) {
      for (let x = 0; x < floor.width; x++) {
        const cell = getCell(floor, x, y);
        if (!cell || !isPassableCell(cell) || cell.flags.includes('hazard')) continue;
        if (floor.features.some((f) => f.x === x && f.y === y)) continue;
        const fogState = getFog(fog, x, y);
        if (preferUnexplored && fogState === 'visited') continue;
        let score = 0;
        if (fogState === 'unexplored') score += 30;
        else if (fogState === 'seen') score += 10;
        if (playerPos && playerPos.floorId === request.floorId) {
          score += Math.abs(playerPos.x - x) + Math.abs(playerPos.y - y);
        }
        candidates.push({ x, y, score });
      }
    }
    candidates.sort((a, b) => b.score - a.score);

    const placed: PendingSpawn[] = [];
    for (const group of counts) {
      for (let n = 0; n < group.count; n++) {
        const pick = candidates.find((c) =>
          placed.every((p) => Math.abs(p.x - c.x) + Math.abs(p.y - c.y) >= minGap),
        );
        if (!pick) break;
        const slot: PendingSpawn = {
          floorId: request.floorId,
          x: pick.x,
          y: pick.y,
          monsterId: group.monsterId,
          source: 'heat',
          effectId: request.effectId,
          heat: request.heat,
        };
        placed.push(slot);
        const i = candidates.indexOf(pick);
        if (i >= 0) candidates.splice(i, 1);
      }
    }

    this.pending.push(...placed);
    const heatNow = getFloorHeat(world.heat, request.floorId);
    if (placed.length === 0) return [];
    return [
      {
        type: 'MessageLog',
        message: heatMessage(request.effectId, placed.length, heatNow),
        severity: request.effectId === 'floor_lockdown_alarm' ? 'danger' : 'warning',
      },
    ];
  }
}

function heatMessage(effectId: string, n: number, heat: number): string {
  if (effectId === 'spawn_patrol_drone') {
    return `Heat ${heat}: ${n} patrol contact${n === 1 ? '' : 's'} inbound on unmapped grid.`;
  }
  if (effectId === 'spawn_elite_squad') {
    return `Heat ${heat}: corporate response team deploying (${n}). Linger tax is due.`;
  }
  if (effectId === 'floor_lockdown_alarm') {
    return `Heat ${heat}: LOCKDOWN. Kill-team markers bloom on the grid (${n}). Descend or die.`;
  }
  return `Heat ${heat} draws ${n} new contacts.`;
}
