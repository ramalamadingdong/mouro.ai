/**
 * The game state, exactly as it is stored in `rooms/<code>/state` (online) and
 * in localStorage (against the cats). Every field here is mirrored by a clause
 * in `database.rules.json`; change them together (see RULES.md).
 *
 * A roll of two dice is a two-character string, the higher die first: `65`,
 * `33`, `21`. That is one scalar on the wire, and the rules bound it with one
 * regex. `dice.ts` holds the ranking.
 */

export const RULES = {
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 4,
  /** Lives each cat starts a game with; the rules file bounds it the same way. */
  MIN_LIVES: 1,
  MAX_LIVES: 9,
} as const;

/** Game lengths offered in the UI, in lives. */
export const LIVES_CHOICES = [3, 6, 9] as const;

/** Shown in `turnUid` when nobody is on turn (the game is over). */
export const ANY_PLAYER = '*';

/** A roll: two digits 1–6, the higher first (`21` is the Cat's Whiskers). */
export type Roll = string;

export interface Player {
  uid: string;
  name: string;
  isHuman: boolean;
  /** Set when the table had to move for this player while they were away. Cleared by their own move. */
  sitOut: boolean;
  /** Lives left; at 0 the cat is out of the game. */
  lives: number;
}

export interface Config {
  /** Lives each player starts with. */
  lives: number;
}

/**
 * `roll`: a round is starting and the player on turn must shake the cup.
 * `claim`: the player on turn has peeked under the cup and must say what is
 * there (truly or not) — more than the claim before, if there was one.
 * `respond`: the player on turn must believe the claim (and shake again) or
 * lift the cup. `gameover`: one cat has lives left.
 */
export type Phase = 'roll' | 'claim' | 'respond' | 'gameover';

export type MoveKind = 'start' | 'roll' | 'claim' | 'believe' | 'doubt' | 'yield' | 'away' | 'rematch';

export interface LastMove {
  /** uid of whoever sent the move (for `away`, not the player it moved for). */
  by: string;
  kind: MoveKind;
  /** Seat the move was made for. */
  seat: number;
  /** The roll claimed, for `claim` (and an `away` that claimed). */
  value: Roll | null;
}

/** How the last round ended. Stays on the table until the next round ends. */
export interface Reveal {
  /** `doubt`: the cup was lifted. `yield`: the Cat's Whiskers was let stand. */
  kind: 'doubt' | 'yield';
  /** What was under the cup (null for a yield: the cup is never lifted). */
  cup: Roll | null;
  claim: Roll;
  /** Seat that made the claim. */
  claimer: number;
  /** Seat that lifted the cup or let it stand. */
  by: number;
  /** Seat that lost lives. */
  loser: number;
  /** Lives lost: 2 when the Whiskers was claimed truly and doubted, else 1. */
  lost: number;
}

export interface GameState {
  version: number;
  config: Config;
  players: Player[];
  phase: Phase;
  /** Under the cup right now (claim and respond), else null. */
  cup: Roll | null;
  /** The claim to beat (claim, after a believe) or to judge (respond), else null. */
  claim: Roll | null;
  /** Seat that made `claim`. */
  claimBy: number | null;
  /** This round's claims so far, as seat digit + roll, run together: `065121`. */
  said: string;
  /** Seat on turn, or null when the game is over. */
  toAct: number | null;
  /** `players[toAct].uid`, or ANY_PLAYER. Denormalized for the database rules. */
  turnUid: string;
  /** Seat that shook first in this game. */
  starter: number;
  /** 1 for the first round of a game. */
  round: number;
  /** 1 for the first game in a room, +1 per rematch. */
  gameNo: number;
  reveal: Reveal | null;
  lastMove: LastMove;
}

/** Randomness travels inside the move that uses it, so every client computes the same dice. */
export type Seed = number[];

export type Move =
  /** Shake the cup to start a round. */
  | { kind: 'roll'; seed: Seed }
  /** Say what is under your cup. Must beat the claim before it. */
  | { kind: 'claim'; value: Roll }
  /** Take the cup on trust and shake it again; you must then beat the claim. */
  | { kind: 'believe'; seed: Seed }
  /** Lift the cup. */
  | { kind: 'doubt' }
  /** Let a claimed Cat's Whiskers stand and lose one life without lifting. */
  | { kind: 'yield' }
  /** Another player takes the turn for the absent player on turn (online only). */
  | { kind: 'away'; seed: Seed }
  /** After the game: everyone's lives back, and start again. */
  | { kind: 'rematch' };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };
