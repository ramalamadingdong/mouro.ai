/**
 * How a computer cat takes its turn. Depends only on the engine, and only on
 * what a player at the table can see: its own cup (once it has peeked), the
 * claims said this round and everyone's lives. It never looks under anyone
 * else's cup.
 *
 *  - easy    tells the truth when it can and says the smallest fib when it
 *            cannot; lifts the cup on a hunch (a noisy look at how likely
 *            the claim is on a fresh throw).
 *  - medium  reads a claim against the one before it: if the teller could
 *            have told the truth, a claim is likely true; a claim in the few
 *            steps just above the last is where fibs land. Its own fibs
 *            sometimes jump a step higher than the smallest.
 *  - hard    the same reading, sharper (fibs land one or two steps up) and
 *            weighed against its own chance of beating the claim if it
 *            believes: a claim it could hardly beat is lifted sooner.
 *
 * All three keep their fibs below the Cat's Whiskers unless nothing else is
 * left, and judge a claimed Whiskers by how cornered its teller was.
 *
 * `rng` is passed in so tests can be deterministic; the app passes Math.random.
 */
import {
  WHISKERS,
  beats,
  chanceAtLeast,
  chanceToBeat,
  claimsAbove,
  nextAbove,
  rankOf,
  ways,
  type GameState,
  type Move,
  type Roll,
} from '@/engine';

export type Difficulty = 'easy' | 'medium' | 'hard';

/** A turn without the seed: the app shell adds one to `roll` / `believe` (randomness lives outside the AI). */
export type Decision =
  | { kind: 'roll' }
  | { kind: 'claim'; value: Roll }
  | { kind: 'believe' }
  | { kind: 'doubt' }
  | { kind: 'yield' };

/** How each level reads and tells. Tuned by playing thousands of games (see the test). */
const STYLE = {
  medium: { fibSpread: 1, fibWidth: 4, doubtBelow: 0.5, ownChance: 0, whiskersFib: 0.3 },
  hard: { fibSpread: 1, fibWidth: 2, doubtBelow: 0.65, ownChance: 0.4, whiskersFib: 0.2 },
} as const;

/** The claim said before the one on the table this round (the bar its teller had to beat). */
function barBefore(state: GameState): Roll | null {
  return state.said.length >= 6 ? state.said.slice(-5, -3) : null;
}

/** Chance a fresh throw does NOT beat `bar` (the teller had to fib). */
const forcedToFib = (bar: Roll | null) => 1 - chanceToBeat(bar);

/** A fib: the smallest claim above the bar, or one up to `spread` steps higher. Never the Whiskers unless it is all that is left. */
function fib(bar: Roll | null, spread: number, rng: () => number): Roll {
  const options = claimsAbove(bar);
  if (options.length === 0) return WHISKERS;
  const plain = options.length > 1 ? options.slice(0, -1) : options;
  return plain[Math.floor(rng() * Math.min(spread + 1, plain.length))];
}

/**
 * How likely the claim on the table is to be on the dice, assuming its teller
 * says the truth whenever that beats the bar, and otherwise fibs somewhere in
 * the `width` steps just above it.
 */
function belief(state: GameState, width: number, whiskersFib: number): number {
  const claim = state.claim as Roll;
  const bar = barBefore(state);
  const truth = ways(claim) / 36;
  let fibMass = 0;
  if (claim === WHISKERS) {
    fibMass = forcedToFib(bar) * (bar === '66' ? 1 : whiskersFib);
  } else {
    const steps = rankOf(claim) - rankOf(nextAbove(bar) as Roll);
    const room = Math.max(1, Math.min(width, claimsAbove(bar).length - 1));
    if (steps >= 0 && steps < width) fibMass = forcedToFib(bar) / room;
  }
  return truth / (truth + fibMass);
}

function decideClaim(state: GameState, level: Difficulty, rng: () => number): Roll {
  const cup = state.cup as Roll;
  if (beats(cup, state.claim)) return cup;
  return level === 'easy' ? fib(state.claim, 0, rng) : fib(state.claim, STYLE[level].fibSpread, rng);
}

function decideRespond(state: GameState, level: Difficulty, rng: () => number): Decision {
  const claim = state.claim as Roll;
  if (level === 'easy') {
    if (claim === WHISKERS) return rng() < 0.5 ? { kind: 'doubt' } : { kind: 'yield' };
    return chanceAtLeast(claim) < 0.15 + rng() * 0.5 ? { kind: 'doubt' } : { kind: 'believe' };
  }
  const style = STYLE[level];
  const truth = belief(state, style.fibWidth, style.whiskersFib);
  if (claim === WHISKERS) {
    // Lifting a true Whiskers costs two lives, letting it stand costs one.
    return truth < 2 / 3 ? { kind: 'doubt' } : { kind: 'yield' };
  }
  // Believing means throwing again and having to beat the claim yourself.
  const mine = chanceToBeat(claim);
  return truth < style.doubtBelow + style.ownChance * (0.5 - mine) ? { kind: 'doubt' } : { kind: 'believe' };
}

/** The decision for the cat on turn. The state must have someone on turn. */
export function decide(state: GameState, difficulty: Difficulty, rng: () => number): Decision {
  switch (state.phase) {
    case 'roll':
      return { kind: 'roll' };
    case 'claim':
      return { kind: 'claim', value: decideClaim(state, difficulty, rng) };
    default:
      return decideRespond(state, difficulty, rng);
  }
}

/** Turns a decision into a move, with the seed a throw needs. */
export function toMove(decision: Decision, seed: number[]): Move {
  if (decision.kind === 'roll' || decision.kind === 'believe') return { kind: decision.kind, seed };
  return decision;
}
