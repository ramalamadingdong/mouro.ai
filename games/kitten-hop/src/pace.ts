/**
 * Timing. Computer players in the older games acted too fast to follow, so
 * every cat move here is its own visibly timed step, and every number that
 * controls that lives in this one block.
 */

/** A [shortest, longest] wait in milliseconds; the actual wait is uniform between them. */
type Range = readonly [min: number, max: number];

/** How long one hop of the moving kitten takes on screen (a chain of five takes five times this). */
export const HOP_MS = 260;

export const CPU_PACE = {
  /** A cat choosing an ordinary move, counted from when the last kitten landed. */
  think: [1000, 1700] as Range,
  /** The first move of a game, after the kittens have just been put in their baskets. */
  opening: [900, 1300] as Range,
} as const;

/**
 * Online only (humans set their own pace there). How long a player's
 * connection must have been gone before another client moves for them, and
 * how long once they are already marked as sitting out.
 */
export const AWAY = {
  graceMs: 30_000,
  sittingOutMs: 2_500,
  /** Extra delay per rank among the remaining players, so they do not all fire at once. */
  staggerMs: 1_500,
} as const;

const between = ([min, max]: Range): number => min + Math.random() * (max - min);

/**
 * How long a cat waits before its next move: long enough for the last
 * kitten to finish hopping (`hops` squares), then a visible think.
 */
export function thinkDelay(opts: { opening: boolean; hops: number }): number {
  return opts.hops * HOP_MS + between(opts.opening ? CPU_PACE.opening : CPU_PACE.think);
}
