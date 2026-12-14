/**
 * Timing. Computer players in the older games acted too fast to follow, so
 * every scoop a cat makes is its own visibly timed step, the kibble is
 * dropped bowl by bowl on screen, and every number that controls that lives
 * in this one block.
 */

/** A [shortest, longest] wait in milliseconds; the actual wait is uniform between them. */
type Range = readonly [min: number, max: number];

export const CPU_PACE = {
  /** A cat choosing a bowl, after the last scoop has finished dropping. */
  think: [1000, 1800] as Range,
  /** Going again after a free turn: a little quicker, it already knows. */
  again: [700, 1100] as Range,
} as const;

/** The screen's replay of a scoop: one step per kibble dropped (and one for a capture or the sweep). */
export const SOW_STEP = {
  /** Per step, for an ordinary scoop. */
  ms: 260,
  /** A big scoop is sped up so the whole replay takes no longer than this. */
  maxTotalMs: 4200,
  /** But never faster than this per step. */
  minMs: 90,
} as const;

/** Milliseconds between replay steps for a scoop of `steps` steps. */
export function stepMs(steps: number): number {
  return Math.max(SOW_STEP.minMs, Math.min(SOW_STEP.ms, SOW_STEP.maxTotalMs / Math.max(1, steps)));
}

/** How long the replay of a scoop of `steps` steps takes. */
export function replayMs(steps: number): number {
  return steps * stepMs(steps);
}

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

/** How long a cat "thinks" before scooping: the replay of the last scoop, then its own pause. */
export function thinkDelay(opts: { again: boolean; lastSteps: number }): number {
  return replayMs(opts.lastSteps) + between(opts.again ? CPU_PACE.again : CPU_PACE.think);
}
