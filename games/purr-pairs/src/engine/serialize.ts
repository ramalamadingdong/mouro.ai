/**
 * `normalize(raw)` turns whatever came off the wire or out of localStorage
 * into a GameState, or null if it is not one. ALWAYS run a state through it
 * before use.
 *
 * It is also the only cheat detection there is (the server checks who may
 * write, never what): the deck must hold each of the table's pictures exactly
 * twice; a taken card's partner must be taken by the same seat; every taken
 * or face-up card must have been seen; a miss must be two different pictures;
 * and the phase must agree with the cards left.
 *
 * Realtime storage drops null fields and empty strings entirely, so a missing
 * `up`, `miss` or `lastMove.card` reads as empty.
 */
import { PICTURES } from './cards';
import { ANY_PLAYER, PAIRS_CHOICES, RULES, type GameState, type LastMove, type MoveKind, type Phase, type Player } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const KINDS: readonly MoveKind[] = ['start', 'flip', 'away', 'rematch'];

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

/** Checks the three card strings against each other. */
function cardsOk(deck: string, taken: string, seen: string, pairs: number, n: number): boolean {
  const size = pairs * 2;
  if (deck.length !== size || taken.length !== size || seen.length !== size) return false;
  if (!/^[01]*$/.test(seen)) return false;
  const letters = new Set(PICTURES.slice(0, pairs).map((p) => p.id));
  const where = new Map<string, number[]>();
  for (let i = 0; i < size; i++) {
    const c = deck[i];
    if (!letters.has(c)) return false;
    const t = taken[i];
    if (t !== '.' && !(t >= '0' && t <= '3' && Number(t) < n)) return false;
    if (t !== '.' && seen[i] !== '1') return false;
    where.set(c, [...(where.get(c) ?? []), i]);
  }
  for (const cards of where.values()) {
    if (cards.length !== 2) return false;
    if (taken[cards[0]] !== taken[cards[1]]) return false;
  }
  return where.size === pairs;
}

export function normalize(raw: unknown): GameState | null {
  if (!isObj(raw)) return null;
  const { version, config, phase, starter, gameNo, lastMove, deck, taken, seen } = raw;
  if (!isInt(version) || version < 1 || !isObj(config)) return null;
  const pairs = config.pairs;
  if (!isInt(pairs) || !(PAIRS_CHOICES as readonly number[]).includes(pairs)) return null;

  const list = asList(raw.players);
  if (!list || list.length < 1 || list.length > RULES.MAX_PLAYERS) return null;
  const players: Player[] = [];
  for (const p of list) {
    const ok = player(p);
    if (!ok) return null;
    players.push(ok);
  }
  const n = players.length;

  if (phase !== 'playing' && phase !== 'gameover') return null;
  if (!isInt(starter) || starter < 0 || starter >= n) return null;
  if (!isInt(gameNo) || gameNo < 1) return null;
  if (typeof deck !== 'string' || typeof taken !== 'string' || typeof seen !== 'string') return null;
  if (!cardsOk(deck, taken, seen, pairs, n)) return null;
  const size = pairs * 2;
  const open = (i: number) => isInt(i) && i >= 0 && i < size && taken[i] === '.' && seen[i] === '1';

  const up = raw.up ?? null;
  if (up !== null && !open(up as number)) return null;
  const miss = raw.miss ?? '';
  if (typeof miss !== 'string' || !/^(\d{4})?$/.test(miss)) return null;
  if (miss) {
    const a = Number(miss.slice(0, 2));
    const b = Number(miss.slice(2));
    if (!open(a) || !open(b) || a === b || deck[a] === deck[b]) return null;
    if (up !== null) return null;
  }

  const toAct = raw.toAct ?? null;
  const done = !taken.includes('.');
  if (phase === 'gameover') {
    if (!done || toAct !== null || up !== null || miss) return null;
  } else {
    if (done) return null;
    if (!isInt(toAct) || toAct < 0 || toAct >= n) return null;
  }

  if (!isObj(lastMove)) return null;
  const kind = lastMove.kind as MoveKind;
  const by = lastMove.by;
  const seat = lastMove.seat;
  if (typeof by !== 'string' || !KINDS.includes(kind) || !isInt(seat) || seat < 0 || seat >= n) return null;
  const card = isInt(lastMove.card) && lastMove.card >= 0 && lastMove.card < size ? lastMove.card : null;
  const move: LastMove = { by, kind, seat, card, match: lastMove.match === true };

  return {
    version,
    config: { pairs },
    players,
    phase: phase as Phase,
    deck,
    taken,
    seen,
    up: up as number | null,
    miss,
    toAct: toAct as number | null,
    turnUid: toAct === null ? ANY_PLAYER : players[toAct as number].uid,
    starter,
    gameNo,
    lastMove: move,
  };
}
