import type { AugmentSlotKind, AugmentSlotKey } from '../entities/components.js';

/** Valid keys for a slot kind given chassis capacity (A8 — ARCHITECTURE.md §3.5.1). */
export function slotKeysForKind(kind: AugmentSlotKind, capacity: number): AugmentSlotKey[] {
  if (capacity <= 0) return [];
  if (capacity === 1) return [kind];
  return Array.from({ length: capacity }, (_, i) => `${kind}_${i}` as AugmentSlotKey);
}

export function parseSlotKey(key: AugmentSlotKey): { kind: AugmentSlotKind; index: number } {
  const match = /^(.+)_(\d+)$/.exec(key);
  if (match) {
    return { kind: match[1], index: Number.parseInt(match[2], 10) };
  }
  return { kind: key, index: 0 };
}

export function isValidSlotKey(
  key: AugmentSlotKey,
  slotCapacity: Partial<Record<AugmentSlotKind, number>>,
): boolean {
  const { kind, index } = parseSlotKey(key);
  const cap = slotCapacity[kind] ?? 0;
  if (cap <= 0) return false;
  if (cap === 1) return key === kind;
  return key === `${kind}_${index}` && index >= 0 && index < cap;
}

/** First empty indexed key for a slot kind, or undefined if full / unavailable. */
export function firstEmptySlotKey(
  kind: AugmentSlotKind,
  slotCapacity: Partial<Record<AugmentSlotKind, number>>,
  occupied: Partial<Record<AugmentSlotKey, unknown>>,
): AugmentSlotKey | undefined {
  for (const key of slotKeysForKind(kind, slotCapacity[kind] ?? 0)) {
    if (!occupied[key]) return key;
  }
  return undefined;
}

export function allOccupiedAugmentDefIds(
  slots: Partial<Record<AugmentSlotKey, { defId: string }>>,
): string[] {
  return Object.values(slots)
    .filter((s): s is { defId: string } => s !== undefined)
    .map((s) => s.defId);
}
