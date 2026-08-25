import type { FloorId } from '../core/types.js';
import { getCell, inBounds } from '../core/floor.js';
import { DEFAULT_CLOCK_CONSTANTS } from '../core/clock.js';
import type { WorldState } from '../core/world.js';
import { getComponent, requireComponent } from '../entities/entity.js';
import type { IMapMutator, IMapQuery, MapMutation } from '../interfaces/dungeon.js';
import type { ActionDescriptor, ActionIntent, GameEvent } from '../events/events.js';
import { isPassableCell } from './cells.js';
import { hasLineOfSight as losOnFloor } from './los.js';

export type MapResolveResult = {
  events: GameEvent[];
  autCostOverride?: number;
  heatOverride?: number;
};

const MAP_ACTION_KINDS = new Set<ActionIntent['kind']>(['move', 'wait', 'autoexplore_step']);

function isMapAction(kind: ActionIntent['kind']): boolean {
  return MAP_ACTION_KINDS.has(kind);
}

export class MapQuery implements IMapQuery {
  inBounds(world: WorldState, floorId: FloorId, x: number, y: number): boolean {
    const floor = world.floors.get(floorId);
    if (!floor) return false;
    return inBounds(floor, x, y);
  }

  isPassable(world: WorldState, floorId: FloorId, x: number, y: number): boolean {
    const floor = world.floors.get(floorId);
    if (!floor) return false;
    const cell = getCell(floor, x, y);
    return Boolean(cell && isPassableCell(cell));
  }

  hasLineOfSight(
    world: WorldState,
    floorId: FloorId,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): boolean {
    const floor = world.floors.get(floorId);
    if (!floor) return false;
    return losOnFloor(floor, from, to);
  }

  coverAt(world: WorldState, floorId: FloorId, x: number, y: number): 'none' | 'half' | 'full' {
    const floor = world.floors.get(floorId);
    if (!floor) return 'none';
    const cell = getCell(floor, x, y);
    if (!cell) return 'none';
    if (cell.flags.includes('cover')) return 'half';
    return 'none';
  }

  entitiesAt(world: WorldState, floorId: FloorId, x: number, y: number): import('../core/types.js').EntityId[] {
    const ids: import('../core/types.js').EntityId[] = [];
    for (const entity of world.entities.values()) {
      const pos = getComponent(entity, 'position');
      if (pos && pos.floorId === floorId && pos.x === x && pos.y === y) ids.push(entity.id);
    }
    return ids;
  }

  canPerform(world: WorldState, intent: ActionIntent): { ok: true } | { ok: false; reason: string } {
    const actor = world.entities.get(intent.actorId);
    if (!actor) return { ok: false, reason: 'Actor not found' };
    const turn = getComponent(actor, 'turn_actor');
    if (turn && turn.stunTurns > 0) return { ok: false, reason: 'Stunned' };

    if (intent.kind === 'wait') return { ok: true };

    if (intent.kind === 'move' || intent.kind === 'autoexplore_step') {
      const pos = requireComponent(actor, 'position');
      const target = intent.target;
      if (!target || target.kind !== 'direction') {
        return { ok: false, reason: 'Move requires direction target' };
      }
      const nx = pos.x + target.dx;
      const ny = pos.y + target.dy;
      if (!this.inBounds(world, pos.floorId, nx, ny)) {
        return { ok: false, reason: 'Out of bounds' };
      }
      if (!this.isPassable(world, pos.floorId, nx, ny)) {
        return { ok: false, reason: 'Blocked' };
      }
      const occupants = this.entitiesAt(world, pos.floorId, nx, ny);
      if (occupants.some((id) => id !== intent.actorId)) {
        return { ok: false, reason: 'Occupied' };
      }
      return { ok: true };
    }

    return { ok: false, reason: `Map cannot perform ${intent.kind}` };
  }

  describeAction(world: WorldState, intent: ActionIntent): ActionDescriptor | null {
    if (!isMapAction(intent.kind)) return null;
    const actor = world.entities.get(intent.actorId);
    if (!actor) return null;
    const turn = getComponent(actor, 'turn_actor');
    if (turn && turn.stunTurns > 0) return null;
    return {
      kind: intent.kind,
      autCost: DEFAULT_CLOCK_CONSTANTS.BASE_MOVE_AUT_COST,
      heatGenerated: 0,
      noiseLevel: 'quiet',
    };
  }

  resolve(world: WorldState, intent: ActionIntent): MapResolveResult {
    const check = this.canPerform(world, intent);
    if (!check.ok) {
      return { events: [] };
    }

    if (intent.kind === 'wait') {
      return { events: [], heatOverride: 0 };
    }

    if (intent.kind === 'move' || intent.kind === 'autoexplore_step') {
      const actor = world.entities.get(intent.actorId)!;
      const pos = requireComponent(actor, 'position');
      const target = intent.target!;
      if (target.kind !== 'direction') {
        return { events: [] };
      }
      const from = { floorId: pos.floorId, x: pos.x, y: pos.y };
      pos.x += target.dx;
      pos.y += target.dy;
      return {
        events: [
          {
            type: 'EntityMoved',
            entityId: intent.actorId,
            from,
            to: { floorId: pos.floorId, x: pos.x, y: pos.y },
          },
        ],
        heatOverride: 0,
      };
    }

    return { events: [] };
  }
}

export class MapMutator implements IMapMutator {
  apply(world: WorldState, mutation: MapMutation): void {
    const floor = world.floors.get(mutation.floorId);
    if (!floor) return;
    if (mutation.kind === 'set_tile') {
      const cell = getCell(floor, mutation.x, mutation.y);
      if (!cell) return;
      cell.tileId = mutation.tileId;
    } else {
      floor.features.push(mutation.feature);
    }
  }
}
