/**
 * `normalize(raw)` turns whatever came off the wire or out of localStorage
 * into a GameState, or null if it is not one. ALWAYS run a state through it
 * before use.
 *
 * It is also the only cheat detection there is (the server checks who may
 * write, never what): every roll must be a real roll; this round's claims
 * must climb; the claim on the table must be the last one said, by the seat
 * recorded; the phase must agree with what is on the table; lives must be
 * within the game's; and a finished game must have exactly one cat left.
 *
 * Realtime storage drops null fields and empty strings entirely, so a missing
 * `cup`, `claim`, `claimBy`, `said` or `reveal` reads as empty.
 */
import { isRoll, rankOf, saidList } from './dice';
import {
  ANY_PLAYER,
  RULES,
  type GameState,
  type LastMove,
  type MoveKind,
  type Phase,
  type Player,
  type Reveal,
  type Roll,
} from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const KINDS: readonly MoveKind[] = ['start', 'roll', 'claim', 'believe', 'doubt', 'yield', 'away', 'rematch'];
const PHASES: readonly Phase[] = ['roll', 'claim', 'respond', 'gameover'];
const SAID_RE = /^([0-3](21|11|22|33|44|55|66|3[12]|4[1-3]|5[1-4]|6[1-5]))*$/;

/** Array, or the integer-keyed object a holed array becomes on the wire. */
function asList(v: unknown): unknown[] | null {
  if (Array.isArray(v)) return v;
  if (!isObj(v)) return null;
  const out: unknown[] = [];
  for (let i = 0; i in v; i++) out.push(v[i]);
  return out.length === Object.keys(v).length ? out : null;
}

const optRoll = (v: unknown): Roll | null | false => (v === undefined || v === null ? null : isRoll(v) ? v : false);
const optSeat = (v: unknown, n: number): number | null | false =>
  v === undefined || v === null ? null : isInt(v) && v >= 0 && v < n ? v : false;

function player(v: unknown, max: number): Player | null {
  if (!isObj(v)) return null;
  const { uid, name, isHuman, sitOut, lives } = v;
  if (typeof uid !== 'string' || uid.length === 0 || typeof name !== 'string' || typeof isHuman !== 'boolean') {
    return null;
  }
  if (!isInt(lives) || lives < 0 || lives > max) return null;
  return { uid, name, isHuman, sitOut: sitOut === true, lives };
}

function reveal(v: unknown, n: number): Reveal | null | false {
  if (v === undefined || v === null) return null;
  if (!isObj(v)) return false;
  const kind = v.kind;
  if (kind !== 'doubt' && kind !== 'yield') return false;
  const cup = optRoll(v.cup);
  const claim = optRoll(v.claim);
  if (cup === false || claim === false || claim === null) return false;
  if ((kind === 'doubt') !== (cup !== null)) return false;
  const claimer = optSeat(v.claimer, n);
  const by = optSeat(v.by, n);
  const loser = optSeat(v.loser, n);
  if (claimer === false || claimer === null || by === false || by === null || loser === false || loser === null) {
    return false;
  }
  if (loser !== claimer && loser !== by) return false;
  const lost = v.lost;
  if (lost !== 1 && lost !== 2) return false;
  return { kind, cup, claim, claimer, by, loser, lost };
}

export function normalize(raw: unknown): GameState | null {
  if (!isObj(raw)) return null;
  const { version, config, phase, starter, round, gameNo, lastMove } = raw;
  if (!isInt(version) || version < 1 || !isObj(config)) return null;
  const lives = config.lives;
  if (!isInt(lives) || lives < RULES.MIN_LIVES || lives > RULES.MAX_LIVES) return null;

  const list = asList(raw.players);
  if (!list || list.length < 1 || list.length > RULES.MAX_PLAYERS) return null;
  const players: Player[] = [];
  for (const p of list) {
    const ok = player(p, lives);
    if (!ok) return null;
    players.push(ok);
  }
  const n = players.length;
  const left = players.filter((p) => p.lives > 0).length;

  if (!PHASES.includes(phase as Phase)) return null;
  if (!isInt(starter) || starter < 0 || starter >= n) return null;
  if (!isInt(round) || round < 1 || !isInt(gameNo) || gameNo < 1) return null;

  const cup = optRoll(raw.cup);
  const claim = optRoll(raw.claim);
  const claimBy = optSeat(raw.claimBy, n);
  if (cup === false || claim === false || claimBy === false) return null;
  if ((claim === null) !== (claimBy === null)) return null;

  const said = raw.said === undefined || raw.said === null ? '' : raw.said;
  if (typeof said !== 'string' || said.length > 63 || !SAID_RE.test(said)) return null;
  const claims = saidList(said);
  for (let i = 0; i < claims.length; i++) {
    if (claims[i].seat >= n) return null;
    if (i > 0 && rankOf(claims[i].roll) <= rankOf(claims[i - 1].roll)) return null;
  }
  const last = claims.at(-1);
  if (claim === null ? claims.length > 0 : !last || last.roll !== claim || last.seat !== claimBy) return null;

  const toAct = raw.toAct ?? null;
  if (phase === 'gameover') {
    if (toAct !== null || left !== 1 || cup !== null || claim !== null) return null;
  } else {
    if (left < 2) return null;
    if (!isInt(toAct) || toAct < 0 || toAct >= n || players[toAct].lives === 0) return null;
    if (phase === 'roll' && (cup !== null || claim !== null)) return null;
    if (phase === 'claim' && cup === null) return null;
    if (phase === 'respond' && (cup === null || claim === null)) return null;
    if (claimBy !== null && claimBy === toAct) return null;
  }

  const rev = reveal(raw.reveal, n);
  if (rev === false) return null;

  if (!isObj(lastMove)) return null;
  const kind = lastMove.kind as MoveKind;
  const by = lastMove.by;
  const seat = lastMove.seat;
  if (typeof by !== 'string' || !KINDS.includes(kind) || !isInt(seat) || seat < 0 || seat >= n) return null;
  const value = isRoll(lastMove.value) ? lastMove.value : null;
  const move: LastMove = { by, kind, seat, value };

  return {
    version,
    config: { lives },
    players,
    phase: phase as Phase,
    cup,
    claim,
    claimBy,
    said,
    toAct: toAct as number | null,
    turnUid: toAct === null ? ANY_PLAYER : players[toAct as number].uid,
    starter,
    round,
    gameNo,
    reveal: rev,
    lastMove: move,
  };
}
