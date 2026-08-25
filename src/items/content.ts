/**
 * Shared content primitives for items & augments.
 * Tunable values live in data/; these types are the contract.
 */

export type Rarity = 'common' | 'uncommon' | 'rare' | 'very_rare' | 'artifact';

/** 1-indexed dungeon depth on the main Undercity line (DCSS D: analog). */
export type SpawnTable = {
  rarity: Rarity;
  depthMin: number;
  depthMax: number;
  /** Relative spawn weight within the depth band. */
  weight: number;
  /** Empty / omitted = all branches. */
  branches?: string[];
};

/** Classic NdS+B dice — combat agent rolls these. */
export type DiceRoll = {
  dice: number;
  sides: number;
  bonus: number;
};

export type NoiseLevel = 'silent' | 'quiet' | 'loud' | 'deafening';

export type DamageType =
  | 'pierce'
  | 'slash'
  | 'blunt'
  | 'electric'
  | 'plasma'
  | 'ice';

/** Actor stats from StatsComponent plus derived combat stats we may modify. */
export type StatId = 'might' | 'finesse' | 'tech' | 'maxHp' | 'speed';

export type Handedness = 'one' | 'two';
