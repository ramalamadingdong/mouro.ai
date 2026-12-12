/**
 * The rules of Tall Tails (the old two-dice bluffing game, with cats), as one
 * pure reducer.
 *
 * `applyMove(state, move, uid)` never throws and never mutates. The sender's
 * uid is an argument, not part of the move, so a payload cannot lie about who
 * sent it. Every success path ends at `commit`, which bumps `version`,
 * re-derives `turnUid` and stamps `lastMove` — the three things the database
 * rules read.
 *
 * Rules: the cat on turn shakes two dice under a cup, peeks, and says what is
 * there — truly or not — and it must beat what was said before it this round.
 * The next cat either believes it (and shakes the cup again, and must then
 * say something higher still) or lifts the cup. If the dice show at least
 * what was said, the one who lifted loses a life; if not, the teller of the
 * tall tale does. A claimed Cat's Whiskers (2-1, the best roll) cannot be
 * believed: lift the cup, and lose two lives if it really is there, or let it
 * stand and lose one. Whoever lost starts the next round. The last cat with
 * lives left wins.
 *
 * All randomness is a seed inside the move that throws the dice (`roll`,
 * `believe`, `away`), so every client computes the same dice.
 */
import { WHISKERS, beats, isRoll, nextAbove, rankOf, rollOf } from './dice';
import { makeRng } from './rng';
import {
  ANY_PLAYER,
  RULES,
  type ApplyResult,
  type GameState,
  type LastMove,
  type Move,
  type Player,
  type Reveal,
  type Roll,
  type Seed,
} from './types';

export interface NewGame {
  players: { uid: string; name: string; isHuman: boolean }[];
  lives: number;
  /** uid of whoever starts the game (the host online, the human offline). */
  by: string;
}

function clampLives(n: number): number {
  return Math.min(RULES.MAX_LIVES, Math.max(RULES.MIN_LIVES, Math.round(n)));
}

function cleanName(name: string): string {
  return Array.from(name.trim() || 'Player')
    .slice(0, 24)
    .join('');
}

/** A fresh game: everyone at full lives, seat 0 to shake first. */
export function createGame(options: NewGame): GameState {
  const lives = clampLives(options.lives);
  const players: Player[] = options.players.slice(0, RULES.MAX_PLAYERS).map((p) => ({
    uid: p.uid,
    name: cleanName(p.name),
    isHuman: p.isHuman,
    sitOut: false,
    lives,
  }));
  return {
    version: 1,
    config: { lives },
    players,
    phase: 'roll',
    cup: null,
    claim: null,
    claimBy: null,
    said: '',
    toAct: 0,
    turnUid: players[0]?.uid ?? ANY_PLAYER,
    starter: 0,
    round: 1,
    gameNo: 1,
    reveal: null,
    lastMove: { by: options.by, kind: 'start', seat: 0, value: null },
  };
}

/** Throw two dice from a seed. */
export function throwDice(seed: Seed): Roll {
  const rng = makeRng(seed);
  const d1 = 1 + Math.floor(rng() * 6);
  const d2 = 1 + Math.floor(rng() * 6);
  return rollOf(Math.min(6, d1), Math.min(6, d2));
}

/** Seats still in the game, in seat order. */
export function alive(state: GameState): number[] {
  return state.players.flatMap((p, i) => (p.lives > 0 ? [i] : []));
}

/** The next seat after `seat` that still has lives (may be `seat` itself if it is the only one). */
export function nextAlive(players: Player[], seat: number): number {
  const n = players.length;
  for (let step = 1; step <= n; step++) {
    const s = (seat + step) % n;
    if (players[s].lives > 0) return s;
  }
  return seat;
}

/** Was the claim on the table true (the cup shows at least as much)? */
export function claimHolds(cup: Roll, claim: Roll): boolean {
  return rankOf(cup) >= rankOf(claim);
}

/** May the player on turn believe the claim? Never a claimed Whiskers. */
export function canBelieve(state: GameState): boolean {
  return state.phase === 'respond' && state.claim !== WHISKERS;
}

/** May the player on turn let the claim stand? Only a claimed Whiskers. */
export function canYield(state: GameState): boolean {
  return state.phase === 'respond' && state.claim === WHISKERS;
}

/** The game's winner, or null while it is being played. */
export function gameWinner(state: GameState): number | null {
  if (state.phase !== 'gameover') return null;
  const left = alive(state);
  return left.length === 1 ? left[0] : null;
}

/**
 * What the table says for a player who is away: the truth if it beats the
 * claim before, else the smallest claim that does. Deterministic, so every
 * client that races to send it says the same.
 */
export function autoClaim(state: GameState): Roll {
  const cup = state.cup as Roll;
  if (beats(cup, state.claim)) return cup;
  return nextAbove(state.claim) ?? WHISKERS;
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

/** The player on turn says `value` about the cup. */
function claim(state: GameState, value: Roll): GameState | string {
  const seat = state.toAct as number;
  if (!isRoll(value)) return 'That is not a roll of two dice.';
  if (!beats(value, state.claim)) return 'You must say more than the claim before.';
  return {
    ...state,
    phase: 'respond',
    claim: value,
    claimBy: seat,
    said: state.said + String(seat) + value,
    toAct: nextAlive(state.players, seat),
  };
}

/** The round is over: take the lives, and start the next round with whoever lost. */
function settle(state: GameState, reveal: Reveal): GameState {
  const players = state.players.map((p, i) =>
    i === reveal.loser ? { ...p, lives: Math.max(0, p.lives - reveal.lost) } : p,
  );
  const base: GameState = {
    ...state,
    players,
    cup: null,
    claim: null,
    claimBy: null,
    said: '',
    reveal,
  };
  const left = players.filter((p) => p.lives > 0).length;
  if (left <= 1) return { ...base, phase: 'gameover', toAct: null };
  const first = players[reveal.loser].lives > 0 ? reveal.loser : nextAlive(players, reveal.loser);
  return { ...base, phase: 'roll', toAct: first, round: state.round + 1 };
}

/** The player on turn lifts the cup. */
function doubt(state: GameState): GameState {
  const by = state.toAct as number;
  const cup = state.cup as Roll;
  const said = state.claim as Roll;
  const claimer = state.claimBy as number;
  const holds = claimHolds(cup, said);
  return settle(state, {
    kind: 'doubt',
    cup,
    claim: said,
    claimer,
    by,
    loser: holds ? by : claimer,
    lost: holds && said === WHISKERS ? 2 : 1,
  });
}

const isSeed = (v: unknown): v is Seed =>
  Array.isArray(v) && v.length > 0 && v.length <= 16 && v.every((x) => Number.isInteger(x));

export function applyMove(state: GameState, move: Move, uid: string): ApplyResult {
  const me = state.players.findIndex((p) => p.uid === uid);
  if (me < 0) return { ok: false, error: 'You are not playing in this game.' };
  if (move.kind !== 'away' && move.kind !== 'rematch' && state.toAct !== me) {
    return { ok: false, error: 'It is not your turn.' };
  }
  const mine = (s: GameState) => ({ ...s, players: setSitOut(s.players, me, false) });

  switch (move.kind) {
    case 'roll': {
      if (state.phase !== 'roll') return { ok: false, error: 'The cup has already been shaken.' };
      if (!isSeed(move.seed)) return { ok: false, error: 'Bad seed.' };
      const next: GameState = { ...state, phase: 'claim', cup: throwDice(move.seed) };
      return { ok: true, state: commit(mine(next), uid, { kind: 'roll', seat: me, value: null }) };
    }

    case 'claim': {
      if (state.phase !== 'claim') return { ok: false, error: 'Shake the cup first.' };
      const next = claim(state, move.value);
      if (typeof next === 'string') return { ok: false, error: next };
      return { ok: true, state: commit(mine(next), uid, { kind: 'claim', seat: me, value: move.value }) };
    }

    case 'believe': {
      if (state.phase !== 'respond') return { ok: false, error: 'There is nothing to believe yet.' };
      if (!canBelieve(state)) return { ok: false, error: 'Nobody can beat the Cat’s Whiskers. Lift the cup, or let it stand.' };
      if (!isSeed(move.seed)) return { ok: false, error: 'Bad seed.' };
      const next: GameState = { ...state, phase: 'claim', cup: throwDice(move.seed) };
      return { ok: true, state: commit(mine(next), uid, { kind: 'believe', seat: me, value: null }) };
    }

    case 'doubt': {
      if (state.phase !== 'respond') return { ok: false, error: 'There is no claim to doubt.' };
      return { ok: true, state: commit(doubt(mine(state)), uid, { kind: 'doubt', seat: me, value: null }) };
    }

    case 'yield': {
      if (!canYield(state)) return { ok: false, error: 'Only the Cat’s Whiskers can be let stand.' };
      const s = mine(state);
      const next = settle(s, {
        kind: 'yield',
        cup: null,
        claim: s.claim as Roll,
        claimer: s.claimBy as number,
        by: me,
        loser: me,
        lost: 1,
      });
      return { ok: true, state: commit(next, uid, { kind: 'yield', seat: me, value: null }) };
    }

    case 'away': {
      // Who may act for an absent player is the database rules' call (they
      // can see presence; the engine cannot). The engine only refuses the
      // nonsensical case of moving "for" yourself.
      const seat = state.toAct;
      if (state.phase === 'gameover' || seat === null) return { ok: false, error: 'The game is over.' };
      if (seat === me) return { ok: false, error: 'It is your own turn.' };
      if (!isSeed(move.seed)) return { ok: false, error: 'Bad seed.' };
      // The whole turn: shake (if the round is starting) and say, or lift the cup.
      let after: GameState;
      let value: Roll | null = null;
      if (state.phase === 'respond') {
        after = doubt(state);
      } else {
        const shaken: GameState = state.phase === 'roll' ? { ...state, phase: 'claim', cup: throwDice(move.seed) } : state;
        value = autoClaim(shaken);
        const said = claim(shaken, value);
        if (typeof said === 'string') return { ok: false, error: said };
        after = said;
      }
      return {
        ok: true,
        state: commit({ ...after, players: setSitOut(after.players, seat, true) }, uid, { kind: 'away', seat, value }),
      };
    }

    case 'rematch': {
      if (state.phase !== 'gameover') return { ok: false, error: 'Finish this game first.' };
      // The next game is started by the seat after the one that started this one.
      const first = (state.starter + 1) % state.players.length;
      const players = state.players.map((p) => ({ ...p, sitOut: false, lives: state.config.lives }));
      const next: GameState = {
        ...state,
        players,
        phase: 'roll',
        cup: null,
        claim: null,
        claimBy: null,
        said: '',
        toAct: first,
        starter: first,
        round: 1,
        gameNo: state.gameNo + 1,
        reveal: null,
      };
      return { ok: true, state: commit(next, uid, { kind: 'rematch', seat: first, value: null }) };
    }

    default:
      return { ok: false, error: 'Unknown move.' };
  }
}
