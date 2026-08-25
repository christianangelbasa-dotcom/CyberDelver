import type { ComposedCell } from './compositor.js';

export type Camera = {
  x0: number;
  y0: number;
  width: number;
  height: number;
};

/** Center camera on a world coordinate, clamped to map bounds. */
export function computeCamera(
  mapWidth: number,
  mapHeight: number,
  centerX: number,
  centerY: number,
  viewWidth: number,
  viewHeight: number,
): Camera {
  const width = Math.min(viewWidth, mapWidth);
  const height = Math.min(viewHeight, mapHeight);

  let x0 = centerX - Math.floor(width / 2);
  let y0 = centerY - Math.floor(height / 2);

  if (mapWidth > width) {
    x0 = Math.max(0, Math.min(mapWidth - width, x0));
  } else {
    x0 = 0;
  }

  if (mapHeight > height) {
    y0 = Math.max(0, Math.min(mapHeight - height, y0));
  } else {
    y0 = 0;
  }

  return { x0, y0, width, height };
}

const EMPTY_CELL: ComposedCell = { glyph: ' ', color: 'default' };

/** Slice a full-floor grid to the visible viewport, padding if the map is smaller. */
export function sliceViewport(
  grid: ComposedCell[][],
  camera: Camera,
  viewWidth: number,
  viewHeight: number,
): ComposedCell[][] {
  const rows: ComposedCell[][] = [];
  for (let vy = 0; vy < viewHeight; vy++) {
    const row: ComposedCell[] = [];
    for (let vx = 0; vx < viewWidth; vx++) {
      const wx = camera.x0 + vx;
      const wy = camera.y0 + vy;
      if (wx < 0 || wy < 0 || wy >= grid.length) {
        row.push(EMPTY_CELL);
        continue;
      }
      const sourceRow = grid[wy];
      if (!sourceRow || wx >= sourceRow.length) {
        row.push(EMPTY_CELL);
        continue;
      }
      row.push(sourceRow[wx] ?? EMPTY_CELL);
    }
    rows.push(row);
  }
  return rows;
}
