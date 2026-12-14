/**
 * `normalize(raw)` turns whatever came off the wire or out of localStorage
 * into a GameState, or null if it is not one. ALWAYS run a state through it
 * before use.
 *
 * It is also the only cheat detection there is (the server checks who may
 * write, never what): the board must hold exactly the kibble the game started
 * with (12 × seeds); while playing, both sides must still have kibble in their
 * bowls and the player on turn must have a move; once over, every bowl must
 * be empty.
 *
 * Realtime storage drops null fields entirely, so a missing `toAct` or
 * `lastMove.pit` reads as null.
 */
import { readBoard, sideEmpty } from './board';
import { ANY_PLAYER, RULES, SEEDS_CHOICES, type GameState, type LastMove, type MoveKind, type Phase, type Player } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const KINDS: readonly MoveKind[] = ['start', 'sow', 'away', 'rematch'];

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
  const { version, config, phase, starter, gameNo, lastMove, board } = raw;
  if (!isInt(version) || version < 1 || !isObj(config)) return null;
  const seeds = config.seeds;
  if (!isInt(seeds) || !(SEEDS_CHOICES as readonly number[]).includes(seeds)) return null;

  const list = asList(raw.players);
  if (!list || list.length !== RULES.MAX_PLAYERS) return null;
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
  if (typeof board !== 'string' || !/^\d{28}$/.test(board)) return null;
  const b = readBoard(board);
  if (b.reduce((a, c) => a + c, 0) !== seeds * 12) return null;

  const toAct = raw.toAct ?? null;
  if (phase === 'gameover') {
    if (toAct !== null || !sideEmpty(b, 0) || !sideEmpty(b, 1)) return null;
  } else {
    if (!isInt(toAct) || toAct < 0 || toAct >= n) return null;
    if (sideEmpty(b, 0) || sideEmpty(b, 1)) return null;
  }

  if (!isObj(lastMove)) return null;
  const kind = lastMove.kind as MoveKind;
  const { by, seat, count, took } = lastMove;
  if (typeof by !== 'string' || !KINDS.includes(kind) || !isInt(seat) || seat < 0 || seat >= n) return null;
  const pit = isInt(lastMove.pit) && lastMove.pit >= 0 && lastMove.pit <= 12 && lastMove.pit !== 6 ? lastMove.pit : null;
  const move: LastMove = {
    by,
    kind,
    seat,
    pit,
    count: isInt(count) && count >= 0 ? count : 0,
    again: lastMove.again === true,
    took: isInt(took) && took >= 0 ? took : 0,
  };

  return {
    version,
    config: { seeds },
    players,
    phase: phase as Phase,
    board,
    toAct: toAct as number | null,
    turnUid: toAct === null ? ANY_PLAYER : players[toAct as number].uid,
    starter,
    gameNo,
    lastMove: move,
  };
}
