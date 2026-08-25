/**
 * Uncalibrated-item identification (DCSS unidentified-item parallel).
 * Appearance is derived from masterSeed + defId so saves never store true stats.
 */

import type { IdentificationState, ItemDefId } from '../core/types.js';

export type IdentifyMethod = 'use' | 'scan' | 'shop' | 'install';

export type AppearancePool = {
  id: string;
  names: string[];
};

export type IdentificationRules = {
  /** Installing an uncalibrated chip reveals slot + felt corruption (not full stats). */
  installYields: IdentificationState;
  /** Wielding/firing/hacking with an uncalibrated weapon this many times fully IDs it. */
  usesToFullyIdentify: number;
  /** Diagnostic Kit consumable fully identifies target + itself. */
  diagnosticKitFullyIdentifies: boolean;
  /** Shop purchase IDs the item (ripper-doc / corpo vendor). */
  shopIdentifies: boolean;
};

export type IdentificationConfig = {
  schemaVersion: 1;
  rules: IdentificationRules;
  /** Appearance pools keyed by item category / augment slot. */
  pools: Record<string, AppearancePool>;
  /** Consumable defId that performs a full scan. */
  diagnosticKitId: string;
};

/** Deterministic 32-bit hash — appearance must be stable across save/load. */
export function hashSeed(seed: string): number {
  let h = 5381;
  for (let i = 0; i < seed.length; i++) {
    h = (Math.imul(h, 33) + seed.charCodeAt(i)) | 0;
  }
  return h >>> 0;
}

/** Pick a pool name index for this run. Same defId always looks the same in a run. */
export function appearanceIndex(masterSeed: string, defId: ItemDefId | string, poolLength: number): number {
  if (poolLength <= 0) return 0;
  return hashSeed(`${masterSeed}::id::${defId}`) % poolLength;
}

export function appearanceName(
  config: IdentificationConfig,
  poolId: string,
  masterSeed: string,
  defId: ItemDefId | string,
): string | undefined {
  const pool = config.pools[poolId];
  if (!pool || pool.names.length === 0) return undefined;
  return pool.names[appearanceIndex(masterSeed, defId, pool.names.length)];
}

export function nextIdentificationState(
  current: IdentificationState,
  method: IdentifyMethod,
  rules: IdentificationRules,
): IdentificationState {
  if (current === true) return true;
  if (method === 'scan' && rules.diagnosticKitFullyIdentifies) return true;
  if (method === 'shop' && rules.shopIdentifies) return true;
  if (method === 'use') return true;
  if (method === 'install') return rules.installYields;
  return current;
}
