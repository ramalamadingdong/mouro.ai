/**
 * `normalize(raw)` turns whatever came off the wire or out of localStorage
 * into a GameState, or null if it is not one. ALWAYS run a state through it
 * before use.
 *
 * It is also the only cheat detection there is (the server checks who may
 * write, never what): all 52 cards must be present exactly once across the
 * hands, the stock, the trick and the played cards; the number of cards in
 * each hand and in the stock must match the number of tricks played; the
 * player on turn must be the one the trick says; the tricks counted must add
 * up; scores must agree with the phase and the target. A state that breaks
 * any of that is refused.
 *
 * Realtime storage may drop an empty string (an empty hand, an empty stock)
 * entirely, so a missing one reads as ''.
 */
import { CARDS_RE, CARD_RE, holds, isSuit, split } from './cards';
import { ANY_PLAYER, RULES, type GameState, type LastMove, type MoveKind, type Phase, type Player } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const KINDS: readonly MoveKind[] = ['start', 'play', 'away', 'deal', 'rematch'];
const PHASES: readonly Phase[] = ['playing', 'handover', 'gameover'];

/** Array, or the integer-keyed object a holed array becomes on the wire. */
function asList(v: unknown): unknown[] | null {
  if (Array.isArray(v)) return v;
  if (!isObj(v)) return null;
  const out: unknown[] = [];
  for (let i = 0; i in v; i++) out.push(v[i]);
  return out.length === Object.keys(v).length ? out : null;
}

const cards = (v: unknown, max: number): string | null => {
  const s = v === undefined || v === null ? '' : v;
  return typeof s === 'string' && s.length <= max * 2 && CARDS_RE.test(s) ? s : null;
};

function player(v: unknown): Player | null {
  if (!isObj(v)) return null;
  const { uid, name, isHuman, sitOut, score, tricks } = v;
  if (typeof uid !== 'string' || uid.length === 0 || typeof name !== 'string' || typeof isHuman !== 'boolean') {
    return null;
  }
  const hand = cards(v.hand, RULES.HAND);
  const shown = cards(v.shown, RULES.HAND);
  if (hand === null || shown === null) return null;
  if (!split(shown).every((c) => holds(hand, c))) return null;
  if (!isInt(score) || score < 0 || score > 1000) return null;
  if (!isInt(tricks) || tricks < 0 || tricks > RULES.HAND) return null;
  return { uid, name, isHuman, sitOut: sitOut === true, hand, shown, tricks, score };
}

export function normalize(raw: unknown): GameState | null {
  if (!isObj(raw)) return null;
  const { version, config, phase, starter, round, gameNo, lastMove, trump, leader } = raw;
  if (!isInt(version) || version < 1 || !isObj(config)) return null;
  const target = config.target;
  if (!isInt(target) || target < RULES.MIN_TARGET || target > RULES.MAX_TARGET) return null;

  const list = asList(raw.players);
  if (!list || list.length !== RULES.PLAYERS) return null;
  const players: Player[] = [];
  for (const p of list) {
    const ok = player(p);
    if (!ok) return null;
    players.push(ok);
  }
  if (players[0].uid === players[1].uid) return null;

  const stock = cards(raw.stock, 26);
  const played = cards(raw.played, 52);
  const trick = cards(raw.trick, 1);
  if (stock === null || played === null || trick === null) return null;
  if (played.length % 4 !== 0) return null;

  // Every card exactly once.
  const seen = new Set<string>();
  for (const c of [...players.flatMap((p) => split(p.hand)), ...split(stock), ...split(played), ...split(trick)]) {
    if (seen.has(c)) return null;
    seen.add(c);
  }
  if (seen.size !== 52) return null;

  if (!isSuit(trump)) return null;
  if (!PHASES.includes(phase as Phase)) return null;
  if (!isInt(starter) || starter < 0 || starter > 1) return null;
  if (!isInt(leader) || leader < 0 || leader > 1) return null;
  if (!isInt(round) || round < 1 || !isInt(gameNo) || gameNo < 1) return null;

  // Card counts follow from the number of tricks played.
  const t = played.length / 4;
  if (stock.length / 2 !== Math.max(0, 26 - 2 * t)) return null;
  const base = t < RULES.HAND ? RULES.HAND : RULES.TRICKS - t;
  for (let seat = 0; seat < 2; seat++) {
    const expect = base - (trick.length > 0 && seat === leader ? 1 : 0);
    if (players[seat].hand.length / 2 !== expect) return null;
  }
  if (players[0].tricks + players[1].tricks !== Math.max(0, t - RULES.HAND)) return null;

  const reached = players.some((p) => p.score >= target);
  const toAct = raw.toAct ?? null;
  if (phase === 'playing') {
    if (reached || t >= RULES.TRICKS) return null;
    const expected = trick.length === 0 ? leader : 1 - leader;
    if (toAct !== expected) return null;
  } else {
    if (toAct !== null || t !== RULES.TRICKS || trick.length > 0) return null;
    if ((phase === 'gameover') !== reached) return null;
  }

  if (!isObj(lastMove)) return null;
  const kind = lastMove.kind as MoveKind;
  const by = lastMove.by;
  const seat = lastMove.seat;
  if (typeof by !== 'string' || !KINDS.includes(kind) || !isInt(seat) || seat < 0 || seat > 1) return null;
  const card = typeof lastMove.card === 'string' && CARD_RE.test(lastMove.card) ? lastMove.card : null;
  const took = typeof lastMove.took === 'string' && CARD_RE.test(lastMove.took) ? lastMove.took : null;
  const move: LastMove = { by, kind, seat, card, took };

  return {
    version,
    config: { target },
    players,
    stock,
    played,
    trick,
    trump,
    leader,
    phase: phase as Phase,
    toAct: toAct as number | null,
    turnUid: toAct === null ? ANY_PLAYER : players[toAct as number].uid,
    starter,
    round,
    gameNo,
    lastMove: move,
  };
}
