import type { FloorState } from '../core/floor.js';
import { getCell } from '../core/floor.js';
import { blocksLosCell } from './cells.js';

/** Bresenham LOS. A wall can be seen but not seen through (unless transparent). */
export function hasLineOfSight(
  floor: FloorState,
  from: { x: number; y: number },
  to: { x: number; y: number },
): boolean {
  const cells = bresenham(from.x, from.y, to.x, to.y);
  for (let i = 1; i < cells.length; i++) {
    const c = cells[i]!;
    if (c.x === to.x && c.y === to.y) return true;
    const tile = getCell(floor, c.x, c.y);
    if (!tile) return false;
    if (blocksLosCell(tile)) return false;
  }
  return true;
}

export function bresenham(x0: number, y0: number, x1: number, y1: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  for (;;) {
    out.push({ x, y });
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
  return out;
}

export function revealDisk(
  floor: FloorState,
  ox: number,
  oy: number,
  radius: number,
  onSeen: (x: number, y: number) => void,
): void {
  const r2 = radius * radius;
  for (let y = oy - radius; y <= oy + radius; y++) {
    for (let x = ox - radius; x <= ox + radius; x++) {
      if (x < 0 || y < 0 || x >= floor.width || y >= floor.height) continue;
      const dx = x - ox;
      const dy = y - oy;
      if (dx * dx + dy * dy > r2) continue;
      if (hasLineOfSight(floor, { x: ox, y: oy }, { x, y })) onSeen(x, y);
    }
  }
}
