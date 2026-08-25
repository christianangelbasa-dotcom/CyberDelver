export type BspRect = { x: number; y: number; w: number; h: number };

export type Room = BspRect & { id: number };

export type BspParams = {
  minPartition: number;
  minRoom: number;
  maxRoom: number;
  roomPad: number;
  extraLoopChance: number;
  skipLeafChance: number;
};

export type GridKind = 'wall' | 'room' | 'corridor' | 'vault' | 'door';

export type GenGrid = {
  width: number;
  height: number;
  kind: GridKind[];
};

export function idx(grid: GenGrid, x: number, y: number): number {
  return y * grid.width + x;
}

export function inGrid(grid: GenGrid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.width && y < grid.height;
}

export function createGrid(width: number, height: number): GenGrid {
  return {
    width,
    height,
    kind: new Array<GridKind>(width * height).fill('wall'),
  };
}

export function getKind(grid: GenGrid, x: number, y: number): GridKind | undefined {
  if (!inGrid(grid, x, y)) return undefined;
  return grid.kind[idx(grid, x, y)];
}

export function setKind(grid: GenGrid, x: number, y: number, kind: GridKind): void {
  if (!inGrid(grid, x, y)) return;
  grid.kind[idx(grid, x, y)] = kind;
}

export function carveRoom(grid: GenGrid, room: BspRect, kind: GridKind = 'room'): void {
  for (let y = room.y; y < room.y + room.h; y++) {
    for (let x = room.x; x < room.x + room.w; x++) {
      setKind(grid, x, y, kind);
    }
  }
}

type SplitNode = BspRect & { left?: SplitNode; right?: SplitNode; room?: Room };

function canSplit(node: BspRect, minPartition: number): boolean {
  return node.w >= minPartition * 2 || node.h >= minPartition * 2;
}

export type RngFns = {
  nextInt(min: number, max: number): number;
  nextBool(chance?: number): boolean;
};

function splitNode(node: SplitNode, params: BspParams, rng: RngFns, depth: number): void {
  if (depth > 12 || !canSplit(node, params.minPartition)) return;

  const canH = node.h >= params.minPartition * 2;
  const canW = node.w >= params.minPartition * 2;
  let horizontal: boolean;
  if (canH && canW) {
    if (node.w > node.h * 1.25) horizontal = false;
    else if (node.h > node.w * 1.25) horizontal = true;
    else horizontal = rng.nextBool();
  } else {
    horizontal = canH;
  }

  if (horizontal) {
    const min = params.minPartition;
    const max = node.h - params.minPartition;
    if (max < min) return;
    const at = rng.nextInt(min, max);
    node.left = { x: node.x, y: node.y, w: node.w, h: at };
    node.right = { x: node.x, y: node.y + at, w: node.w, h: node.h - at };
  } else {
    const min = params.minPartition;
    const max = node.w - params.minPartition;
    if (max < min) return;
    const at = rng.nextInt(min, max);
    node.left = { x: node.x, y: node.y, w: at, h: node.h };
    node.right = { x: node.x + at, y: node.y, w: node.w - at, h: node.h };
  }
  splitNode(node.left, params, rng, depth + 1);
  splitNode(node.right, params, rng, depth + 1);
}

function placeRoom(leaf: SplitNode, params: BspParams, rng: RngFns, rooms: Room[]): void {
  if (rng.nextBool(params.skipLeafChance)) return;
  const pad = params.roomPad;
  const availW = leaf.w - pad * 2;
  const availH = leaf.h - pad * 2;
  if (availW < params.minRoom || availH < params.minRoom) return;
  const maxW = Math.min(params.maxRoom, availW);
  const maxH = Math.min(params.maxRoom, availH);
  const w = rng.nextInt(params.minRoom, maxW);
  const h = rng.nextInt(params.minRoom, maxH);
  const x = leaf.x + pad + rng.nextInt(0, Math.max(0, availW - w));
  const y = leaf.y + pad + rng.nextInt(0, Math.max(0, availH - h));
  const room: Room = { id: rooms.length, x, y, w, h };
  leaf.room = room;
  rooms.push(room);
}

function collectLeaves(node: SplitNode, out: SplitNode[]): void {
  if (!node.left || !node.right) {
    out.push(node);
    return;
  }
  collectLeaves(node.left, out);
  collectLeaves(node.right, out);
}

function roomCenter(room: BspRect): { x: number; y: number } {
  return { x: room.x + Math.floor(room.w / 2), y: room.y + Math.floor(room.h / 2) };
}

function carveLine(grid: GenGrid, x0: number, y0: number, x1: number, y1: number): void {
  let x = x0;
  let y = y0;
  const dx = Math.sign(x1 - x0);
  const dy = Math.sign(y1 - y0);
  while (x !== x1) {
    punchCorridor(grid, x, y);
    x += dx;
  }
  while (y !== y1) {
    punchCorridor(grid, x, y);
    y += dy;
  }
  punchCorridor(grid, x1, y1);
}

function punchCorridor(grid: GenGrid, x: number, y: number): void {
  if (!inGrid(grid, x, y)) return;
  const k = getKind(grid, x, y);
  if (k === 'room' || k === 'vault' || k === 'door') return;
  if (k === 'wall') {
    const adjacentRoom = neighbors4(x, y).some(([nx, ny]) => {
      const nk = getKind(grid, nx, ny);
      return nk === 'room' || nk === 'vault';
    });
    setKind(grid, x, y, adjacentRoom ? 'door' : 'corridor');
    return;
  }
  setKind(grid, x, y, 'corridor');
}

export function neighbors4(x: number, y: number): [number, number][] {
  return [
    [x + 1, y],
    [x - 1, y],
    [x, y + 1],
    [x, y - 1],
  ];
}

function connectCenters(grid: GenGrid, a: { x: number; y: number }, b: { x: number; y: number }, rng: RngFns): void {
  if (rng.nextBool()) {
    carveLine(grid, a.x, a.y, b.x, a.y);
    carveLine(grid, b.x, a.y, b.x, b.y);
  } else {
    carveLine(grid, a.x, a.y, a.x, b.y);
    carveLine(grid, a.x, b.y, b.x, b.y);
  }
}

function findRoom(node: SplitNode): Room | undefined {
  if (node.room) return node.room;
  const l = node.left ? findRoom(node.left) : undefined;
  if (l) return l;
  return node.right ? findRoom(node.right) : undefined;
}

function connectTree(grid: GenGrid, node: SplitNode, rng: RngFns): void {
  if (!node.left || !node.right) return;
  connectTree(grid, node.left, rng);
  connectTree(grid, node.right, rng);
  const a = findRoom(node.left);
  const b = findRoom(node.right);
  if (a && b) connectCenters(grid, roomCenter(a), roomCenter(b), rng);
}

function dist2(a: Room, b: Room): number {
  const ac = roomCenter(a);
  const bc = roomCenter(b);
  const dx = ac.x - bc.x;
  const dy = ac.y - bc.y;
  return dx * dx + dy * dy;
}

export type BspResult = {
  grid: GenGrid;
  rooms: Room[];
};

/**
 * BSP room-and-corridor carve. Outer 1-tile ring stays wall.
 */
export function generateBsp(width: number, height: number, params: BspParams, rng: RngFns): BspResult {
  const grid = createGrid(width, height);
  const root: SplitNode = { x: 1, y: 1, w: width - 2, h: height - 2 };
  splitNode(root, params, rng, 0);
  const leaves: SplitNode[] = [];
  collectLeaves(root, leaves);
  const rooms: Room[] = [];
  for (const leaf of leaves) {
    placeRoom(leaf, params, rng, rooms);
  }
  if (rooms.length === 0) {
    const fallback: Room = {
      id: 0,
      x: Math.max(1, Math.floor(width / 2) - 3),
      y: Math.max(1, Math.floor(height / 2) - 2),
      w: Math.min(7, width - 2),
      h: Math.min(5, height - 2),
    };
    rooms.push(fallback);
  }
  for (const room of rooms) carveRoom(grid, room, 'room');
  connectTree(grid, root, rng);

  for (let i = 0; i < rooms.length; i++) {
    if (!rng.nextBool(params.extraLoopChance)) continue;
    let best: Room | undefined;
    let bestD = Infinity;
    const a = rooms[i]!;
    for (const b of rooms) {
      if (b.id === a.id) continue;
      const d = dist2(a, b);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (best) connectCenters(grid, roomCenter(a), roomCenter(best), rng);
  }

  return { grid, rooms };
}

export function roomCenterOf(room: BspRect): { x: number; y: number } {
  return roomCenter(room);
}

export function floodPassable(grid: GenGrid, sx: number, sy: number): Set<number> {
  const seen = new Set<number>();
  const stack: [number, number][] = [[sx, sy]];
  const walk = (k: GridKind | undefined) => k === 'room' || k === 'corridor' || k === 'door' || k === 'vault';
  if (!walk(getKind(grid, sx, sy))) return seen;
  while (stack.length) {
    const [x, y] = stack.pop()!;
    const i = idx(grid, x, y);
    if (seen.has(i)) continue;
    seen.add(i);
    for (const [nx, ny] of neighbors4(x, y)) {
      if (inGrid(grid, nx, ny) && walk(getKind(grid, nx, ny)) && !seen.has(idx(grid, nx, ny))) {
        stack.push([nx, ny]);
      }
    }
  }
  return seen;
}

export function allPassable(grid: GenGrid): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const k = getKind(grid, x, y);
      if (k === 'room' || k === 'corridor' || k === 'door' || k === 'vault') out.push({ x, y });
    }
  }
  return out;
}

/** Carve an L-corridor from a passable cell to the nearest flooded region. */
export function carveToRegion(grid: GenGrid, from: { x: number; y: number }, region: Set<number>, rng: RngFns): void {
  let best: { x: number; y: number } | undefined;
  let bestD = Infinity;
  for (const i of region) {
    const x = i % grid.width;
    const y = Math.floor(i / grid.width);
    const d = (x - from.x) ** 2 + (y - from.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = { x, y };
    }
  }
  if (!best) return;
  connectCenters(grid, from, best, rng);
}
