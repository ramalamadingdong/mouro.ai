/**
 * The rules of Kitten Hop (Halma, on a rug), as one pure reducer.
 *
 * `applyMove(state, move, uid)` never throws and never mutates. The sender's
 * uid is an argument, not part of the move, so a payload cannot lie about who
 * sent it. Every success path ends at `commit`, which bumps `version`,
 * re-derives `turnUid` and stamps `lastMove` — the three things the database
 * rules read.
 *
 * Rules: each family of kittens starts in its own corner basket and races to
 * the cat bed in the opposite corner. On your turn move one kitten: one step
 * to an empty square next to it (straight or corner to corner), or a chain of
 * hops over single kittens to the empty squares just beyond. A kitten that
 * has reached its bed may move about inside it but not leave. The first
 * family with every kitten in its bed wins. From halfway through the rounds a
 * full bed also counts if the only other kittens in it never left their own
 * basket (so nobody can block a bed by staying home). If the rounds run out, most kittens in bed wins, then
 * the fewest squares still to go. No randomness anywhere.
 */
import {
  campCells,
  decodePath,
  distanceHome,
  encodePath,
  goalCorner,
  inCamp,
  reach,
  startCells,
} from './rug';
import {
  ANY_PLAYER,
  EMPTY,
  RULES,
  SIZE_CHOICES,
  depthFor,
  kittensFor,
  roundsFor,
  type ApplyResult,
  type GameState,
  type LastMove,
  type Move,
  type Player,
} from './types';

export interface NewGame {
  players: { uid: string; name: string; isHuman: boolean }[];
  size: number;
  /** uid of whoever starts the game (the host online, the human offline). */
  by: string;
}

export interface Hop {
  from: number;
  to: number;
  /** Squares from `from` to `to`, both included. */
  path: number[];
}

function cleanSize(n: number): number {
  return (SIZE_CHOICES as readonly number[]).includes(n) ? n : SIZE_CHOICES[0];
}

/** A fresh game, seat 0 to move first. */
export function createGame(options: NewGame): GameState {
  const config = { size: cleanSize(options.size) };
  const players: Player[] = options.players.slice(0, RULES.MAX_PLAYERS).map((p) => ({
    uid: p.uid,
    name: Array.from(p.name.trim() || 'Player')
      .slice(0, 24)
      .join(''),
    isHuman: p.isHuman,
    sitOut: false,
  }));
  return {
    version: 1,
    config,
    players,
    cells: startCells(config.size, players.length),
    phase: 'playing',
    toAct: 0,
    turnUid: players[0]?.uid ?? ANY_PLAYER,
    starter: 0,
    gameNo: 1,
    turn: 0,
    lastMove: { by: options.by, kind: 'start', seat: 0, path: null },
  };
}

/** Rows of each corner triangle in this game. */
export function depth(state: GameState): number {
  return depthFor(state.config.size, state.players.length);
}

/** Turns in the whole game before the clock runs out. */
export function turnLimit(state: GameState): number {
  return roundsFor(state.config.size) * state.players.length;
}

/** The round being played, from 1. */
export function roundNo(state: GameState): number {
  return Math.min(roundsFor(state.config.size), Math.floor(state.turn / state.players.length) + 1);
}

/** The squares of the bed `seat` is heading for. */
export function bedCells(state: GameState, seat: number): number[] {
  return campCells(state.config.size, depth(state), goalCorner(seat));
}

export function inBed(state: GameState, seat: number, cell: number): boolean {
  return inCamp(state.config.size, depth(state), cell, goalCorner(seat));
}

/**
 * True when `seat` has filled its bed: every kitten of theirs is in it. A bed
 * can also count as filled from halfway through the rounds (`turn` is the
 * turns taken so far): when it is full, at least one kitten in it is theirs,
 * and every other kitten in it is still sitting in its own basket. That stops
 * a family from blocking someone's bed by never leaving home.
 */
export function bedFilled(cells: string, size: number, players: number, seat: number, turn: number): boolean {
  const mark = String(seat);
  const d = depthFor(size, players);
  let mine = 0;
  let blockersAtHome = true;
  for (const cell of campCells(size, d, goalCorner(seat))) {
    const ch = cells[cell];
    if (ch === EMPTY) return false;
    if (ch === mark) mine += 1;
    else if (!inCamp(size, d, cell, Number(ch))) blockersAtHome = false;
  }
  if (mine === kittensFor(size, players)) return true;
  return mine > 0 && blockersAtHome && turn >= spoilTurn(size, players);
}

/** From this many turns on, kittens left in their basket no longer block a bed. */
export function spoilTurn(size: number, players: number): number {
  return (roundsFor(size) / 2) * players;
}

/** Kittens of `seat` already in their bed. */
export function kittensInBed(state: GameState, seat: number): number {
  const mark = String(seat);
  return bedCells(state, seat).filter((c) => state.cells[c] === mark).length;
}

/** Squares the kittens of `seat` still have to go, counting a kitten in its bed as there. */
export function squaresToGo(state: GameState, seat: number): number {
  const size = state.config.size;
  const d = depth(state);
  const mark = String(seat);
  let total = 0;
  for (let cell = 0; cell < state.cells.length; cell++) {
    if (state.cells[cell] === mark) total += Math.max(0, distanceHome(size, cell, seat) - (d - 1));
  }
  return total;
}

/**
 * Where the kitten on `from` may go this turn, with paths. Empty if it is not
 * the turn-taker's kitten. A kitten in its bed may not end outside it.
 */
export function targetsFrom(state: GameState, from: number): Map<number, number[]> {
  const seat = state.toAct;
  const out = new Map<number, number[]>();
  if (seat === null || state.phase !== 'playing') return out;
  return targetsFor(state.cells, state.config.size, state.players.length, seat, from);
}

/** Same as `targetsFrom`, for any seat and board (the cats look ahead with it). */
export function targetsFor(cells: string, size: number, players: number, seat: number, from: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  if (!Number.isInteger(from) || from < 0 || from >= cells.length || cells[from] !== String(seat)) return out;
  const d = depthFor(size, players);
  const corner = goalCorner(seat);
  const settled = inCamp(size, d, from, corner);
  for (const [to, path] of reach(cells, size, from)) {
    if (settled && !inCamp(size, d, to, corner)) continue;
    if (path.length > RULES.MAX_PATH) continue;
    out.set(to, path);
  }
  return out;
}

/** Every move `seat` has on `cells`. */
export function hopsFor(cells: string, size: number, players: number, seat: number): Hop[] {
  const out: Hop[] = [];
  const mark = String(seat);
  for (let from = 0; from < cells.length; from++) {
    if (cells[from] !== mark) continue;
    for (const [to, path] of targetsFor(cells, size, players, seat, from)) out.push({ from, to, path });
  }
  return out;
}

export function legalHops(state: GameState): Hop[] {
  if (state.toAct === null || state.phase !== 'playing') return [];
  return hopsFor(state.cells, state.config.size, state.players.length, state.toAct);
}

function hasHop(cells: string, size: number, players: number, seat: number): boolean {
  const mark = String(seat);
  for (let from = 0; from < cells.length; from++) {
    if (cells[from] === mark && targetsFor(cells, size, players, seat, from).size > 0) return true;
  }
  return false;
}

/**
 * Whether the game is over on these cells after `turn` turns, and if not,
 * who is on turn: turns pass to the next seat, skipping (and counting) any
 * seat that has no move at all.
 */
export function settle(
  cells: string,
  size: number,
  players: number,
  starter: number,
  turn: number,
): { over: boolean; turn: number } {
  for (let s = 0; s < players; s++) if (bedFilled(cells, size, players, s, turn)) return { over: true, turn };
  const limit = roundsFor(size) * players;
  let t = turn;
  for (let tries = 0; tries < players; tries++) {
    if (t >= limit) return { over: true, turn: t };
    if (hasHop(cells, size, players, (starter + t) % players)) return { over: false, turn: t };
    t += 1;
  }
  return { over: true, turn: t };
}

/**
 * The winner, or null for a draw / a game still going. A filled bed wins (the
 * mover's, if two filled at once); otherwise, when the rounds ran out, most
 * kittens in bed, then fewest squares to go.
 */
export function winner(state: GameState): number | null {
  if (state.phase !== 'gameover') return null;
  const { cells, config, players } = state;
  const n = players.length;
  const filled = players.map((_, s) => bedFilled(cells, config.size, n, s, state.turn));
  if (filled[state.lastMove.seat]) return state.lastMove.seat;
  const first = filled.indexOf(true);
  if (first >= 0) return first;
  let best: number | null = null;
  let tie = false;
  const key = (s: number) => [kittensInBed(state, s), -squaresToGo(state, s)];
  for (let s = 0; s < n; s++) {
    if (best === null) {
      best = s;
      continue;
    }
    const [a1, a2] = key(s);
    const [b1, b2] = key(best);
    if (a1 > b1 || (a1 === b1 && a2 > b2)) {
      best = s;
      tie = false;
    } else if (a1 === b1 && a2 === b2) {
      tie = true;
    }
  }
  return tie ? null : best;
}

/** True when the game ended because the rounds ran out rather than a filled bed. */
export function endedOnTime(state: GameState): boolean {
  if (state.phase !== 'gameover') return false;
  return !state.players.some((_, s) => bedFilled(state.cells, state.config.size, state.players.length, s, state.turn));
}

/**
 * The move the table makes for a player who is away. Deterministic, so every
 * client that races to send it makes the same one: the move that takes a
 * kitten furthest towards its bed (ties: the kitten furthest behind, then the
 * lowest squares).
 */
export function autoHop(state: GameState): Hop | null {
  const seat = state.toAct;
  if (seat === null) return null;
  const size = state.config.size;
  let best: Hop | null = null;
  let bestKey: number[] = [];
  for (const hop of legalHops(state)) {
    const gain = distanceHome(size, hop.from, seat) - distanceHome(size, hop.to, seat);
    const key = [gain, distanceHome(size, hop.from, seat), -hop.from, -hop.to];
    if (best === null || lexGreater(key, bestKey)) {
      best = hop;
      bestKey = key;
    }
  }
  return best;
}

function lexGreater(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

function commit(state: GameState, by: string, lastMove: Omit<LastMove, 'by'>): GameState {
  const toAct = state.phase === 'playing' ? (state.starter + state.turn) % state.players.length : null;
  return {
    ...state,
    toAct,
    turnUid: toAct === null ? ANY_PLAYER : state.players[toAct].uid,
    version: state.version + 1,
    lastMove: { by, ...lastMove },
  };
}

/** Move a kitten for the player on turn. Shared by `hop` and `away`. */
function hop(state: GameState, from: number, to: number, by: string, kind: 'hop' | 'away'): ApplyResult {
  const seat = state.toAct;
  if (state.phase !== 'playing' || seat === null) return { ok: false, error: 'The game is over.' };
  if (state.cells[from] !== String(seat)) return { ok: false, error: 'That is not one of your kittens.' };
  const path = targetsFrom(state, from).get(to);
  if (!path) return { ok: false, error: 'That kitten cannot get there.' };

  const cells = Array.from(state.cells);
  cells[from] = EMPTY;
  cells[to] = String(seat);
  const board = cells.join('');
  const n = state.players.length;
  const next = settle(board, state.config.size, n, state.starter, state.turn + 1);
  const players = state.players.map((p, i) => (i === seat ? { ...p, sitOut: kind === 'away' } : p));

  return {
    ok: true,
    state: commit(
      { ...state, players, cells: board, turn: next.turn, phase: next.over ? 'gameover' : 'playing' },
      by,
      { kind, seat, path: encodePath(path) },
    ),
  };
}

export function applyMove(state: GameState, move: Move, uid: string): ApplyResult {
  const seatOfSender = state.players.findIndex((p) => p.uid === uid);
  if (seatOfSender < 0) return { ok: false, error: 'You are not playing in this game.' };

  switch (move.kind) {
    case 'hop':
      if (state.toAct !== seatOfSender) return { ok: false, error: 'It is not your turn.' };
      return hop(state, move.from, move.to, uid, 'hop');

    case 'away': {
      // Who may act for an absent player is the database rules' call (they
      // can see presence; the engine cannot). The engine only refuses the
      // nonsensical case of moving "for" yourself.
      if (state.toAct === null) return { ok: false, error: 'The game is over.' };
      if (state.toAct === seatOfSender) return { ok: false, error: 'It is your own turn.' };
      const auto = autoHop(state);
      if (!auto) return { ok: false, error: 'There is no move to make.' };
      return hop(state, auto.from, auto.to, uid, 'away');
    }

    case 'rematch': {
      if (state.phase !== 'gameover') return { ok: false, error: 'Finish this game first.' };
      const starter = (state.starter + 1) % state.players.length;
      return {
        ok: true,
        state: commit(
          {
            ...state,
            cells: startCells(state.config.size, state.players.length),
            phase: 'playing',
            starter,
            turn: 0,
            gameNo: state.gameNo + 1,
            players: state.players.map((p) => ({ ...p, sitOut: false })),
          },
          uid,
          { kind: 'rematch', seat: starter, path: null },
        ),
      };
    }

    default:
      return { ok: false, error: 'Unknown move.' };
  }
}

/** The squares of the last hop, for the rug to draw its trail. */
export function lastPath(state: GameState): number[] {
  const k = state.lastMove.kind;
  return k === 'hop' || k === 'away' ? decodePath(state.lastMove.path) : [];
}

export { kittensFor };
