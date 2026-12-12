/**
 * How a computer cat takes its turn. Depends only on the engine, and only on
 * what a player at the table can see: the cards face up right now, and its
 * own memory of cards it has watched being turned over. It never reads the
 * picture of a card it has not seen.
 *
 * The memory is kept outside the game state (`observe` feeds it every state
 * the table reaches; the solo driver holds it), because what each cat
 * remembers is its own business. Remembering is a chance that fades with how
 * many cards have been turned since:
 *
 *  - easy    a short memory: about half of what it saw, gone in a few turns.
 *  - medium  remembers most of what it saw, slowly forgetting.
 *  - hard    remembers nearly everything.
 *
 * All three play the same way with what they remember: take a pair they know;
 * otherwise turn a card nobody has seen (it tells them something); with one
 * card up, turn its partner if they know where it is.
 *
 * `rng` is passed in so tests can be deterministic; the app passes Math.random.
 */
import { canFlip, missCards, type GameState, type Move } from '@/engine';

export type Difficulty = 'easy' | 'medium' | 'hard';

/** A turn: the card to turn over. */
export type Decision = { kind: 'flip'; card: number };

/** card → the state version at which the cat last saw it face up. */
export interface Memory {
  gameNo: number;
  cards: Record<number, number>;
}

export const emptyMemory = (): Memory => ({ gameNo: 0, cards: {} });

/** How each level remembers: chance at first, and how much of it is kept per card turned since. */
const RECALL: Record<Difficulty, { start: number; keep: number }> = {
  easy: { start: 0.7, keep: 0.94 },
  medium: { start: 0.85, keep: 0.98 },
  hard: { start: 0.97, keep: 0.995 },
};

/** Feed the memory a state the table has reached. Returns a new memory (never mutates). */
export function observe(memory: Memory, state: GameState): Memory {
  const fresh = memory.gameNo !== state.gameNo || state.lastMove.kind === 'start' || state.lastMove.kind === 'rematch';
  const cards = fresh ? {} : { ...memory.cards };
  const card = state.lastMove.card;
  if ((state.lastMove.kind === 'flip' || state.lastMove.kind === 'away') && card !== null) cards[card] = state.version;
  // Forget taken cards, and anything this table has never shown (a memory
  // from another game must never leak the deck).
  for (const key of Object.keys(cards)) {
    const i = Number(key);
    if (state.taken[i] !== '.' || state.seen[i] !== '1') delete cards[i];
  }
  return { gameNo: state.gameNo, cards };
}

const pick = <T,>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length)];

/** The open cards this cat knows the picture of, right now. */
function recalled(state: GameState, memory: Memory, level: Difficulty, rng: () => number): number[] {
  const { start, keep } = RECALL[level];
  const showing = new Set(missCards(state));
  const out: number[] = [];
  for (let i = 0; i < state.deck.length; i++) {
    if (!canFlip(state, i)) continue;
    if (showing.has(i)) {
      out.push(i);
      continue;
    }
    const at = memory.gameNo === state.gameNo ? memory.cards[i] : undefined;
    if (at === undefined) continue;
    const age = Math.max(0, state.version - at);
    if (rng() < start * keep ** age) out.push(i);
  }
  return out;
}

/** The decision for the cat on turn. The state must have someone on turn. */
export function decide(state: GameState, memory: Memory, difficulty: Difficulty, rng: () => number): Decision {
  const open: number[] = [];
  for (let i = 0; i < state.deck.length; i++) if (canFlip(state, i)) open.push(i);
  const known = recalled(state, memory, difficulty, rng);
  const knownSet = new Set(known);
  const unseen = open.filter((i) => state.seen[i] === '0');
  const unknown = open.filter((i) => !knownSet.has(i));
  const fallback = (): number => pick(unseen.length ? unseen : unknown.length ? unknown : open, rng);

  if (state.up === null) {
    // A pair it knows: take it.
    const byPicture = new Map<string, number>();
    for (const i of known) {
      const twin = byPicture.get(state.deck[i]);
      if (twin !== undefined) return { kind: 'flip', card: twin };
      byPicture.set(state.deck[i], i);
    }
    return { kind: 'flip', card: fallback() };
  }
  const up = state.up;
  const partner = known.find((i) => state.deck[i] === state.deck[up]);
  if (partner !== undefined) return { kind: 'flip', card: partner };
  return { kind: 'flip', card: fallback() };
}

export function toMove(decision: Decision): Move {
  return decision;
}
