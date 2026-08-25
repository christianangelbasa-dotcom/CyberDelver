import type { AugmentDefId, DefId } from '../core/types.js';
import type { AugmentSlotKind } from '../entities/components.js';

/** Runtime installed augment on an entity slot. */
export type InstalledAugment = {
  instanceId: string;
  defId: AugmentDefId;
  /** Cooldowns for active abilities, in aut remaining */
  cooldowns: Record<string, number>;
  /** Per-install rolled variance if any */
  properties: Record<string, unknown>;
};

/** Reference shape for data/augments/*.json */
export type AugmentDefinition = {
  id: AugmentDefId;
  name: string;
  slot: AugmentSlotKind;
  tags: AugmentTag[];
  /** Standing deltas on install/use — applied via IAugmentRules + IFactionRules */
  factionHooks?: AugmentFactionHook[];
  corruptionCost: number;
  baseProperties: Record<string, unknown>;
};

export type AugmentTag =
  | 'combat'
  | 'neural'
  | 'stealth'
  | 'hacking'
  | 'illegal'
  | 'purist_banned';

export type AugmentFactionHook = {
  factionId: DefId;
  onInstall?: number;
  onUse?: number;
};

export function createInstalledAugment(
  instanceId: string,
  defId: AugmentDefId,
): InstalledAugment {
  return {
    instanceId,
    defId,
    cooldowns: {},
    properties: {},
  };
}
