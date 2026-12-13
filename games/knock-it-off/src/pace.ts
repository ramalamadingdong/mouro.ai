/**
 * Timing. Computer players in the older games acted too fast to follow, so
 * every paw a cat makes is its own visibly timed step, and every number that
 * controls that lives in this one block.
 */

/** A [shortest, longest] wait in milliseconds; the actual wait is uniform between them. */
type Range = readonly [min: number, max: number];

export const CPU_PACE = {
  /** A cat looking the table over before it paws. Starts once the last slide has stopped. */
  think: [1200, 1900] as Range,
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

/** How long a cat looks at the table before it paws. */
export function thinkDelay(): number {
  return between(CPU_PACE.think);
}
