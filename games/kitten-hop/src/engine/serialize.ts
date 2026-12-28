/**
 * `normalize(raw)` turns whatever came off the wire or out of localStorage
 * into a GameState, or null if it is not one. ALWAYS run a state through it
 * before use.
 *
 * It is also the only cheat detection there is (the server checks who may
 * write, never what). Kittens are never captured, so every family must still
 * have exactly its starting number on the rug; the seat on turn must follow
 * from the starter and the turn count; a game over must have a filled bed or
 * have run out of rounds, and a game still going must have neither. A state
 * that breaks any of that is refused.
 */
import { decodePath } from './rug';
import { settle } from './reducer';
import {
  ANY_PLAYER,
  EMPTY,
  RULES,
  SIZE_CHOICES,
  kittensFor,
  roundsFor,
  type GameState,
  type LastMove,
  type MoveKind,
  type Player,
} from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const KINDS: readonly MoveKind[] = ['start', 'hop', 'away', 'rematch'];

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
  const { uid, name, isHuman, sitOut } = v;
  if (typeof uid !== 'string' || uid.length === 0 || typeof name !== 'string' || typeof isHuman !== 'boolean') {
    return null;
  }
  return { uid, name, isHuman, sitOut: sitOut === true };
}

export function normalize(raw: unknown): GameState | null {
  if (!isObj(raw)) return null;
  const { version, config, cells, phase, starter, gameNo, turn, lastMove } = raw;
  if (!isInt(version) || version < 1 || !isObj(config)) return null;
  const size = config.size;
  if (!isInt(size) || !(SIZE_CHOICES as readonly number[]).includes(size)) return null;

  const list = asList(raw.players);
  if (!list || list.length < 1 || list.length > RULES.MAX_PLAYERS) return null;
  const players: Player[] = [];
  for (const p of list) {
    const ok = player(p);
    if (!ok) return null;
    players.push(ok);
  }
  const n = players.length;

  if (typeof cells !== 'string' || cells.length !== size * size) return null;
  if (!new RegExp(`^[.0-${n - 1}]*$`).test(cells)) return null;
  if (!isInt(starter) || starter < 0 || starter >= n) return null;
  if (!isInt(gameNo) || gameNo < 1) return null;
  if (!isInt(turn) || turn < 0 || turn > roundsFor(size) * n) return null;

  // Nobody is ever captured: every family still has all its kittens.
  const counts = players.map(() => 0);
  for (const ch of cells) if (ch !== EMPTY) counts[Number(ch)] += 1;
  const each = kittensFor(size, n);
  if (counts.some((c) => c !== each)) return null;

  if (!isObj(lastMove)) return null;
  const kind = lastMove.kind as MoveKind;
  const by = lastMove.by;
  const seat = lastMove.seat;
  if (typeof by !== 'string' || !KINDS.includes(kind) || !isInt(seat) || seat < 0 || seat >= n) return null;
  let path: string | null = null;
  if (kind === 'hop' || kind === 'away') {
    const p = lastMove.path;
    if (typeof p !== 'string' || !/^([0-9]{2})+$/.test(p) || p.length < 4 || p.length > RULES.MAX_PATH * 2) return null;
    const squares = decodePath(p);
    if (squares.some((c) => c >= cells.length)) return null;
    if (cells[squares[squares.length - 1]] !== String(seat)) return null;
    path = p;
  }
  const move: LastMove = { by, kind, seat, path };

  // Settling a settled state changes nothing: so the phase and turn must agree with it.
  const settled = settle(cells, size, n, starter, turn);
  if (settled.turn !== turn) return null;
  const over = settled.over;
  if (phase !== (over ? 'gameover' : 'playing')) return null;

  const toAct = raw.toAct ?? null;
  if (over) {
    if (toAct !== null) return null;
  } else if (toAct !== (starter + turn) % n) {
    return null;
  }

  return {
    version,
    config: { size },
    players,
    cells,
    phase: over ? 'gameover' : 'playing',
    toAct: toAct as number | null,
    turnUid: toAct === null ? ANY_PLAYER : players[toAct as number].uid,
    starter,
    gameNo,
    turn,
    lastMove: move,
  };
}
