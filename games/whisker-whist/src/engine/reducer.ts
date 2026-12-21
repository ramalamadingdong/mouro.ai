/**
 * The rules of Whisker Whist (German Whist, with cats), as one pure reducer.
 *
 * `applyMove(state, move, uid)` never throws and never mutates. The sender's
 * uid is an argument, not part of the move, so a payload cannot lie about who
 * sent it. Every success path ends at `commit`, which bumps `version`,
 * re-derives `turnUid` and stamps `lastMove` — the three things the database
 * rules read.
 *
 * Rules: thirteen cards each; the other 26 are the stock, its top card face
 * up, and that first card's suit is trumps for the whole hand. Follow the
 * suit led if you can; otherwise play anything. The higher card of the suit
 * led wins the trick, unless a trump was played. While there is a stock, the
 * winner of each trick takes the face-up card (everyone sees it) and the
 * loser the one under it (only they see it), and the next card is turned up:
 * those thirteen tricks are only for cards. The last thirteen tricks count.
 * Whoever takes more of them wins the hand and scores the tricks over six.
 * First to the target wins the game.
 *
 * All randomness is a seed inside the move that uses it (`deal`, `rematch`,
 * and the first deal), so every client computes the same cards.
 */
import { beats, freshDeck, holds, rankValue, shuffle, split, suitOf, without } from './cards';
import { makeRng } from './rng';
import {
  ANY_PLAYER,
  RULES,
  SUITS,
  type ApplyResult,
  type GameState,
  type LastMove,
  type Move,
  type Player,
  type Seed,
} from './types';

export interface NewGame {
  players: { uid: string; name: string; isHuman: boolean }[];
  target: number;
  /** uid of whoever starts the game (the host online, the human offline). */
  by: string;
  seed: Seed;
}

function clampTarget(n: number): number {
  return Math.min(RULES.MAX_TARGET, Math.max(RULES.MIN_TARGET, Math.round(n)));
}

function cleanName(name: string): string {
  return Array.from(name.trim() || 'Player')
    .slice(0, 24)
    .join('');
}

/** Shuffle and deal: thirteen each, alternately, and the rest is the stock. */
function dealHand(players: Player[], seed: Seed): { players: Player[]; stock: string } {
  const deck = shuffle(freshDeck(), makeRng(seed));
  const dealt = players.map((p, i) => ({
    ...p,
    hand: deck.filter((_, k) => k < RULES.HAND * 2 && k % 2 === i).join(''),
    shown: '',
    tricks: 0,
    sitOut: false,
  }));
  return { players: dealt, stock: deck.slice(RULES.HAND * 2).join('') };
}

/** A fresh game, the first hand dealt, seat 0 to lead. */
export function createGame(options: NewGame): GameState {
  const seated: Player[] = options.players.slice(0, RULES.PLAYERS).map((p) => ({
    uid: p.uid,
    name: cleanName(p.name),
    isHuman: p.isHuman,
    sitOut: false,
    hand: '',
    shown: '',
    tricks: 0,
    score: 0,
  }));
  const { players, stock } = dealHand(seated, options.seed);
  return {
    version: 1,
    config: { target: clampTarget(options.target) },
    players,
    stock,
    played: '',
    trick: '',
    trump: suitOf(stock),
    leader: 0,
    phase: 'playing',
    toAct: 0,
    turnUid: players[0]?.uid ?? ANY_PLAYER,
    starter: 0,
    round: 1,
    gameNo: 1,
    lastMove: { by: options.by, kind: 'start', seat: 0, card: null, took: null },
  };
}

/** The face-up card the next trick is played for, or null once the stock is gone. */
export function upCard(state: GameState): string | null {
  return state.stock.length > 0 ? state.stock.slice(0, 2) : null;
}

/** Tricks finished so far this hand, 0..26. */
export function tricksDone(state: GameState): number {
  return state.played.length / 4;
}

/** True while the tricks are being played for the stock (the first thirteen). */
export function drawing(state: GameState): boolean {
  return state.stock.length > 0;
}

/** The last finished trick (leader's card first), or null. */
export function lastTrick(state: GameState): string | null {
  return state.played.length >= 4 ? state.played.slice(-4) : null;
}

/** Who won the last finished trick, or null. */
export function lastTrickWinner(state: GameState): number | null {
  // The winner of a trick leads the next, so the leader is always the last winner.
  return lastTrick(state) === null ? null : state.leader;
}

/** May the player on turn play `card` now? (Whether they hold it is checked too.) */
export function canPlay(state: GameState, card: string): boolean {
  if (state.phase !== 'playing' || state.toAct === null) return false;
  const hand = state.players[state.toAct].hand;
  if (!holds(hand, card)) return false;
  if (state.trick.length === 0) return true;
  const led = suitOf(state.trick);
  return suitOf(card) === led || !split(hand).some((c) => suitOf(c) === led);
}

/** The cards the player on turn may play, in hand order. */
export function legal(state: GameState): string[] {
  if (state.phase !== 'playing' || state.toAct === null) return [];
  return split(state.players[state.toAct].hand).filter((c) => canPlay(state, c));
}

/**
 * The card the table plays for a player who is away. Deterministic, so every
 * client that races to send it plays the same one: the lowest card they may
 * play, keeping trumps back when they can (ties in suit order).
 */
export function autoPlay(state: GameState): string | null {
  const options = legal(state);
  if (options.length === 0) return null;
  const cost = (c: string) => rankValue(c) + (suitOf(c) === state.trump ? 100 : 0) + SUITS.indexOf(suitOf(c)) / 10;
  return options.slice().sort((a, b) => cost(a) - cost(b))[0];
}

/** The seat that won the hand just finished, or null while one is being played. */
export function handWinner(state: GameState): number | null {
  if (state.phase === 'playing') return null;
  return state.players[0].tricks > state.players[1].tricks ? 0 : 1;
}

/** What the hand just finished was worth to its winner: the tricks over six. */
export function handPoints(state: GameState): number {
  const w = handWinner(state);
  return w === null ? 0 : Math.max(0, state.players[w].tricks - 6);
}

/** The seat that won the game, or null. */
export function gameWinner(state: GameState): number | null {
  if (state.phase !== 'gameover') return null;
  return state.players[0].score >= state.players[1].score ? 0 : 1;
}

function commit(state: GameState, by: string, lastMove: Omit<LastMove, 'by'>): GameState {
  const toAct = state.phase === 'playing' ? state.toAct : null;
  return {
    ...state,
    toAct,
    turnUid: toAct === null ? ANY_PLAYER : state.players[toAct].uid,
    version: state.version + 1,
    lastMove: { by, ...lastMove },
  };
}

/** All 26 tricks are played: score the hand. */
function finishHand(state: GameState): GameState {
  const winner = state.players[0].tricks > state.players[1].tricks ? 0 : 1;
  const players = state.players.map((p, i) =>
    i === winner ? { ...p, score: p.score + Math.max(0, p.tricks - 6) } : p,
  );
  const over = players.some((p) => p.score >= state.config.target);
  return { ...state, players, phase: over ? 'gameover' : 'handover', toAct: null };
}

/** Play `card` for the player on turn. Returns the new state and the card its trick's winner took. */
function play(state: GameState, card: string): { state: GameState; took: string | null } | string {
  const seat = state.toAct;
  if (state.phase !== 'playing' || seat === null) return 'The hand is over.';
  if (!holds(state.players[seat].hand, card)) return 'That card is not in your hand.';
  if (!canPlay(state, card)) return 'Follow the suit that was led.';
  const players = state.players.map((p, i) =>
    i === seat ? { ...p, hand: without(p.hand, card) ?? p.hand, shown: without(p.shown, card) ?? p.shown } : p,
  );

  if (state.trick.length === 0) {
    return { state: { ...state, players, trick: card, leader: seat, toAct: 1 - seat }, took: null };
  }

  // The second card finishes the trick.
  const led = state.trick;
  const winner = beats(card, led, state.trump) ? seat : state.leader;
  const loser = 1 - winner;
  let stock = state.stock;
  let took: string | null = null;
  let after = players;
  if (stock.length > 0) {
    took = stock.slice(0, 2);
    const under = stock.slice(2, 4);
    stock = stock.slice(4);
    after = after.map((p, i) =>
      i === winner ? { ...p, hand: p.hand + took, shown: p.shown + took } : i === loser ? { ...p, hand: p.hand + under } : p,
    );
  } else {
    after = after.map((p, i) => (i === winner ? { ...p, tricks: p.tricks + 1 } : p));
  }
  const next: GameState = {
    ...state,
    players: after,
    stock,
    played: state.played + led + card,
    trick: '',
    leader: winner,
    toAct: winner,
  };
  return { state: after.every((p) => p.hand.length === 0) ? finishHand(next) : next, took };
}

function setSitOut(players: Player[], seat: number, away: boolean): Player[] {
  return players.map((p, i) => (i === seat ? { ...p, sitOut: away } : p));
}

function newHand(state: GameState, seed: Seed, starter: number, round: number, reset: boolean): GameState {
  const base = state.players.map((p) => ({ ...p, score: reset ? 0 : p.score }));
  const { players, stock } = dealHand(base, seed);
  return {
    ...state,
    players,
    stock,
    played: '',
    trick: '',
    trump: suitOf(stock),
    leader: starter,
    phase: 'playing',
    toAct: starter,
    starter,
    round,
  };
}

const isSeed = (v: unknown): v is Seed =>
  Array.isArray(v) && v.length > 0 && v.length <= 16 && v.every((x) => Number.isInteger(x));

export function applyMove(state: GameState, move: Move, uid: string): ApplyResult {
  const seatOfSender = state.players.findIndex((p) => p.uid === uid);
  if (seatOfSender < 0) return { ok: false, error: 'You are not playing in this game.' };

  switch (move.kind) {
    case 'play': {
      if (state.toAct !== seatOfSender) return { ok: false, error: 'It is not your turn.' };
      if (typeof move.card !== 'string') return { ok: false, error: 'Pick a card.' };
      const seat = seatOfSender;
      const result = play(state, move.card);
      if (typeof result === 'string') return { ok: false, error: result };
      const s = result.state;
      return {
        ok: true,
        state: commit({ ...s, players: setSitOut(s.players, seat, false) }, uid, {
          kind: 'play',
          seat,
          card: move.card,
          took: result.took,
        }),
      };
    }

    case 'away': {
      // Who may act for an absent player is the database rules' call (they
      // can see presence; the engine cannot). The engine only refuses the
      // nonsensical case of moving "for" yourself.
      const seat = state.toAct;
      if (state.phase !== 'playing' || seat === null) return { ok: false, error: 'The hand is over.' };
      if (seat === seatOfSender) return { ok: false, error: 'It is your own turn.' };
      const card = autoPlay(state);
      if (card === null) return { ok: false, error: 'Nothing to play.' };
      const result = play(state, card);
      if (typeof result === 'string') return { ok: false, error: result };
      const s = result.state;
      return {
        ok: true,
        state: commit({ ...s, players: setSitOut(s.players, seat, true) }, uid, {
          kind: 'away',
          seat,
          card,
          took: result.took,
        }),
      };
    }

    case 'deal': {
      if (state.phase !== 'handover') return { ok: false, error: 'Finish this hand first.' };
      if (!isSeed(move.seed)) return { ok: false, error: 'Bad seed.' };
      const starter = 1 - state.starter;
      const next = newHand(state, move.seed, starter, state.round + 1, false);
      return { ok: true, state: commit(next, uid, { kind: 'deal', seat: starter, card: null, took: null }) };
    }

    case 'rematch': {
      if (state.phase !== 'gameover') return { ok: false, error: 'Finish this game first.' };
      if (!isSeed(move.seed)) return { ok: false, error: 'Bad seed.' };
      // Games take turns at leading first: game 1 seat 0, game 2 seat 1, …
      const gameNo = state.gameNo + 1;
      const first = (gameNo - 1) % 2;
      const next = newHand(state, move.seed, first, 1, true);
      return {
        ok: true,
        state: commit({ ...next, gameNo }, uid, { kind: 'rematch', seat: first, card: null, took: null }),
      };
    }

    default:
      return { ok: false, error: 'Unknown move.' };
  }
}
