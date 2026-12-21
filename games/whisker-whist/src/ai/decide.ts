/**
 * How a computer cat takes its turn. Depends only on the engine, and only on
 * what a player at the table knows: its own hand, every card played, the
 * face-up stock card, and the cards everyone saw the other player take
 * (`shown`). It never looks at the other hand or under the stock.
 *
 * Once the stock is gone that is everything: every card not in your paws and
 * not played is in the other player's, so the last thirteen tricks are a game
 * of perfect information.
 *
 *  - easy    plays any card it may, half the time; otherwise wins a trick
 *            cheaply when it can and throws its lowest card when it cannot.
 *  - medium  plays for the face-up card only when it is worth having (a
 *            trump, or a high card), wins as cheaply as it can, throws its
 *            lowest card away otherwise, and leads its sure winners.
 *  - hard    medium for the first thirteen tricks, with sharper judgement of
 *            the face-up card (and keeping the trumps it will need); for the
 *            last thirteen it works out the best play exactly (`solve`).
 *
 * `rng` is passed in so tests can be deterministic; the app passes Math.random.
 */
import {
  SUITS,
  beats,
  legal,
  rankValue,
  split,
  suitOf,
  upCard,
  type GameState,
  type Move,
  type Suit,
} from '@/engine';

export type Difficulty = 'easy' | 'medium' | 'hard';

/** A turn: the card to play. */
export type Decision = { kind: 'play'; card: string };

const pick = <T,>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length) % list.length];

/** Every card no one can see yet from `seat`'s chair (the other hand's hidden cards, and the stock under the top). */
function unseen(state: GameState, seat: number): Set<string> {
  const known = new Set<string>([
    ...split(state.players[seat].hand),
    ...split(state.played),
    ...split(state.trick),
    ...split(state.players[1 - seat].shown),
  ]);
  const up = upCard(state);
  if (up) known.add(up);
  const out = new Set<string>();
  for (const s of SUITS) for (const r of '23456789TJQKA') if (!known.has(s + r)) out.add(s + r);
  return out;
}

/** Cards the other player might hold: the ones they were seen to take, and everything unseen. */
function mightHold(state: GameState, seat: number): string[] {
  return [...split(state.players[1 - seat].shown), ...unseen(state, seat)];
}

/** Is `card` the highest of its suit that anyone might still play against it? */
function isMaster(card: string, against: readonly string[]): boolean {
  return !against.some((c) => suitOf(c) === suitOf(card) && rankValue(c) > rankValue(card));
}

/** How much the player cares about a card: trumps above everything, then by rank. */
function worth(card: string, trump: Suit): number {
  return rankValue(card) + (suitOf(card) === trump ? 13 : 0);
}

const lowest = (cards: readonly string[], trump: Suit) =>
  cards.slice().sort((a, b) => worth(a, trump) - worth(b, trump))[0];
const highest = (cards: readonly string[], trump: Suit) =>
  cards.slice().sort((a, b) => worth(b, trump) - worth(a, trump))[0];

/** Is the face-up card worth winning a trick for? */
function wantUp(state: GameState, level: Difficulty, hand: readonly string[]): boolean {
  const up = upCard(state);
  if (!up) return true;
  const trump = state.trump;
  if (level === 'hard') {
    // A trump, an ace or king, or a queen of a suit it is short of trumps for.
    if (suitOf(up) === trump) return rankValue(up) >= 3;
    const trumps = hand.filter((c) => suitOf(c) === trump).length;
    return rankValue(up) >= 11 || (rankValue(up) >= 10 && trumps >= 3);
  }
  return suitOf(up) === trump ? rankValue(up) >= 5 : rankValue(up) >= 10;
}

/** The heuristic play (easy, medium, and hard while there is a stock). */
function heuristic(state: GameState, level: Difficulty, rng: () => number): string {
  const seat = state.toAct ?? 0;
  const trump = state.trump;
  const hand = split(state.players[seat].hand);
  const options = legal(state);
  const want = wantUp(state, level, hand);
  const theirs = mightHold(state, seat);

  if (state.trick.length > 0) {
    const led = state.trick;
    const winners = options.filter((c) => beats(c, led, trump));
    if (want && winners.length > 0) {
      // Win as cheaply as possible; while drawing, the hard cat will not spend
      // a high trump on a card that is only just worth it.
      const cheap = lowest(winners, trump);
      if (level === 'hard' && upCard(state) && suitOf(cheap) === trump && suitOf(led) !== trump) {
        const up = upCard(state) as string;
        if (worth(cheap, trump) > worth(up, trump) + 4) return lowest(options, trump);
      }
      return cheap;
    }
    const losers = options.filter((c) => !beats(c, led, trump));
    return lowest(losers.length > 0 ? losers : options, trump);
  }

  // Leading.
  const masters = options.filter((c) => isMaster(c, theirs));
  const theirTrumps = theirs.some((c) => suitOf(c) === trump);
  // A non-trump master is safe only if they cannot trump it, as far as we know.
  const safe = masters.filter(
    (c) => suitOf(c) === trump || !theirTrumps || theirs.some((t) => suitOf(t) === suitOf(c)),
  );
  if (want) {
    if (safe.length > 0) return level === 'medium' ? pick(safe, rng) : lowest(safe, trump);
    if (!upCard(state)) {
      // Last thirteen and no sure winner: lead low from the longest plain suit.
      const plain = options.filter((c) => suitOf(c) !== trump);
      if (plain.length > 0) {
        const count = (s: Suit) => plain.filter((c) => suitOf(c) === s).length;
        const longest = plain.slice().sort((a, b) => count(suitOf(b)) - count(suitOf(a)))[0];
        return lowest(plain.filter((c) => suitOf(c) === suitOf(longest)), trump);
      }
      return lowest(options, trump);
    }
    const plain = options.filter((c) => suitOf(c) !== trump);
    return highest(plain.length > 0 ? plain : options, trump);
  }
  // Not worth winning: lead the lowest card, off-trump.
  return lowest(options, trump);
}

/* ---------------------------------------------------------------------------
 * The exact solver for the last thirteen tricks (perfect information).
 *
 * A hand is four 13-bit masks, one per suit (bit r = rank r, two low to ace
 * high). Alpha-beta over whole tricks, bounds remembered per position, and
 * cards that are equivalent (touching in rank once played cards are taken
 * out) searched once.
 * ------------------------------------------------------------------------- */

interface Solver {
  trump: number;
  /** hands[p][suit] */
  hands: [number[], number[]];
  memo: Map<string, number>;
  /** Positions searched so far; past SOLVE_BUDGET the search gives up (see `decide`). */
  nodes: number;
}

/**
 * The most positions one decision may search. The first counting trick
 * usually needs a few thousand; the rare deal that needs more than this is
 * played by the heuristic instead, so a slow phone never freezes.
 */
export const SOLVE_BUDGET = 150_000;

class OverBudget extends Error {}

const BIT = (r: number) => 1 << r;

function masks(cards: readonly string[]): number[] {
  const out = [0, 0, 0, 0];
  for (const c of cards) out[SUITS.indexOf(suitOf(c))] |= BIT(rankValue(c));
  return out;
}

/**
 * The cards of `mine` in suit `s` worth trying, high first: of a run of cards
 * with none of the other hand's between them, only the top one.
 */
function candidates(mine: number, theirs: number, out: number[], suit: number): void {
  let prevMine = false;
  for (let r = 12; r >= 0; r--) {
    const b = BIT(r);
    if (mine & b) {
      if (!prevMine) out.push(suit * 13 + r);
      prevMine = true;
    } else if (theirs & b) {
      prevMine = false;
    }
  }
}

function leadOptions(sv: Solver, p: number): number[] {
  const out: number[] = [];
  const mine = sv.hands[p];
  const theirs = sv.hands[1 - p];
  for (let s = 0; s < 4; s++) if (mine[s]) candidates(mine[s], theirs[s], out, s);
  // Highest ranks first: winners tend to settle the search quickly.
  return out.sort((x, y) => (y % 13) - (x % 13));
}

function replyOptions(sv: Solver, p: number, led: number): number[] {
  const mine = sv.hands[p];
  const theirs = sv.hands[1 - p];
  const ls = Math.floor(led / 13);
  const out: number[] = [];
  if (mine[ls]) {
    candidates(mine[ls], theirs[ls] | BIT(led % 13), out, ls);
    // Cheapest winner first, then the lowest loser.
    const lr = led % 13;
    const win = out.filter((c) => c % 13 > lr).reverse();
    const lose = out.filter((c) => c % 13 < lr).reverse();
    return [...win, ...lose];
  }
  for (let s = 0; s < 4; s++) if (mine[s]) candidates(mine[s], theirs[s], out, s);
  // Lowest trump first (it wins), then the lowest discards.
  const tr = out.filter((c) => Math.floor(c / 13) === sv.trump).reverse();
  const rest = out.filter((c) => Math.floor(c / 13) !== sv.trump).sort((x, y) => (x % 13) - (y % 13));
  return [...tr, ...rest];
}

const solverWins = (second: number, led: number, trump: number) =>
  Math.floor(second / 13) === Math.floor(led / 13) ? second > led : Math.floor(second / 13) === trump;

function take(sv: Solver, p: number, c: number): void {
  sv.hands[p][Math.floor(c / 13)] &= ~BIT(c % 13);
}
function give(sv: Solver, p: number, c: number): void {
  sv.hands[p][Math.floor(c / 13)] |= BIT(c % 13);
}

/** Tricks player 0 takes from here (a trick boundary, `lead` to lead) with best play; alpha-beta. */
function search(sv: Solver, lead: number, left: number, alpha: number, beta: number): number {
  if (left === 0) return 0;
  if (++sv.nodes > SOLVE_BUDGET) throw new OverBudget();
  const h = sv.hands;
  const key = `${h[0][0]},${h[0][1]},${h[0][2]},${h[0][3]},${h[1][0]},${h[1][1]},${h[1][2]},${h[1][3]},${lead}`;
  const hit = sv.memo.get(key);
  // Stored as lo * 16 + hi.
  let lo = 0;
  let hi = left;
  if (hit !== undefined) {
    lo = hit >> 4;
    hi = hit & 15;
    if (lo === hi || lo >= beta) return lo;
    if (hi <= alpha) return hi;
  }
  const a0 = Math.max(alpha, lo);
  const b0 = Math.min(beta, hi);
  const best = trickSearch(sv, lead, left, a0, b0);
  if (best <= a0) hi = Math.min(hi, best);
  else if (best >= b0) lo = Math.max(lo, best);
  else lo = hi = best;
  sv.memo.set(key, lo * 16 + hi);
  return best;
}

/** One trick (lead, then reply) and the rest; value for player 0, within [alpha, beta]. */
function trickSearch(sv: Solver, lead: number, left: number, alpha: number, beta: number, onlyLead?: number): number {
  const follow = 1 - lead;
  const leadMax = lead === 0;
  let a = alpha;
  let b = beta;
  let best = leadMax ? -1 : left + 1;
  const firsts = onlyLead !== undefined ? [onlyLead] : leadOptions(sv, lead);
  for (const c1 of firsts) {
    take(sv, lead, c1);
    let reply = leadMax ? left + 1 : -1;
    let ra = a;
    let rb = b;
    for (const c2 of replyOptions(sv, follow, c1)) {
      take(sv, follow, c2);
      const winner = solverWins(c2, c1, sv.trump) ? follow : lead;
      const gain = winner === 0 ? 1 : 0;
      const v = gain + search(sv, winner, left - 1, ra - gain, rb - gain);
      give(sv, follow, c2);
      if (leadMax) {
        if (v < reply) reply = v;
        if (reply < rb) rb = reply;
        if (reply <= ra) break;
      } else {
        if (v > reply) reply = v;
        if (reply > ra) ra = reply;
        if (reply >= rb) break;
      }
    }
    give(sv, lead, c1);
    if (leadMax) {
      if (reply > best) best = reply;
      if (best > a) a = best;
      if (best >= b) break;
    } else {
      if (reply < best) best = reply;
      if (best < b) b = best;
      if (best <= a) break;
    }
  }
  return best;
}

/**
 * Score every card the player on turn may play, by the tricks (of those
 * left, this one included) they take with best play from both sides. Only for
 * the last thirteen tricks, when every card is known.
 */
export function solve(state: GameState): { card: string; tricks: number }[] | null {
  try {
    return solveOrThrow(state);
  } catch (e) {
    if (e instanceof OverBudget) return null;
    throw e;
  }
}

function solveOrThrow(state: GameState): { card: string; tricks: number }[] {
  const seat = state.toAct ?? 0;
  const mineCards = split(state.players[seat].hand);
  const sv: Solver = {
    trump: SUITS.indexOf(state.trump),
    hands: [masks(mineCards), masks(mightHold(state, seat))],
    memo: new Map(),
    nodes: 0,
  };
  const num = (c: string) => SUITS.indexOf(suitOf(c)) * 13 + rankValue(c);
  const out: { card: string; tricks: number }[] = [];
  if (state.trick.length === 0) {
    const left = mineCards.length;
    for (const card of legal(state)) {
      out.push({ card, tricks: trickSearch(sv, 0, left, -1, left + 1, num(card)) });
    }
  } else {
    // They led; I (player 0 here) answer, then the rest is searched.
    const c1 = num(state.trick);
    const left = mineCards.length;
    for (const card of legal(state)) {
      const c2 = num(card);
      take(sv, 0, c2);
      const iWin = solverWins(c2, c1, sv.trump);
      const gain = iWin ? 1 : 0;
      out.push({ card, tricks: gain + search(sv, iWin ? 0 : 1, left - 1, -1, left + 1) });
      give(sv, 0, c2);
    }
  }
  return out;
}

/** The decision for the cat on turn. The state must have someone on turn. */
export function decide(state: GameState, difficulty: Difficulty, rng: () => number): Decision {
  const options = legal(state);
  if (options.length === 1) return { kind: 'play', card: options[0] };
  if (difficulty === 'easy' && rng() < 0.5) return { kind: 'play', card: pick(options, rng) };
  if (difficulty === 'hard' && !upCard(state)) {
    const scored = solve(state);
    if (scored === null) return { kind: 'play', card: heuristic(state, difficulty, rng) };
    const top = Math.max(...scored.map((s) => s.tricks));
    // Among equally good cards, play the cheapest (keeps it from showing off its aces).
    const best = scored.filter((s) => s.tricks === top).map((s) => s.card);
    return { kind: 'play', card: lowest(best, state.trump) };
  }
  return { kind: 'play', card: heuristic(state, difficulty, rng) };
}

/** Turns a decision into a move. */
export function toMove(decision: Decision): Move {
  return decision;
}
