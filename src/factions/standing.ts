import type { DefId, FactionId, WrathState } from '../core/types.js';

/** Player's faction patronage state — singleton on WorldState. */
export type FactionStandingState = {
  entries: Map<FactionId, FactionStandingEntry>;
};

export type FactionStandingEntry = {
  factionId: FactionId;
  /** Piety analog; 0..maxStanding from content */
  standing: number;
  wrath: WrathState;
  unlockedBoonIds: string[];
  /** Last action that modified standing — for UI feedback */
  lastDelta?: number;
};

/** Reference shape for data/factions/*.json */
export type FactionDefinition = {
  id: FactionId;
  name: string;
  maxStanding: number;
  /** Standing thresholds → boon ids */
  boons: FactionBoonThreshold[];
  /** Actions that modify standing — resolved by IFactionRules */
  behaviorHooks: string[];
  wrathConfig: FactionWrathConfig;
  /** Player-selectable patron (A3). NPC-only defs set false or omit. */
  patron?: boolean;
  /** HUD abbrev — see docs/id-registry.md §2.2 */
  abbrev?: string;
};

export type FactionBoonThreshold = {
  minStanding: number;
  boonId: DefId;
};

export type FactionWrathConfig = {
  simmeringThreshold: number;
  activeThreshold: number;
  /** DefId references to wrath effects */
  effects: DefId[];
};

export function createFactionStandingEntry(factionId: FactionId): FactionStandingEntry {
  return {
    factionId,
    standing: 0,
    wrath: 'none',
    unlockedBoonIds: [],
  };
}

export function getStanding(
  state: FactionStandingState,
  factionId: FactionId,
): FactionStandingEntry | undefined {
  return state.entries.get(factionId);
}

export function applyStandingDelta(
  entry: FactionStandingEntry,
  delta: number,
  maxStanding: number,
): void {
  entry.standing = Math.max(0, Math.min(maxStanding, entry.standing + delta));
  entry.lastDelta = delta;
}
