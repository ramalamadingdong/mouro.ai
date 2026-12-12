import { describe, expect, test } from 'vitest';
import {
  ANY_PLAYER,
  PICTURES,
  applyMove,
  autoCard,
  canFlip,
  createGame,
  missCards,
  normalize,
  pairsLeft,
  scores,
  shuffleDeck,
  winners,
  type GameState,
  type Move,
} from '@/engine';

const make = (n = 2, pairs = 8, seed = [1, 2, 3]) =>
  createGame({
    players: Array.from({ length: n }, (_, i) => ({ uid: 'abcd'[i], name: `P${i}`, isHuman: true })),
    pairs,
    seed,
    by: 'a',
  });

/** What the realtime server hands back: nulls and empty strings dropped. */
function wire(state: GameState): unknown {
  return JSON.parse(JSON.stringify(state, (_k, v) => (v === null || v === '' ? undefined : v)));
}

function play(state: GameState, move: Move, uid: string): GameState {
  const r = applyMove(state, move, uid);
  if (!r.ok) throw new Error(r.error);
  expect(normalize(JSON.parse(JSON.stringify(r.state)))).toEqual(r.state);
  expect(normalize(wire(r.state))).toEqual(r.state);
  return r.state;
}

/** The two cards of a picture. */
const both = (s: GameState, id: string) => [...s.deck].flatMap((c, i) => (c === id ? [i] : []));
/** A card whose picture differs from `card`'s, still on the table. */
const other = (s: GameState, card: number) =>
  [...s.deck].findIndex((c, i) => c !== s.deck[card] && s.taken[i] === '.' && i !== card);

describe('the deal', () => {
  test('each of the first N pictures appears exactly twice', () => {
    for (const pairs of [8, 12, 18]) {
      const deck = shuffleDeck(pairs, [9, 9]);
      expect(deck).toHaveLength(pairs * 2);
      for (const p of PICTURES.slice(0, pairs)) expect([...deck].filter((c) => c === p.id)).toHaveLength(2);
    }
  });

  test('the same seed deals the same table, a different one does not', () => {
    expect(shuffleDeck(18, [5, 6])).toBe(shuffleDeck(18, [5, 6]));
    expect(shuffleDeck(18, [5, 6])).not.toBe(shuffleDeck(18, [5, 7]));
  });

  test('a fresh game: all face down, seat 0 on turn', () => {
    const s = make(3, 12);
    expect(s.taken).toBe('.'.repeat(24));
    expect(s.seen).toBe('0'.repeat(24));
    expect(s.toAct).toBe(0);
    expect(s.turnUid).toBe('a');
    expect(pairsLeft(s)).toBe(12);
    expect(normalize(wire(s))).toEqual(s);
  });

  test('an unknown board size falls back to the smallest', () => {
    expect(make(2, 10).config.pairs).toBe(8);
  });
});

describe('turning cards', () => {
  test('a pair is kept and the same player goes again', () => {
    let s = make();
    const [x, y] = both(s, 'a');
    s = play(s, { kind: 'flip', card: x }, 'a');
    expect(s.up).toBe(x);
    expect(s.toAct).toBe(0);
    s = play(s, { kind: 'flip', card: y }, 'a');
    expect(s.taken[x]).toBe('0');
    expect(s.taken[y]).toBe('0');
    expect(s.lastMove).toMatchObject({ kind: 'flip', card: y, match: true });
    expect(s.toAct).toBe(0);
    expect(scores(s)).toEqual([1, 0]);
  });

  test('a miss stays face up until the next card, and the turn passes', () => {
    let s = make();
    const x = 0;
    const y = other(s, x);
    s = play(s, { kind: 'flip', card: x }, 'a');
    s = play(s, { kind: 'flip', card: y }, 'a');
    expect(missCards(s)).toEqual([x, y]);
    expect(s.up).toBeNull();
    expect(s.toAct).toBe(1);
    expect(s.turnUid).toBe('b');
    const z = [...s.deck].findIndex((_c, i) => i !== x && i !== y);
    s = play(s, { kind: 'flip', card: z }, 'b');
    expect(s.miss).toBe('');
    expect(s.seen[x] + s.seen[y] + s.seen[z]).toBe('111');
  });

  test('out of turn, a taken card, the same card twice, off the table: all refused', () => {
    let s = make();
    expect(applyMove(s, { kind: 'flip', card: 0 }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'flip', card: 0 }, 'z').ok).toBe(false);
    expect(applyMove(s, { kind: 'flip', card: 16 }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'flip', card: -1 }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'flip', card: 1.5 }, 'a').ok).toBe(false);
    s = play(s, { kind: 'flip', card: 3 }, 'a');
    expect(applyMove(s, { kind: 'flip', card: 3 }, 'a').ok).toBe(false);
    const [x, y] = both(s, 'b');
    let t = make();
    t = play(t, { kind: 'flip', card: x }, 'a');
    t = play(t, { kind: 'flip', card: y }, 'a');
    expect(canFlip(t, x)).toBe(false);
    expect(applyMove(t, { kind: 'flip', card: x }, 'a').ok).toBe(false);
  });

  test('a whole game: every pair taken ends it; most pairs wins; rematch reshuffles', () => {
    let s = make(2, 8, [4, 4]);
    // Seat 0 takes 'a'..'c', misses; seat 1 takes the rest.
    for (const id of ['a', 'b', 'c']) for (const c of both(s, id)) s = play(s, { kind: 'flip', card: c }, 'a');
    const [d1] = both(s, 'd');
    const [e1] = both(s, 'e');
    s = play(s, { kind: 'flip', card: d1 }, 'a');
    s = play(s, { kind: 'flip', card: e1 }, 'a');
    expect(s.toAct).toBe(1);
    for (const id of ['d', 'e', 'f', 'g', 'h']) for (const c of both(s, id)) s = play(s, { kind: 'flip', card: c }, 'b');
    expect(s.phase).toBe('gameover');
    expect(s.toAct).toBeNull();
    expect(s.turnUid).toBe(ANY_PLAYER);
    expect(scores(s)).toEqual([3, 5]);
    expect(winners(s)).toEqual([1]);
    expect(applyMove(s, { kind: 'flip', card: 0 }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'rematch', seed: [] }, 'a').ok).toBe(false);
    const deck = s.deck;
    s = play(s, { kind: 'rematch', seed: [8, 8] }, 'a');
    expect(s.phase).toBe('playing');
    expect(s.gameNo).toBe(2);
    expect(s.toAct).toBe(1);
    expect(s.starter).toBe(1);
    expect(s.taken).toBe('.'.repeat(16));
    expect(s.deck).not.toBe(deck);
    expect(applyMove(s, { kind: 'rematch', seed: [1] }, 'a').ok).toBe(false);
  });

  test('a tie is shared', () => {
    let s = make(2, 8);
    for (const id of ['a', 'b', 'c', 'd']) for (const c of both(s, id)) s = play(s, { kind: 'flip', card: c }, 'a');
    const [x] = both(s, 'e');
    const [y] = both(s, 'f');
    s = play(s, { kind: 'flip', card: x }, 'a');
    s = play(s, { kind: 'flip', card: y }, 'a');
    for (const id of ['e', 'f', 'g', 'h']) for (const c of both(s, id)) s = play(s, { kind: 'flip', card: c }, 'b');
    expect(winners(s)).toEqual([0, 1]);
  });
});

describe('away', () => {
  test('turns a card nobody has seen for the absent player and marks them', () => {
    let s = make(3);
    expect(applyMove(s, { kind: 'away' }, 'a').ok).toBe(false); // your own turn
    s = play(s, { kind: 'away' }, 'b');
    expect(s.up).toBe(0);
    expect(s.players[0].sitOut).toBe(true);
    expect(s.lastMove).toMatchObject({ kind: 'away', by: 'b', seat: 0, card: 0 });
    expect(autoCard(s)).toBe(1);
    s = play(s, { kind: 'away' }, 'c');
    expect(s.seen.slice(0, 2)).toBe('11');
    // Their own next move clears the mark.
    while (s.toAct !== 0) s = play(s, { kind: 'away' }, s.toAct === 1 ? 'c' : 'b');
    expect(s.players[0].sitOut).toBe(true);
    s = play(s, { kind: 'flip', card: autoCard(s) }, 'a');
    expect(s.players[0].sitOut).toBe(false);
  });

  test('with a card up, the table turns its partner once that has been seen', () => {
    let s = make(2);
    const [x, y] = both(s, 'a');
    const z = other(s, x);
    s = play(s, { kind: 'flip', card: y }, 'a');
    s = play(s, { kind: 'flip', card: z }, 'a');
    s = play(s, { kind: 'flip', card: x }, 'b');
    expect(autoCard(s)).toBe(y);
  });

  test('a table of absent players still finishes', () => {
    let s = make(2, 18);
    for (let i = 0; i < 2000 && s.phase === 'playing'; i++) s = play(s, { kind: 'away' }, s.toAct === 0 ? 'b' : 'a');
    expect(s.phase).toBe('gameover');
    expect(scores(s).reduce((a, b) => a + b, 0)).toBe(18);
  });
});

describe('normalize', () => {
  const base = make();
  const bad = (patch: Record<string, unknown>) => normalize({ ...base, ...patch });

  test('rejects forged tables', () => {
    expect(bad({ deck: base.deck.replace('a', 'b') })).toBeNull(); // three of a picture
    expect(bad({ deck: base.deck.slice(1) })).toBeNull();
    expect(bad({ deck: base.deck.replace(/a/g, 'z') })).toBeNull();
    const [x, y] = both(base, 'a');
    const half = base.taken.slice(0, x) + '0' + base.taken.slice(x + 1);
    expect(bad({ taken: half, seen: '1'.repeat(16) })).toBeNull(); // half a pair
    const pair = [...base.taken].map((c, i) => (i === x || i === y ? '0' : c)).join('');
    expect(bad({ taken: pair })).toBeNull(); // taken but never seen
    expect(bad({ taken: pair, seen: '1'.repeat(16) })).not.toBeNull();
    expect(bad({ taken: pair.replace(/0/g, '2'), seen: '1'.repeat(16) })).toBeNull(); // no seat 2
    expect(bad({ up: 3 })).toBeNull(); // face up but never seen
    expect(bad({ up: 3, seen: '1'.repeat(16) })).not.toBeNull();
    const diff = other(base, 0);
    const code = `00${String(diff).padStart(2, '0')}`;
    expect(bad({ miss: code, seen: '1'.repeat(16) })).not.toBeNull();
    expect(bad({ miss: `${String(x).padStart(2, '0')}${String(y).padStart(2, '0')}`, seen: '1'.repeat(16) })).toBeNull();
    expect(bad({ phase: 'gameover', toAct: null })).toBeNull();
    expect(bad({ config: { pairs: 10 } })).toBeNull();
    expect(bad({ toAct: 2 })).toBeNull();
    expect(normalize(null)).toBeNull();
  });
});
