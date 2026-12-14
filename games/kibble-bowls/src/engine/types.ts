/**
 * The game state, exactly as it is stored in `rooms/<code>/state` (online) and
 * in localStorage (against the cat). Every field here is mirrored by a clause
 * in `database.rules.json`; change them together (see RULES.md).
 *
 * The board is one string of 28 digits: fourteen places, two digits each, in
 * sowing order (see `board.ts`):
 *
 *   0–5   seat 0's six bowls, left to right as seat 0 sees them
 *   6     seat 0's dish (its store)
 *   7–12  seat 1's six bowls
 *   13    seat 1's dish
 *
 * One scalar on the wire (a string cannot be holed or reordered like an
 * array), and the rules bound it with one regex.
 */

export const RULES = {
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 2,
} as const;

/** Kibble in each bowl at the start. The rules file allows exactly these. */
export const SEEDS_CHOICES = [3, 4, 6] as const;

/** Shown in `turnUid` when nobody is on turn (the game is over). */
export const ANY_PLAYER = '*';

export interface Player {
  uid: string;
  name: string;
  isHuman: boolean;
  /** Set when the table had to play for this player while they were away. Cleared by their own move. */
  sitOut: boolean;
}

export interface Config {
  /** Kibble in each bowl at the start: 3, 4 or 6. */
  seeds: number;
}

/** `playing` until one side's bowls are all empty, then `gameover`. */
export type Phase = 'playing' | 'gameover';

export type MoveKind = 'start' | 'sow' | 'away' | 'rematch';

export interface LastMove {
  /** uid of whoever sent the move (for `away`, not the player it moved for). */
  by: string;
  kind: MoveKind;
  /** Seat the move was made for. */
  seat: number;
  /** The bowl scooped (sow and away), as a board index; else null. */
  pit: number | null;
  /** How many kibbles were scooped from it (0 for start and rematch). */
  count: number;
  /** The last kibble landed in the mover's own dish: they go again. */
  again: boolean;
  /** Kibble captured from the other side (the empty-bowl capture), including the one that landed; else 0. */
  took: number;
}

export interface GameState {
  version: number;
  config: Config;
  players: Player[];
  phase: Phase;
  /** 28 digits: fourteen two-digit counts. */
  board: string;
  /** Seat on turn, or null when the game is over. */
  toAct: number | null;
  /** `players[toAct].uid`, or ANY_PLAYER. Denormalized for the database rules. */
  turnUid: string;
  /** Seat that moved first in this game. */
  starter: number;
  /** 1 for the first game in a room, +1 per rematch. */
  gameNo: number;
  lastMove: LastMove;
}

export type Move =
  /** Scoop one of your own bowls (a board index on your side). */
  | { kind: 'sow'; pit: number }
  /** Another player scoops for the absent player on turn (online only). */
  | { kind: 'away' }
  /** After the game: the same bowls refilled, the other player first. */
  | { kind: 'rematch' };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };
