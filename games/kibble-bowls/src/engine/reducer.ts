/**
 * The rules of Kibble Bowls (the old sowing game of Kalah, with cats), as one
 * pure reducer.
 *
 * `applyMove(state, move, uid)` never throws and never mutates. The sender's
 * uid is an argument, not part of the move, so a payload cannot lie about who
 * sent it. Every success path ends at `commit`, which bumps `version`,
 * re-derives `turnUid` and stamps `lastMove` — the three things the database
 * rules read.
 *
 * Rules (sowing itself is in `board.ts`): on your turn, scoop all the kibble
 * from one of your six bowls and drop it one by one into the places after it,
 * anticlockwise, into your own dish but never the other cat's. Last kibble in
 * your dish: go again. Last kibble in an empty bowl on your side: take it and
 * everything across from it. When one side runs out, each player keeps what is
 * left on their side, and the fuller dish wins (a tie is shared).
 *
 * There is no randomness at all: the first game is started by seat 0 (the
 * host, or you against the cat) and each rematch by the other seat.
 */
import { dishOf, freshBoard, legalPits, readBoard, sideOf, sow, writeBoard } from './board';
import {
  ANY_PLAYER,
  RULES,
  SEEDS_CHOICES,
  type ApplyResult,
  type GameState,
  type LastMove,
  type Move,
  type Player,
} from './types';

export interface NewGame {
  players: { uid: string; name: string; isHuman: boolean }[];
  seeds: number;
  /** uid of whoever starts the game (the host online, the human offline). */
  by: string;
}

function cleanSeeds(n: number): number {
  return (SEEDS_CHOICES as readonly number[]).includes(n) ? n : 4;
}

function cleanName(name: string): string {
  return Array.from(name.trim() || 'Player')
    .slice(0, 24)
    .join('');
}

const NO_MOVE = { pit: null, count: 0, again: false, took: 0 } as const;

/** A fresh game: every bowl filled, both dishes empty, seat 0 first. */
export function createGame(options: NewGame): GameState {
  const seeds = cleanSeeds(options.seeds);
  const players: Player[] = options.players.slice(0, RULES.MAX_PLAYERS).map((p) => ({
    uid: p.uid,
    name: cleanName(p.name),
    isHuman: p.isHuman,
    sitOut: false,
  }));
  return {
    version: 1,
    config: { seeds },
    players,
    phase: 'playing',
    board: writeBoard(freshBoard(seeds)),
    toAct: 0,
    turnUid: players[0]?.uid ?? ANY_PLAYER,
    starter: 0,
    gameNo: 1,
    lastMove: { by: options.by, kind: 'start', seat: 0, ...NO_MOVE },
  };
}

/** Kibble in each seat's dish. */
export function scores(state: GameState): number[] {
  const b = readBoard(state.board);
  return state.players.map((_, seat) => b[dishOf(seat)]);
}

/** The seats with the fuller dish once the game is over (both for a tie), else []. */
export function winners(state: GameState): number[] {
  if (state.phase !== 'gameover') return [];
  const s = scores(state);
  const best = Math.max(...s);
  return s.flatMap((v, i) => (v === best ? [i] : []));
}

/** May the player on turn scoop bowl `pit` now? */
export function canSow(state: GameState, pit: number): boolean {
  if (state.phase !== 'playing' || state.toAct === null) return false;
  if (!Number.isInteger(pit) || sideOf(pit) !== state.toAct) return false;
  return readBoard(state.board)[pit] > 0;
}

/**
 * The bowl the table scoops for a player who is away. Deterministic, so every
 * client that races to send it scoops the same one: a bowl whose last kibble
 * lands in the dish (the one nearest the dish first), else the non-empty bowl
 * nearest the dish. Every game still ends (see the termination note in
 * AGENTS.md).
 */
export function autoPit(state: GameState): number {
  if (state.toAct === null) return -1;
  const seat = state.toAct;
  const b = readBoard(state.board);
  const dish = dishOf(seat);
  const open = legalPits(b, seat).reverse();
  return open.find((i) => b[i] === dish - i) ?? open[0] ?? -1;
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

/** The player on turn scoops `pit`. */
function play(state: GameState, pit: number): { state: GameState; move: Omit<LastMove, 'by' | 'kind'> } {
  const seat = state.toAct as number;
  const before = readBoard(state.board);
  const r = sow(before, seat, pit);
  return {
    state: {
      ...state,
      board: writeBoard(r.board),
      phase: r.end ? 'gameover' : 'playing',
      toAct: r.end ? null : r.again ? seat : 1 - seat,
    },
    move: { seat, pit, count: before[pit], again: r.again, took: r.took },
  };
}

export function applyMove(state: GameState, move: Move, uid: string): ApplyResult {
  const me = state.players.findIndex((p) => p.uid === uid);
  if (me < 0) return { ok: false, error: 'You are not playing in this game.' };
  if (move.kind === 'sow' && state.toAct !== me) return { ok: false, error: 'It is not your turn.' };

  switch (move.kind) {
    case 'sow': {
      if (state.phase !== 'playing') return { ok: false, error: 'The game is over.' };
      if (!canSow(state, move.pit)) return { ok: false, error: 'Pick one of your own bowls with kibble in it.' };
      const mine = { ...state, players: setSitOut(state.players, me, false) };
      const done = play(mine, move.pit);
      return { ok: true, state: commit(done.state, uid, { kind: 'sow', ...done.move }) };
    }

    case 'away': {
      // Who may act for an absent player is the database rules' call (they
      // can see presence; the engine cannot). The engine only refuses the
      // nonsensical case of moving "for" yourself.
      const seat = state.toAct;
      if (state.phase === 'gameover' || seat === null) return { ok: false, error: 'The game is over.' };
      if (seat === me) return { ok: false, error: 'It is your own turn.' };
      const pit = autoPit(state);
      if (pit < 0) return { ok: false, error: 'There is no bowl to scoop.' };
      const done = play({ ...state, players: setSitOut(state.players, seat, true) }, pit);
      return { ok: true, state: commit(done.state, uid, { kind: 'away', ...done.move }) };
    }

    case 'rematch': {
      if (state.phase !== 'gameover') return { ok: false, error: 'Finish this game first.' };
      // The next game is started by the other seat.
      const first = (state.starter + 1) % state.players.length;
      const next: GameState = {
        ...state,
        players: state.players.map((p) => ({ ...p, sitOut: false })),
        phase: 'playing',
        board: writeBoard(freshBoard(state.config.seeds)),
        toAct: first,
        starter: first,
        gameNo: state.gameNo + 1,
      };
      return { ok: true, state: commit(next, uid, { kind: 'rematch', seat: first, ...NO_MOVE }) };
    }

    default:
      return { ok: false, error: 'Unknown move.' };
  }
}

