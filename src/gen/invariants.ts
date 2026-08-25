import type { FloorState } from '../core/floor.js';
import { getCell } from '../core/floor.js';
import { isPassableCell } from './cells.js';

export type InvariantResult = { ok: boolean; errors: string[] };

export function checkFloorInvariants(floor: FloorState): InvariantResult {
  const errors: string[] = [];
  const up = floor.features.find((f) => f.kind === 'stairs_up');
  const down = floor.features.find((f) => f.kind === 'stairs_down');
  if (!up) errors.push('missing stairs_up');
  if (floor.depth > 0 && !down && floor.branchId === 'undercity' && floor.depth < 12) {
    // down required except at branch max — caller can ignore
  }
  if (up && !isPassableAt(floor, up.x, up.y)) errors.push('stairs_up not passable');
  if (down && !isPassableAt(floor, down.x, down.y)) errors.push('stairs_down not passable');

  const origin = up ?? down ?? firstPassable(floor);
  if (!origin) {
    errors.push('no passable tiles');
    return { ok: false, errors };
  }
  const flooded = flood(floor, origin.x, origin.y);
  if (down && !flooded.has(down.y * floor.width + down.x)) {
    errors.push('stairs_down unreachable from stairs_up');
  }
  for (const f of floor.features) {
    if (!flooded.has(f.y * floor.width + f.x) && isPassableAt(floor, f.x, f.y)) {
      errors.push(`feature ${f.kind} at ${f.x},${f.y} unreachable`);
    }
  }
  return { ok: errors.length === 0, errors };
}

function isPassableAt(floor: FloorState, x: number, y: number): boolean {
  const cell = getCell(floor, x, y);
  return Boolean(cell && isPassableCell(cell));
}

function firstPassable(floor: FloorState): { x: number; y: number } | undefined {
  for (let y = 0; y < floor.height; y++) {
    for (let x = 0; x < floor.width; x++) {
      if (isPassableAt(floor, x, y)) return { x, y };
    }
  }
  return undefined;
}

function flood(floor: FloorState, sx: number, sy: number): Set<number> {
  const seen = new Set<number>();
  const stack: [number, number][] = [[sx, sy]];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    const i = y * floor.width + x;
    if (seen.has(i)) continue;
    if (!isPassableAt(floor, x, y)) continue;
    seen.add(i);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}
