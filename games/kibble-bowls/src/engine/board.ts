/**
 * The board and sowing, on plain arrays of fourteen counts. No state, no
 * players: `reducer.ts` wraps this in the rules of a turn, the cats search
 * with it, and the screen replays it kibble by kibble.
 *
 * Places, in sowing order (anticlockwise as either player sees it):
 *
 *        12 11 10  9  8  7          ← seat 1's bowls
 *   13                       6      ← the dishes: 13 is seat 1's, 6 is seat 0's
 *         0  1  2  3  4  5          ← seat 0's bowls
 */

export const PITS = 6;
export const SIZE = 14;

/** The dish (store) of a seat. */
export const dishOf = (seat: number): number => (seat === 0 ? 6 : 13);

/** The board indices of a seat's six bowls, in sowing order. */
export const bowlsOf = (seat: number): number[] => Array.from({ length: PITS }, (_, k) => (seat === 0 ? k : 7 + k));

/** Whose side a bowl is on (0 or 1), or null for a dish. */
export const sideOf = (i: number): number | null => (i >= 0 && i <= 5 ? 0 : i >= 7 && i <= 12 ? 1 : null);

/** The bowl straight across the board. */
export const across = (i: number): number => 12 - i;

/** The string on the wire → fourteen counts. Assumes a well-formed string (see `normalize`). */
export function readBoard(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < SIZE; i++) out.push(Number(s.slice(i * 2, i * 2 + 2)));
  return out;
}

export function writeBoard(b: readonly number[]): string {
  return b.map((n) => String(n).padStart(2, '0')).join('');
}

/** A fresh board: `seeds` in every bowl, both dishes empty. */
export function freshBoard(seeds: number): number[] {
  return Array.from({ length: SIZE }, (_, i) => (i === 6 || i === 13 ? 0 : seeds));
}

export const sideEmpty = (b: readonly number[], seat: number): boolean => bowlsOf(seat).every((i) => b[i] === 0);

export interface Sown {
  board: number[];
  /** Where the last kibble landed. */
  last: number;
  /** It landed in the mover's own dish (and the game is not over): they go again. */
  again: boolean;
  /** Kibble captured (the landing one plus the bowl across), or 0. */
  took: number;
  /** One side ran out: the rest were swept to their owners and the game is over. */
  end: boolean;
  /** Every board along the way, for the screen to replay (only when asked for). */
  frames: number[][];
}

/**
 * `seat` scoops bowl `pit` and drops one kibble in each place after it,
 * anticlockwise, skipping the other player's dish. Then:
 *
 *  - last kibble in your own dish: you go again;
 *  - last kibble in an empty bowl of your own, with kibble across from it:
 *    you take both into your dish;
 *  - if either side now has no kibble left in its bowls, each player sweeps
 *    what is left on their own side into their own dish, and the game is over.
 *
 * The caller checks that the move is legal (`pit` on the mover's side and not
 * empty). Never mutates its input.
 */
export function sow(input: readonly number[], seat: number, pit: number, withFrames = false): Sown {
  const b = input.slice();
  const frames: number[][] = [];
  const snap = () => {
    if (withFrames) frames.push(b.slice());
  };
  const mine = dishOf(seat);
  const theirs = dishOf(1 - seat);
  let hand = b[pit];
  b[pit] = 0;
  snap();
  let i = pit;
  while (hand > 0) {
    i = (i + 1) % SIZE;
    if (i === theirs) continue;
    b[i]++;
    hand--;
    snap();
  }
  let took = 0;
  if (sideOf(i) === seat && b[i] === 1 && b[across(i)] > 0) {
    took = b[across(i)] + 1;
    b[mine] += took;
    b[i] = 0;
    b[across(i)] = 0;
    snap();
  }
  let end = false;
  if (sideEmpty(b, 0) || sideEmpty(b, 1)) {
    end = true;
    for (const s of [0, 1]) {
      for (const k of bowlsOf(s)) {
        b[dishOf(s)] += b[k];
        b[k] = 0;
      }
    }
    snap();
  }
  return { board: b, last: i, again: !end && i === mine, took, end, frames };
}

/** The bowls `seat` may scoop: their own, with kibble in. */
export function legalPits(b: readonly number[], seat: number): number[] {
  return bowlsOf(seat).filter((i) => b[i] > 0);
}
