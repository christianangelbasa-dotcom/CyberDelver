/** Deterministic stream RNG over SerializableRng (ARCHITECTURE.md §4 rngStreams). */

import type { SerializableRng } from '../core/types.js';

/** cyrb53 — stable across Node versions; not Math.sin. */
export function cyrb53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

function mulberry32(a: number): number {
  let t = (a += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Advance a named stream and return float in [0, 1). */
export function nextFloat(rng: SerializableRng, stream: string): number {
  const n = (rng.streams[stream] ?? 0) + 1;
  rng.streams[stream] = n;
  const seed = cyrb53(`${rng.masterSeed}:${stream}`, n);
  return mulberry32(seed);
}

/** Inclusive integer range. */
export function nextInt(rng: SerializableRng, stream: string, min: number, max: number): number {
  if (max < min) {
    throw new Error(`nextInt: max ${max} < min ${min}`);
  }
  if (min === max) return min;
  return min + Math.floor(nextFloat(rng, stream) * (max - min + 1));
}

export function nextBool(rng: SerializableRng, stream: string, chance = 0.5): boolean {
  return nextFloat(rng, stream) < chance;
}

export function pick<T>(rng: SerializableRng, stream: string, items: readonly T[]): T {
  if (items.length === 0) {
    throw new Error('pick: empty list');
  }
  return items[nextInt(rng, stream, 0, items.length - 1)]!;
}

export type Weighted<T> = { item: T; weight: number };

export function pickWeighted<T>(rng: SerializableRng, stream: string, items: readonly Weighted<T>[]): T {
  const eligible = items.filter((e) => e.weight > 0);
  if (eligible.length === 0) {
    throw new Error('pickWeighted: no positive weights');
  }
  let total = 0;
  for (const e of eligible) total += e.weight;
  let roll = nextFloat(rng, stream) * total;
  for (const e of eligible) {
    roll -= e.weight;
    if (roll < 0) return e.item;
  }
  return eligible[eligible.length - 1]!.item;
}

export function shuffle<T>(rng: SerializableRng, stream: string, arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = nextInt(rng, stream, 0, i);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}
