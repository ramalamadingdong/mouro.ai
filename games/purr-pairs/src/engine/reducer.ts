/**
 * The rules of Purr Pairs (the old memory game of pairs, with cats), as one
 * pure reducer.
 *
 * `applyMove(state, move, uid)` never throws and never mutates. The sender's
 * uid is an argument, not part of the move, so a payload cannot lie about who
 * sent it. Every success path ends at `commit`, which bumps `version`,
 * re-derives `turnUid` and stamps `lastMove` — the three things the database
 * rules read.
 *
 * Rules: the cards lie face down in a grid. On your turn you turn over one
 * card, then a second. If they show the same picture you keep the pair and go
 * again; if not, they stay face up for everyone to see until the next card is
 * turned, and the turn passes on. When every pair has been taken, the most
 * pairs wins (a tie is shared).
 *
 * All randomness is a seed inside the move that shuffles (`createGame` and
 * `rematch`), so every client deals the same table.
 */
import { MAX_PAIRS, PICTURES } from './cards';
import { makeRng } from './rng';
import {
  ANY_PLAYER,
  PAIRS_CHOICES,
  RULES,
  type ApplyResult,
  type GameState,
  type LastMove,
  type Move,
  type Player,
  type Seed,
} from './types';

export interface NewGame {
  players: { uid: string; name: string; isHuman: boolean }[];
  pairs: number;
  seed: Seed;
  /** uid of whoever starts the game (the host online, the human offline). */
  by: string;
}

function cleanPairs(n: number): number {
  return (PAIRS_CHOICES as readonly number[]).includes(n) ? n : PAIRS_CHOICES[0];
}

function cleanName(name: string): string {
  return Array.from(name.trim() || 'Player')
    .slice(0, 24)
    .join('');
}

/** A shuffled table of `pairs` pairs: one letter per card, each letter twice. */
export function shuffleDeck(pairs: number, seed: Seed): string {
  const n = Math.min(MAX_PAIRS, pairs);
  const cards = PICTURES.slice(0, n).flatMap((p) => [p.id, p.id]);
  const rng = makeRng(seed);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards.join('');
}

/** A fresh game: a new shuffle, every card face down, seat 0 to turn first. */
export function createGame(options: NewGame): GameState {
  const pairs = cleanPairs(options.pairs);
  const players: Player[] = options.players.slice(0, RULES.MAX_PLAYERS).map((p) => ({
    uid: p.uid,
    name: cleanName(p.name),
    isHuman: p.isHuman,
    sitOut: false,
  }));
  return {
    version: 1,
    config: { pairs },
    players,
    phase: 'playing',
    deck: shuffleDeck(pairs, options.seed),
    taken: '.'.repeat(pairs * 2),
    seen: '0'.repeat(pairs * 2),
    up: null,
    miss: '',
    toAct: 0,
    turnUid: players[0]?.uid ?? ANY_PLAYER,
    starter: 0,
    gameNo: 1,
    lastMove: { by: options.by, kind: 'start', seat: 0, card: null, match: false },
  };
}

/** Two-digit card numbers, as `miss` stores them. */
export const cardCode = (card: number): string => String(card).padStart(2, '0');

/** The two cards of the last miss (still face up), or none. */
export function missCards(state: Pick<GameState, 'miss'>): number[] {
  return state.miss.length === 4 ? [Number(state.miss.slice(0, 2)), Number(state.miss.slice(2))] : [];
}

/** Pairs each seat has taken. */
export function scores(state: GameState): number[] {
  const out = state.players.map(() => 0);
  for (const c of state.taken) if (c !== '.') out[Number(c)] += 0.5;
  return out;
}

/** Pairs still on the table. */
export function pairsLeft(state: GameState): number {
  let n = 0;
  for (const c of state.taken) if (c === '.') n++;
  return n / 2;
}

/** The seats with the most pairs once the game is over (more than one for a tie), else []. */
export function winners(state: GameState): number[] {
  if (state.phase !== 'gameover') return [];
  const s = scores(state);
  const best = Math.max(...s);
  return s.flatMap((v, i) => (v === best ? [i] : []));
}

/** Is `card` a card that may be turned over now? */
export function canFlip(state: GameState, card: number): boolean {
  return (
    state.phase === 'playing' &&
    Number.isInteger(card) &&
    card >= 0 &&
    card < state.deck.length &&
    state.taken[card] === '.' &&
    state.up !== card
  );
}

/**
 * The card the table turns for a player who is away, from what everyone has
 * seen: with a card up, its partner if that has been seen; otherwise the first
 * card nobody has seen yet; otherwise the first face-down card. Deterministic,
 * so every client that races to send it turns the same one, and a table of
 * absent players still finishes (every turn either sees a new card or makes a
 * pair).
 */
export function autoCard(state: GameState): number {
  const open: number[] = [];
  for (let i = 0; i < state.deck.length; i++) if (canFlip(state, i)) open.push(i);
  if (state.up !== null) {
    const partner = open.find((i) => state.deck[i] === state.deck[state.up as number] && state.seen[i] === '1');
    if (partner !== undefined) return partner;
  }
  return open.find((i) => state.seen[i] === '0') ?? open[0] ?? -1;
}

function commit(state: GameState, by: string, lastMove: Omit<LastMove, 'by'>): GameState {
  const toAct = state.phase === 'gameover' ? null : state.toAct;
  return {
    ...state,
    toAct,
    turnUid: toAct === null ? ANY_PLAYER : state.players[toAct].uid,
    version: state.version + 1,
    lastMove: { by, ...lastMove },
  };
}

function setSitOut(players: Player[], seat: number, away: boolean): Player[] {
  return players.map((p, i) => (i === seat ? { ...p, sitOut: away } : p));
}

const put = (s: string, i: number, c: string) => s.slice(0, i) + c + s.slice(i + 1);

/** The player on turn turns `card` over. Returns the new state and whether it made a pair. */
function flip(state: GameState, card: number): { state: GameState; match: boolean } {
  const seat = state.toAct as number;
  const seen = put(state.seen, card, '1');
  if (state.up === null) {
    // First card of the turn: the last miss goes face down again.
    return { state: { ...state, seen, up: card, miss: '' }, match: false };
  }
  const first = state.up;
  if (state.deck[first] === state.deck[card]) {
    const taken = put(put(state.taken, first, String(seat)), card, String(seat));
    const done = !taken.includes('.');
    return {
      state: { ...state, seen, taken, up: null, miss: '', phase: done ? 'gameover' : 'playing' },
      match: true,
    };
  }
  return {
    state: {
      ...state,
      seen,
      up: null,
      miss: cardCode(first) + cardCode(card),
      toAct: (seat + 1) % state.players.length,
    },
    match: false,
  };
}

export function applyMove(state: GameState, move: Move, uid: string): ApplyResult {
  const me = state.players.findIndex((p) => p.uid === uid);
  if (me < 0) return { ok: false, error: 'You are not playing in this game.' };
  if (move.kind === 'flip' && state.toAct !== me) return { ok: false, error: 'It is not your turn.' };

  switch (move.kind) {
    case 'flip': {
      if (state.phase !== 'playing') return { ok: false, error: 'The game is over.' };
      if (!canFlip(state, move.card)) return { ok: false, error: 'That card cannot be turned over.' };
      const mine = { ...state, players: setSitOut(state.players, me, false) };
      const done = flip(mine, move.card);
      return {
        ok: true,
        state: commit(done.state, uid, { kind: 'flip', seat: me, card: move.card, match: done.match }),
      };
    }

    case 'away': {
      // Who may act for an absent player is the database rules' call (they
      // can see presence; the engine cannot). The engine only refuses the
      // nonsensical case of moving "for" yourself.
      const seat = state.toAct;
      if (state.phase === 'gameover' || seat === null) return { ok: false, error: 'The game is over.' };
      if (seat === me) return { ok: false, error: 'It is your own turn.' };
      const card = autoCard(state);
      if (card < 0) return { ok: false, error: 'There is no card to turn.' };
      const done = flip({ ...state, players: setSitOut(state.players, seat, true) }, card);
      return { ok: true, state: commit(done.state, uid, { kind: 'away', seat, card, match: done.match }) };
    }

    case 'rematch': {
      if (state.phase !== 'gameover') return { ok: false, error: 'Finish this game first.' };
      if (!isSeed(move.seed)) return { ok: false, error: 'Bad seed.' };
      // The next game is started by the seat after the one that started this one.
      const first = (state.starter + 1) % state.players.length;
      const pairs = state.config.pairs;
      const next: GameState = {
        ...state,
        players: state.players.map((p) => ({ ...p, sitOut: false })),
        phase: 'playing',
        deck: shuffleDeck(pairs, move.seed),
        taken: '.'.repeat(pairs * 2),
        seen: '0'.repeat(pairs * 2),
        up: null,
        miss: '',
        toAct: first,
        starter: first,
        gameNo: state.gameNo + 1,
      };
      return { ok: true, state: commit(next, uid, { kind: 'rematch', seat: first, card: null, match: false }) };
    }

    default:
      return { ok: false, error: 'Unknown move.' };
  }
}

const isSeed = (v: unknown): v is Seed =>
  Array.isArray(v) && v.length > 0 && v.length <= 16 && v.every((x) => Number.isInteger(x));
