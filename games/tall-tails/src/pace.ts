/**
 * Timing. Computer players in the older games acted too fast to follow, so
 * every cat step here — a shake, a claim, believing or lifting the cup — is
 * its own visibly timed step, and every number that controls that lives in
 * this one block.
 */

/** A [shortest, longest] wait in milliseconds; the actual wait is uniform between them. */
type Range = readonly [min: number, max: number];

export const CPU_PACE = {
  /** A cat reaching for the cup to shake it at the start of a round. */
  shake: [1000, 1500] as Range,
  /** The first shake of a round right after a cup was lifted: time to read what was under it. */
  afterReveal: [2600, 3400] as Range,
  /** A cat peeking under its cup and deciding what to say. */
  claim: [1400, 2300] as Range,
  /** A cat weighing someone's claim: believe it, or lift the cup. */
  respond: [1500, 2600] as Range,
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

/** How long a cat "thinks" before its next step. */
export function thinkDelay(opts: { phase: 'roll' | 'claim' | 'respond'; afterReveal: boolean }): number {
  if (opts.phase === 'roll') return between(opts.afterReveal ? CPU_PACE.afterReveal : CPU_PACE.shake);
  return between(opts.phase === 'claim' ? CPU_PACE.claim : CPU_PACE.respond);
}
