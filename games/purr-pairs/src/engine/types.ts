/**
 * The game state, exactly as it is stored in `rooms/<code>/state` (online) and
 * in localStorage (against the cats). Every field here is mirrored by a clause
 * in `database.rules.json`; change them together (see RULES.md).
 *
 * The cards are strings, one character per card, in grid order (row by row):
 *
 *  - `deck`  the picture on each card, a letter `a`–`r`; each letter twice.
 *  - `taken` `.` for a card still on the table, or the seat digit of whoever
 *            matched it.
 *  - `seen`  `0` for a card nobody has ever turned over, `1` once it has been.
 *
 * One scalar each on the wire (a string cannot be holed or reordered like an
 * array), and the rules bound each with one regex. `cards.ts` names the
 * pictures.
 */

export const RULES = {
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 4,
} as const;

/** Board sizes offered, in pairs. The rules file allows exactly these. */
export const PAIRS_CHOICES = [8, 12, 18] as const;

/** Shown in `turnUid` when nobody is on turn (the game is over). */
export const ANY_PLAYER = '*';

export interface Player {
  uid: string;
  name: string;
  isHuman: boolean;
  /** Set when the table had to turn a card for this player while they were away. Cleared by their own move. */
  sitOut: boolean;
}

export interface Config {
  /** Pairs on the table: 8 (4 × 4), 12 (4 × 6) or 18 (6 × 6). */
  pairs: number;
}

/** `playing` until every pair is taken, then `gameover`. */
export type Phase = 'playing' | 'gameover';

export type MoveKind = 'start' | 'flip' | 'away' | 'rematch';

export interface LastMove {
  /** uid of whoever sent the move (for `away`, not the player it moved for). */
  by: string;
  kind: MoveKind;
  /** Seat the move was made for. */
  seat: number;
  /** The card turned over (flip and away), else null. */
  card: number | null;
  /** True when that card completed a pair. */
  match: boolean;
}

export interface GameState {
  version: number;
  config: Config;
  players: Player[];
  phase: Phase;
  /** The picture on every card, in grid order. */
  deck: string;
  /** Who matched each card, or `.`. */
  taken: string;
  /** `1` for every card that has ever been face up. Public knowledge; the cats use it. */
  seen: string;
  /** The first card the player on turn has turned over this turn, or null. */
  up: number | null;
  /**
   * The two cards of the last miss, left face up until the next card is
   * turned: two two-digit card numbers run together (`0412`), or `''`.
   */
  miss: string;
  /** Seat on turn, or null when the game is over. */
  toAct: number | null;
  /** `players[toAct].uid`, or ANY_PLAYER. Denormalized for the database rules. */
  turnUid: string;
  /** Seat that turned the first card in this game. */
  starter: number;
  /** 1 for the first game in a room, +1 per rematch. */
  gameNo: number;
  lastMove: LastMove;
}

/** Randomness travels inside the move that uses it, so every client deals the same table. */
export type Seed = number[];

export type Move =
  /** Turn a card over. */
  | { kind: 'flip'; card: number }
  /** Another player turns a card for the absent player on turn (online only). */
  | { kind: 'away' }
  /** After the game: a fresh shuffle, and start again. */
  | { kind: 'rematch'; seed: Seed };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };
