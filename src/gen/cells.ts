import type { FloorCell } from '../core/floor.js';

export function isPassableCell(cell: FloorCell): boolean {
  return !cell.flags.includes('blocked');
}

export function blocksLosCell(cell: FloorCell): boolean {
  return cell.flags.includes('blocked') && !cell.flags.includes('transparent');
}
