/**
 * Timing. Computer players in the older games acted too fast to follow, so
 * every card a cat plays is its own visibly timed step, a finished trick
 * stays on the table long enough to read, and every number that controls
 * that lives in this one block.
 */

/** A [shortest, longest] wait in milliseconds; the actual wait is uniform between them. */
type Range = readonly [min: number, max: number];

export const CPU_PACE = {
  /** A cat answering a card you led. */
  think: [1100, 1800] as Range,
  /** A cat leading right after a trick finished: time to see who took it, and what they took. */
  afterTrick: [1700, 2400] as Range,
  /** The first card of a hand, after the cards have just been dealt. */
  opening: [1200, 1600] as Range,
} as const;

/**
 * Online only (humans set their own pace there). How long a player's
 * connection must have been gone before another client takes their turn, and
 * how long once they are already marked as sitting out.
 */
export const AWAY = {
  graceMs: 30_000,
  sittingOutMs: 2_500,
  /** Extra delay per rank among the remaining players, so they do not all fire at once. */
  staggerMs: 1_500,
} as const;

const between = ([min, max]: Range): number => min + Math.random() * (max - min);

/** How long a cat "thinks" before playing, given what just happened. */
export function thinkDelay(opts: { opening: boolean; afterTrick: boolean }): number {
  if (opts.opening) return between(CPU_PACE.opening);
  return between(opts.afterTrick ? CPU_PACE.afterTrick : CPU_PACE.think);
}
