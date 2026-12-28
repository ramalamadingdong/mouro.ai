/**
 * The game state, exactly as it is stored in `rooms/<code>/state` (online) and
 * in localStorage (against the cats). Every field here is mirrored by a clause
 * in `database.rules.json`; change them together (see RULES.md).
 *
 * The rug is one STRING, one character per square, row by row: `.` for an
 * empty square, otherwise the seat digit of the kitten sitting there. A string
 * is one scalar on the wire — it cannot be holed or reordered by the realtime
 * database the way an array can, and the rules can bound it with one regex.
 */

export const RULES = {
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 4,
  /** Squares a hop path may list, from and to included. The rules bound the string to fit. */
  MAX_PATH: 50,
} as const;

/** Rug sizes, in squares per side. The rules allow exactly these. */
export const SIZE_CHOICES = [8, 10] as const;

/** The character for "nobody" in `cells`. */
export const EMPTY = '.';

/** Shown in `turnUid` when nobody is on turn (the game is over). */
export const ANY_PLAYER = '*';

/**
 * Rows of the corner triangle each kitten family starts in (and must reach):
 * 4 rows (10 kittens) or 3 rows (6) on the small rug, 5 (15) or 4 (10) on the
 * big one. Fewer each when four families share the rug, so there is room to move.
 */
export function depthFor(size: number, players: number): number {
  if (size >= 10) return players <= 2 ? 5 : 4;
  return players <= 2 ? 4 : 3;
}

/** Kittens per family: the triangle number of the depth. */
export function kittensFor(size: number, players: number): number {
  const d = depthFor(size, players);
  return (d * (d + 1)) / 2;
}

/**
 * Turns each player gets before the clock runs out (a family that never
 * leaves its basket could otherwise stall the game for ever). Generous:
 * ordinary games end long before it.
 */
export function roundsFor(size: number): number {
  return size >= 10 ? 80 : 60;
}

export interface Player {
  uid: string;
  name: string;
  isHuman: boolean;
  /** Set when the table had to move for this player while they were away. Cleared by their own move. */
  sitOut: boolean;
}

export interface Config {
  /** Squares per side; the rug is square. */
  size: number;
}

export type Phase = 'playing' | 'gameover';

export type MoveKind = 'start' | 'hop' | 'away' | 'rematch';

export interface LastMove {
  /** uid of whoever sent the move (for `away`, not the player it moved for). */
  by: string;
  kind: MoveKind;
  /** Seat the move was made for. */
  seat: number;
  /**
   * For `hop` and `away`: the squares the kitten went through, from first to
   * last, each as two digits ("0312" = from 3 to 12). Null otherwise.
   */
  path: string | null;
}

export interface GameState {
  version: number;
  config: Config;
  players: Player[];
  cells: string;
  phase: Phase;
  /** Seat on turn, or null when the game is over. */
  toAct: number | null;
  /** `players[toAct].uid`, or ANY_PLAYER. Denormalized for the database rules. */
  turnUid: string;
  /** Seat that moved first this game. Rotates on a rematch. */
  starter: number;
  /** 1 for the first game in a room, +1 per rematch. */
  gameNo: number;
  /** Turns taken this game (a turn skipped for want of a move counts). Seat on turn = (starter + turn) % players. */
  turn: number;
  lastMove: LastMove;
}

export type Move =
  | { kind: 'hop'; from: number; to: number }
  /** Another player moves for the absent player on turn (online only). */
  | { kind: 'away' }
  /** After the game: back to the baskets and go again, the next seat starting. */
  | { kind: 'rematch' };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };
