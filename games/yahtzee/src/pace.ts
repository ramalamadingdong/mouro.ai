/**
 * How long a cat takes over each step of its turn, in milliseconds. Every step
 * is separately visible: the roll lands, the cat picks dice to hold, and only
 * then does it roll again or score. The wait is uniform between the two numbers.
 */
type Range = readonly [min: number, max: number];

export const CAT_PACE = {
  /** Before the first roll: time to read what the last player scored. */
  opening: [900, 1200] as Range,
  /** Looking at a roll before holding dice. Includes the 420ms tumble. */
  think: [900, 1200] as Range,
  /** Between showing the held dice and rolling the rest. */
  hold: [700, 900] as Range,
  /** Looking at the final dice before scoring them. */
  score: [1100, 1400] as Range,
} as const;

export function wait([min, max]: Range): number {
  return min + Math.random() * (max - min);
}
