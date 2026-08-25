/**
 * Augment slot catalog — content-defined kinds (ARCHITECTURE.md §3.5, A8).
 */

import type { AugmentSlotKind } from '../entities/components.js';

export type AugmentSlotDefinition = {
  id: AugmentSlotKind;
  name: string;
  description: string;
};

/**
 * Proposed per-chassis slot counts. Chassis agent owns final spreads (A8);
 * these are the items-agent recommendation so validation has a default.
 */
export type ProposedChassisSlotCapacity = Record<string, Partial<Record<AugmentSlotKind, number>>>;

export type AugmentSlotCatalog = {
  schemaVersion: 1;
  slots: AugmentSlotDefinition[];
  proposedChassisCapacity: ProposedChassisSlotCapacity;
};
