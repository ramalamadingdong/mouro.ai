/**
 * The game state, exactly as it is stored in `rooms/<code>/state` (online) and
 * in localStorage (against the cats). Every field here is mirrored by a clause
 * in `database.rules.json`; change them together (see RULES.md).
 *
 * The things on the table are one string, ten characters per thing (see
 * `things.ts`): its kind, who has pawed it, and where it is. One scalar on the
 * wire (a string cannot be holed or reordered like an array), and the rules
 * bound it with one regex.
 */

export const RULES = {
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 4,
} as const;

/** Game lengths offered: how many times each player gets to start a round. */
export const LAPS_CHOICES = [1, 2] as const;

/** Shown in `turnUid` when nobody is on turn (between rounds, and after the game). */
export const ANY_PLAYER = '*';

export interface Player {
  uid: string;
  name: string;
  isHuman: boolean;
  /** Set when the table had to paw for this player while they were away. Cleared by their own move. */
  sitOut: boolean;
  /** Points banked: finished rounds, plus everything other players have knocked off. */
  score: number;
}

export interface Config {
  /** Rounds played = laps × players, so everyone starts a round equally often. */
  laps: number;
}

/**
 * `playing` while a round is on; `roundover` once every thing has been pawed
 * (anyone may deal the next round); `gameover` after the last round.
 */
export type Phase = 'playing' | 'roundover' | 'gameover';

export type MoveKind = 'start' | 'paw' | 'away' | 'next' | 'rematch';

export interface LastMove {
  /** uid of whoever sent the move (for `away`, not the player it moved for). */
  by: string;
  kind: MoveKind;
  /** Seat the move was made for. */
  seat: number;
  /** The thing that was pawed (paw and away), else null. */
  thing: number | null;
  /** The velocity it was sent off with, table units per second. 0 when nothing was pawed. */
  vx: number;
  vy: number;
  /** How many things went over the edge. */
  fell: number;
}

export interface GameState {
  version: number;
  config: Config;
  players: Player[];
  phase: Phase;
  /** Every thing of this round, where it is now. */
  things: string;
  /** The table as it was before the last paw, so any client can replay it. `''` otherwise. */
  before: string;
  /** 1-based round number. */
  round: number;
  /** Seat on turn, or null between rounds and when the game is over. */
  toAct: number | null;
  /** `players[toAct].uid`, or ANY_PLAYER. Denormalized for the database rules. */
  turnUid: string;
  /** Seat that pawed first in the first round of this game. */
  starter: number;
  /** 1 for the first game in a room, +1 per rematch. */
  gameNo: number;
  lastMove: LastMove;
}

/** Randomness travels inside the move that uses it, so every client lays the same table. */
export type Seed = number[];

export type Move =
  /** Send thing number `thing` off with this velocity (table units per second). */
  | { kind: 'paw'; thing: number; vx: number; vy: number }
  /** Another player paws for the absent player on turn (online only). */
  | { kind: 'away' }
  /** Between rounds: lay the next table. */
  | { kind: 'next'; seed: Seed }
  /** After the game: start again. */
  | { kind: 'rematch'; seed: Seed };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };
