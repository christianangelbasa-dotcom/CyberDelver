import type { SerializableRng } from '../core/types.js';
import type { DiceRoll } from '../items/content.js';
import { nextInt } from '../gen/rng.js';

export function rollDice(rng: SerializableRng, stream: string, roll: DiceRoll): number {
  let total = roll.bonus;
  for (let i = 0; i < roll.dice; i++) {
    total += nextInt(rng, stream, 1, roll.sides);
  }
  return total;
}

export function rollD20(rng: SerializableRng, stream: string): number {
  return nextInt(rng, stream, 1, 20);
}

export function rollPercent(rng: SerializableRng, stream: string): number {
  return nextInt(rng, stream, 1, 100);
}
