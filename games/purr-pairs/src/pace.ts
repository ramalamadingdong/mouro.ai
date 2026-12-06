/**
 * Timing. Computer players in the older games acted too fast to follow, so
 * every card a cat turns is its own visibly timed step, and every number that
 * controls that lives in this one block.
 */

/** A [shortest, longest] wait in milliseconds; the actual wait is uniform between them. */
type Range = readonly [min: number, max: number];

export const CPU_PACE = {
  /** A cat choosing the first card of its turn. */
  first: [1000, 1600] as Range,
  /** The first card right after a miss: time to look at the two cards before they go face down. */
  afterMiss: [2000, 2700] as Range,
  /** A cat looking at its first card and choosing the second. */
  second: [900, 1500] as Range,
  /** Going again after a pair: time to see the pair go. */
  afterPair: [1300, 1900] as Range,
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

/** How long a cat "thinks" before turning its next card. */
export function thinkDelay(opts: { second: boolean; afterMiss: boolean; afterPair: boolean }): number {
  if (opts.second) return between(CPU_PACE.second);
  if (opts.afterMiss) return between(CPU_PACE.afterMiss);
  return between(opts.afterPair ? CPU_PACE.afterPair : CPU_PACE.first);
}
