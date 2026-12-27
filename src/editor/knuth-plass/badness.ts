import type { KpFitness } from "./types.ts";

export const KP_INF_BAD = 10_000;
export const KP_INF_PENALTY = 10_000;

export const KP_VERY_LOOSE_FIT: KpFitness = 0;
export const KP_LOOSE_FIT: KpFitness = 1;
export const KP_DECENT_FIT: KpFitness = 2;
export const KP_TIGHT_FIT: KpFitness = 3;

export function badnessOf(amount: number, capacity: number): number {
  if (amount <= 0) return 0;
  if (capacity <= 0) return KP_INF_BAD;
  const ratio = Math.floor((amount * 297) / capacity);
  if (ratio > 1290) return KP_INF_BAD;
  const cube = ratio * ratio * ratio;
  return Math.floor((cube + 131_072) / 262_144);
}

export function stretchFitness(badness: number): KpFitness {
  if (badness > 99) return KP_VERY_LOOSE_FIT;
  if (badness > 12) return KP_LOOSE_FIT;
  return KP_DECENT_FIT;
}

export function shrinkFitness(badness: number): KpFitness {
  if (badness > 12) return KP_TIGHT_FIT;
  return KP_DECENT_FIT;
}
