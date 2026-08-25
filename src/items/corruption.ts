/**
 * Cyber-corruption stacking (DCSS mutation / stat-drain analog).
 * Formula is data-driven via data/augments/corruption.json.
 */

import type { ContentEffect } from './effects.js';

export type CorruptionThreshold = {
  id: string;
  /** Inclusive minimum effective corruption to enter this band. */
  min: number;
  flavor: string;
  effects: ContentEffect[];
};

export type CorruptionConfig = {
  schemaVersion: 1;
  max: number;
  /**
   * Extra chips multiply total cost: 1 + penalty * max(0, count - 1).
   * Two chips at 0.15 → 1.15×; three → 1.30×.
   */
  stackPenaltyPerExtraChip: number;
  /** Subtracted from effective corruption (skill `augment_handling`). */
  augmentHandlingReductionPerLevel: number;
  augmentHandlingReductionCap: number;
  /** Default if chassis content has not supplied a multiplier. */
  defaultChassisMultiplier: number;
  thresholds: CorruptionThreshold[];
};

export function computeEffectiveCorruption(
  installedCosts: readonly number[],
  augmentHandlingLevel: number,
  config: CorruptionConfig,
  chassisMultiplier = config.defaultChassisMultiplier,
): number {
  const count = installedCosts.length;
  const base = installedCosts.reduce((sum, cost) => sum + cost, 0);
  const extra = Math.max(0, count - 1);
  const stackMult = 1 + config.stackPenaltyPerExtraChip * extra;
  const reduction = Math.min(
    config.augmentHandlingReductionCap,
    Math.max(0, augmentHandlingLevel) * config.augmentHandlingReductionPerLevel,
  );
  const raw = base * stackMult * (1 - reduction) * chassisMultiplier;
  return Math.max(0, Math.min(config.max, Math.floor(raw)));
}

export function thresholdFor(level: number, config: CorruptionConfig): CorruptionThreshold | undefined {
  let best: CorruptionThreshold | undefined;
  for (const t of config.thresholds) {
    if (level >= t.min && (!best || t.min > best.min)) {
      best = t;
    }
  }
  return best;
}

export function combatLogicThresholdEffects(config: CorruptionConfig): ContentEffect[] {
  return config.thresholds.flatMap((t) => t.effects.filter((e) => e.needsCombatLogic));
}
