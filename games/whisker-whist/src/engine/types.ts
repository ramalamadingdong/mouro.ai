/**
 * The game state, exactly as it is stored in `rooms/<code>/state` (online) and
 * in localStorage (against a cat). Every field here is mirrored by a clause
 * in `database.rules.json`; change them together (see RULES.md).
 *
 * Cards are two characters: a suit letter and a rank letter (`fA`, `y8`,
 * `bT`). A hand, the stock, the trick and the played cards are each ONE
 * STRING of cards run together. A string is one scalar on the wire — it
 * cannot be holed or reordered by the realtime database the way an array can,
 * and the rules can bound it with a single regex.
 */

export const RULES = {
  PLAYERS: 2,
  /** The lobby and joinRoom() read these: German whist is for exactly two. */
  MIN_PLAYERS: 2,
  MAX_PLAYERS: 2,
  /** Cards dealt to each player. The other 26 are the stock. */
  HAND: 13,
  /** Tricks in a hand: 13 to draw for, then 13 that count. */
  TRICKS: 26,
  /** Points a player needs to win the game; the rules file bounds it the same way. */
  MIN_TARGET: 1,
  MAX_TARGET: 50,
} as const;

/** Game lengths offered in the UI, in points. 1 = a single hand. */
export const TARGET_CHOICES = [1, 5, 10] as const;

/**
 * The four suits. `f` fish, `y` yarn, `m` mice, `b` bells. The order is the
 * order a hand is sorted in on screen.
 */
export const SUITS = ['f', 'y', 'm', 'b'] as const;
export type Suit = (typeof SUITS)[number];

/** Two low to ace high: the order cards win tricks in. `T` is the ten, so every card stays two characters. */
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'] as const;
export type Rank = (typeof RANKS)[number];

/** Shown in `turnUid` when nobody is on turn (between hands, or the game is over). */
export const ANY_PLAYER = '*';

export interface Player {
  uid: string;
  name: string;
  isHuman: boolean;
  /** Set when the table had to play for this player while they were away. Cleared by their own move. */
  sitOut: boolean;
  /** The cards in this player's paws. */
  hand: string;
  /**
   * The cards in `hand` that everyone saw this player take: the face-up
   * stock cards they won a trick for. Public knowledge, so the screen shows
   * them and the cats may use them.
   */
  shown: string;
  /** Tricks won this hand among the thirteen that count. */
  tricks: number;
  /** Points won so far this game. */
  score: number;
}

export interface Config {
  /** Points needed to win the game. */
  target: number;
}

/**
 * `playing`: a hand is under way. `handover`: all 26 tricks are played and
 * the next hand waits for a `deal`. `gameover`: someone reached the target;
 * a `rematch` starts again from nought.
 */
export type Phase = 'playing' | 'handover' | 'gameover';

export type MoveKind = 'start' | 'play' | 'away' | 'deal' | 'rematch';

export interface LastMove {
  /** uid of whoever sent the move (for `away`, not the player it moved for). */
  by: string;
  kind: MoveKind;
  /** Seat the move was made for. */
  seat: number;
  /** The card played, for `play` and `away`. */
  card: string | null;
  /** When that card finished a trick for the stock: the face-up card its winner took. */
  took: string | null;
}

export interface GameState {
  version: number;
  config: Config;
  players: Player[];
  /**
   * Cards still to be won, top first. While it is not empty its first card
   * lies face up: the prize for the next trick.
   */
  stock: string;
  /** Cards of finished tricks, two by two, oldest first (leader's card first in each). */
  played: string;
  /** The trick on the table: empty, or the leader's card. */
  trick: string;
  /** Trumps for this hand: the suit of the first card turned up. */
  trump: Suit;
  /** Seat that leads (or led) the trick on the table. */
  leader: number;
  phase: Phase;
  /** Seat on turn, or null between hands and when the game is over. */
  toAct: number | null;
  /** `players[toAct].uid`, or ANY_PLAYER. Denormalized for the database rules. */
  turnUid: string;
  /** Seat that led the first trick of this hand. Changes every hand. */
  starter: number;
  /** 1 for the first hand of a game. */
  round: number;
  /** 1 for the first game in a room, +1 per rematch. */
  gameNo: number;
  lastMove: LastMove;
}

/** Randomness travels inside the move that uses it, so every client computes the same deck. */
export type Seed = number[];

export type Move =
  /** Play a card from your hand to the trick. */
  | { kind: 'play'; card: string }
  /** Another player plays for the absent player on turn (online only). */
  | { kind: 'away' }
  /** After a hand: shuffle and deal the next one. */
  | { kind: 'deal'; seed: Seed }
  /** After the game: scores back to nought and deal again. */
  | { kind: 'rematch'; seed: Seed };

export type ApplyResult = { ok: true; state: GameState } | { ok: false; error: string };
