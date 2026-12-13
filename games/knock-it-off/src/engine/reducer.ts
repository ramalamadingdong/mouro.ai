/**
 * The rules of Knock It Off, as one pure reducer.
 *
 * `applyMove(state, move, uid)` never throws and never mutates. The sender's
 * uid is an argument, not part of the move, so a payload cannot lie about who
 * sent it. Every success path ends at `commit`, which bumps `version`,
 * re-derives `turnUid` and stamps `lastMove` — the three things the database
 * rules read.
 *
 * Rules: a table of things, all in the middle. On your turn you paw one thing
 * that nobody has pawed yet; it slides, and from then on it is yours. A thing
 * is worth more to its owner the closer it stands to an edge (1, 3, or 5 if
 * it is teetering; the vase counts double). Later paws may bump it — further
 * out, back in, or off. Whenever anything goes over the edge on your turn,
 * every OTHER player banks 3 points for it (6 for the vase). When every thing
 * has been pawed the round ends and what stands on the table is banked. Most
 * points after the last round wins (a tie is shared).
 *
 * All randomness is a seed inside the move that lays a table (`createGame`,
 * `next` and `rematch`), so every client lays the same one.
 */
import { clampSpeed, slide } from './physics';
import {
  MIN_SPEED,
  SMASH_POINTS,
  TABLE,
  anyLoose,
  decodeThings,
  encodeThings,
  kindOf,
  layTable,
  standing,
  type Thing,
} from './things';
import {
  ANY_PLAYER,
  LAPS_CHOICES,
  RULES,
  type ApplyResult,
  type GameState,
  type LastMove,
  type Move,
  type Player,
  type Seed,
} from './types';

export interface NewGame {
  players: { uid: string; name: string; isHuman: boolean }[];
  laps: number;
  seed: Seed;
  /** uid of whoever starts the game (the host online, the human offline). */
  by: string;
}

function cleanLaps(n: number): number {
  return (LAPS_CHOICES as readonly number[]).includes(n) ? n : LAPS_CHOICES[0];
}

function cleanName(name: string): string {
  return Array.from(name.trim() || 'Player')
    .slice(0, 24)
    .join('');
}

const NO_PAW = { thing: null, vx: 0, vy: 0, fell: 0 } as const;

/** A fresh game: a new table, nobody has any points, seat 0 paws first. */
export function createGame(options: NewGame): GameState {
  const players: Player[] = options.players.slice(0, RULES.MAX_PLAYERS).map((p) => ({
    uid: p.uid,
    name: cleanName(p.name),
    isHuman: p.isHuman,
    sitOut: false,
    score: 0,
  }));
  return {
    version: 1,
    config: { laps: cleanLaps(options.laps) },
    players,
    phase: 'playing',
    things: layTable(players.length, options.seed),
    before: '',
    round: 1,
    toAct: 0,
    turnUid: players[0]?.uid ?? ANY_PLAYER,
    starter: 0,
    gameNo: 1,
    lastMove: { by: options.by, kind: 'start', seat: 0, ...NO_PAW },
  };
}

/** The things on the table now. Never null for a state that has been through `normalize`. */
export const thingsOf = (state: Pick<GameState, 'things'>): Thing[] => decodeThings(state.things) ?? [];

/** Rounds in a whole game. */
export const roundsIn = (state: Pick<GameState, 'config' | 'players'>): number =>
  state.config.laps * state.players.length;

/** Each seat's points: what is banked, plus what stands on the table while the round is still on. */
export function totals(state: GameState): number[] {
  const live = state.phase === 'playing' ? standing(thingsOf(state), state.players.length) : null;
  return state.players.map((p, i) => p.score + (live ? live[i] : 0));
}

/** The seats with the most points once the game is over (more than one for a tie), else []. */
export function winners(state: GameState): number[] {
  if (state.phase !== 'gameover') return [];
  const s = totals(state);
  const best = Math.max(...s);
  return s.flatMap((v, i) => (v === best ? [i] : []));
}

/** May thing number `thing` be pawed now? */
export function canPaw(state: GameState, thing: number): boolean {
  if (state.phase !== 'playing' || !Number.isInteger(thing)) return false;
  const t = thingsOf(state)[thing];
  return t !== undefined && t.on && t.owner === null;
}

/**
 * The paw the table makes for a player who is away: the first loose thing,
 * nudged a third of the way to its nearest edge. Deterministic, so every
 * client that races to send it sends the same one, and never a risk.
 */
export function autoPaw(state: GameState): { thing: number; vx: number; vy: number } | null {
  const things = thingsOf(state);
  const thing = things.findIndex((t) => t.on && t.owner === null);
  if (thing < 0) return null;
  const t = things[thing];
  const gaps: [number, number, number][] = [
    [t.x, -1, 0],
    [TABLE.W - t.x, 1, 0],
    [t.y, 0, -1],
    [TABLE.H - t.y, 0, 1],
  ];
  gaps.sort((a, b) => a[0] - b[0]);
  const [gap, dx, dy] = gaps[0];
  const speed = Math.max(MIN_SPEED + 30, Math.round(Math.sqrt(2 * kindOf(t.kind).grip * (gap / 3))));
  return { thing, vx: dx * speed, vy: dy * speed };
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

function setSitOut(players: Player[], seat: number, away: boolean): Player[] {
  return players.map((p, i) => (i === seat ? { ...p, sitOut: away } : p));
}

/** The player on turn paws. Returns the new state and how many things fell. */
function paw(state: GameState, thing: number, vx: number, vy: number): { state: GameState; fell: number } {
  const seat = state.toAct as number;
  const n = state.players.length;
  const start = thingsOf(state);
  const done = slide(start, thing, vx, vy, false);
  const things = done.things.map((t, i) => (i === thing && t.on ? { ...t, owner: seat } : t));

  // Everything that went over the edge pays every other player.
  let smashed = 0;
  for (const i of done.fell) smashed += SMASH_POINTS * kindOf(start[i].kind).worth;
  let players = state.players.map((p, i) => (i === seat ? p : { ...p, score: p.score + smashed }));

  let phase = state.phase;
  let toAct: number | null = (seat + 1) % n;
  if (!anyLoose(things)) {
    const stand = standing(things, n);
    players = players.map((p, i) => ({ ...p, score: p.score + stand[i] }));
    phase = state.round >= roundsIn(state) ? 'gameover' : 'roundover';
    toAct = null;
  }
  return {
    state: { ...state, players, phase, toAct, things: encodeThings(things), before: state.things },
    fell: done.fell.length,
  };
}

/** Whole numbers, within what a paw can do. */
function cleanShot(vx: number, vy: number): [number, number] | null {
  if (!Number.isFinite(vx) || !Number.isFinite(vy)) return null;
  const [cx, cy] = clampSpeed(vx, vy);
  // Truncate (not round) so that a clamped paw can never come out over the limit.
  // `+ 0` turns -0 into 0: the two are different after a trip through JSON.
  const x = Math.trunc(cx) + 0;
  const y = Math.trunc(cy) + 0;
  return x * x + y * y < MIN_SPEED * MIN_SPEED ? null : [x, y];
}

export function applyMove(state: GameState, move: Move, uid: string): ApplyResult {
  const me = state.players.findIndex((p) => p.uid === uid);
  if (me < 0) return { ok: false, error: 'You are not playing in this game.' };
  if (move.kind === 'paw' && state.toAct !== me) return { ok: false, error: 'It is not your turn.' };

  switch (move.kind) {
    case 'paw': {
      if (state.phase !== 'playing') return { ok: false, error: 'The round is over.' };
      if (!canPaw(state, move.thing)) return { ok: false, error: 'Paw something nobody has pawed yet.' };
      const shot = cleanShot(move.vx, move.vy);
      if (!shot) return { ok: false, error: 'That was barely a touch. Pull back further.' };
      const mine = { ...state, players: setSitOut(state.players, me, false) };
      const done = paw(mine, move.thing, shot[0], shot[1]);
      return {
        ok: true,
        state: commit(done.state, uid, { kind: 'paw', seat: me, thing: move.thing, vx: shot[0], vy: shot[1], fell: done.fell }),
      };
    }

    case 'away': {
      // Who may act for an absent player is the database rules' call (they
      // can see presence; the engine cannot). The engine only refuses the
      // nonsensical case of moving "for" yourself.
      const seat = state.toAct;
      if (state.phase !== 'playing' || seat === null) return { ok: false, error: 'Nobody is on turn.' };
      if (seat === me) return { ok: false, error: 'It is your own turn.' };
      const auto = autoPaw(state);
      if (!auto) return { ok: false, error: 'There is nothing to paw.' };
      const done = paw({ ...state, players: setSitOut(state.players, seat, true) }, auto.thing, auto.vx, auto.vy);
      return {
        ok: true,
        state: commit(done.state, uid, { kind: 'away', seat, thing: auto.thing, vx: auto.vx, vy: auto.vy, fell: done.fell }),
      };
    }

    case 'next': {
      if (state.phase !== 'roundover') return { ok: false, error: 'This round is not over yet.' };
      if (!isSeed(move.seed)) return { ok: false, error: 'Bad seed.' };
      const n = state.players.length;
      const round = state.round + 1;
      // First paw moves one seat along every round.
      const first = (state.starter + round - 1) % n;
      const next: GameState = {
        ...state,
        phase: 'playing',
        things: layTable(n, move.seed),
        before: '',
        round,
        toAct: first,
      };
      return { ok: true, state: commit(next, uid, { kind: 'next', seat: first, ...NO_PAW }) };
    }

    case 'rematch': {
      if (state.phase !== 'gameover') return { ok: false, error: 'Finish this game first.' };
      if (!isSeed(move.seed)) return { ok: false, error: 'Bad seed.' };
      const n = state.players.length;
      // The next game is started by the seat after the one that started this one.
      const first = (state.starter + 1) % n;
      const next: GameState = {
        ...state,
        players: state.players.map((p) => ({ ...p, sitOut: false, score: 0 })),
        phase: 'playing',
        things: layTable(n, move.seed),
        before: '',
        round: 1,
        toAct: first,
        starter: first,
        gameNo: state.gameNo + 1,
      };
      return { ok: true, state: commit(next, uid, { kind: 'rematch', seat: first, ...NO_PAW }) };
    }

    default:
      return { ok: false, error: 'Unknown move.' };
  }
}

const isSeed = (v: unknown): v is Seed =>
  Array.isArray(v) && v.length > 0 && v.length <= 16 && v.every((x) => Number.isInteger(x));
