/**
 * `normalize(raw)` turns whatever came off the wire or out of localStorage
 * into a GameState, or null if it is not one. ALWAYS run a state through it
 * before use.
 *
 * It checks shape and consistency (the server checks who may write, never
 * what): the table must be a table of the right size for the players, owners
 * must be seats, and the phase must agree with what is left to paw. It does
 * not replay the last paw to check where things landed; see the trust model
 * in AGENTS.md.
 *
 * Realtime storage drops null fields and empty strings entirely, so a missing
 * `before`, `toAct` or `lastMove.thing` reads as empty.
 */
import { MAX_SPEED, anyLoose, decodeThings, thingCount } from './things';
import { ANY_PLAYER, LAPS_CHOICES, RULES, type GameState, type LastMove, type MoveKind, type Phase, type Player } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const KINDS: readonly MoveKind[] = ['start', 'paw', 'away', 'next', 'rematch'];
const PHASES: readonly Phase[] = ['playing', 'roundover', 'gameover'];

/** Array, or the integer-keyed object a holed array becomes on the wire. */
function asList(v: unknown): unknown[] | null {
  if (Array.isArray(v)) return v;
  if (!isObj(v)) return null;
  const out: unknown[] = [];
  for (let i = 0; i in v; i++) out.push(v[i]);
  return out.length === Object.keys(v).length ? out : null;
}

function player(v: unknown): Player | null {
  if (!isObj(v)) return null;
  const { uid, name, isHuman, sitOut, score } = v;
  if (typeof uid !== 'string' || uid.length === 0 || typeof name !== 'string' || typeof isHuman !== 'boolean') {
    return null;
  }
  if (!isInt(score) || score < 0 || score > 100000) return null;
  return { uid, name, isHuman, sitOut: sitOut === true, score };
}

export function normalize(raw: unknown): GameState | null {
  if (!isObj(raw)) return null;
  const { version, config, phase, starter, gameNo, lastMove, things, round } = raw;
  if (!isInt(version) || version < 1 || !isObj(config)) return null;
  const laps = config.laps;
  if (!isInt(laps) || !(LAPS_CHOICES as readonly number[]).includes(laps)) return null;

  const list = asList(raw.players);
  if (!list || list.length < 1 || list.length > RULES.MAX_PLAYERS) return null;
  const players: Player[] = [];
  for (const p of list) {
    const ok = player(p);
    if (!ok) return null;
    players.push(ok);
  }
  const n = players.length;

  if (!PHASES.includes(phase as Phase)) return null;
  if (!isInt(starter) || starter < 0 || starter >= n) return null;
  if (!isInt(gameNo) || gameNo < 1) return null;
  if (!isInt(round) || round < 1 || round > laps * n) return null;

  if (typeof things !== 'string') return null;
  const table = decodeThings(things);
  if (!table || table.length !== thingCount(n)) return null;
  if (table.some((t) => t.owner !== null && t.owner >= n)) return null;

  const before = raw.before ?? '';
  if (typeof before !== 'string') return null;
  if (before) {
    const was = decodeThings(before);
    if (!was || was.length !== table.length || was.some((t, i) => t.kind !== table[i].kind)) return null;
  }

  const toAct = raw.toAct ?? null;
  const loose = anyLoose(table);
  if (phase === 'playing') {
    if (!loose) return null;
    if (!isInt(toAct) || toAct < 0 || toAct >= n) return null;
  } else {
    if (loose || toAct !== null) return null;
    if ((phase === 'gameover') !== (round === laps * n)) return null;
  }

  if (!isObj(lastMove)) return null;
  const kind = lastMove.kind as MoveKind;
  const by = lastMove.by;
  const seat = lastMove.seat;
  if (typeof by !== 'string' || !KINDS.includes(kind) || !isInt(seat) || seat < 0 || seat >= n) return null;
  const pawed = kind === 'paw' || kind === 'away';
  const thing = pawed && isInt(lastMove.thing) && lastMove.thing >= 0 && lastMove.thing < table.length ? lastMove.thing : null;
  const speed = (v: unknown) => (pawed && isInt(v) && Math.abs(v) <= MAX_SPEED ? v : 0);
  // A paw that cannot be replayed is shown without the slide rather than refused.
  const replayable = thing !== null && before !== '';
  const move: LastMove = {
    by,
    kind,
    seat,
    thing,
    vx: speed(lastMove.vx),
    vy: speed(lastMove.vy),
    fell: isInt(lastMove.fell) && lastMove.fell >= 0 && lastMove.fell <= table.length ? lastMove.fell : 0,
  };

  return {
    version,
    config: { laps },
    players,
    phase: phase as Phase,
    things,
    before: replayable ? before : '',
    round,
    toAct: toAct as number | null,
    turnUid: toAct === null ? ANY_PLAYER : players[toAct as number].uid,
    starter,
    gameNo,
    lastMove: move,
  };
}
