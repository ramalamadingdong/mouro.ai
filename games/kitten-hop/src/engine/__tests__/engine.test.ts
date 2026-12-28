import { describe, expect, test } from 'vitest';
import {
  ANY_PLAYER,
  EMPTY,
  applyMove,
  autoHop,
  bedCells,
  bedFilled,
  createGame,
  decodePath,
  encodePath,
  kittensFor,
  kittensInBed,
  legalHops,
  normalize,
  reach,
  roundsFor,
  spoilTurn,
  squaresToGo,
  startCells,
  targetsFrom,
  winner,
  type GameState,
  type Move,
} from '@/engine';

const make = (n = 2, size = 8) =>
  createGame({
    players: Array.from({ length: n }, (_, i) => ({ uid: 'abcd'[i], name: `P${i}`, isHuman: true })),
    size,
    by: 'a',
  });

function play(state: GameState, move: Move, uid: string): GameState {
  const r = applyMove(state, move, uid);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

/** A rug from rows of text, '.' empty. */
function rug(rows: string[]): string {
  return rows.join('');
}

/** A JSON round trip, like the wire: nulls and undefined fields vanish. */
function wire(s: GameState): unknown {
  return JSON.parse(JSON.stringify(s, (_k, v) => (v === null ? undefined : v)));
}

describe('rug', () => {
  test('families start in their own corners, as many as the depth allows', () => {
    const two = startCells(8, 2);
    expect([...two].filter((c) => c === '0').length).toBe(10);
    expect([...two].filter((c) => c === '1').length).toBe(10);
    expect(two.slice(0, 4)).toBe('0000');
    expect(two.slice(60)).toBe('1111');
    const four = startCells(8, 4);
    for (const seat of '0123') expect([...four].filter((c) => c === seat).length).toBe(6);
    expect(four[7]).toBe('2');
    expect(four[56]).toBe('3');
    expect(kittensFor(10, 2)).toBe(15);
    expect(kittensFor(10, 4)).toBe(10);
  });

  test('a kitten steps one square, or hops over single kittens in a chain', () => {
    const cells = rug([
      '0.......', //
      '.1......',
      '........',
      '...1....',
      '........',
      '........',
      '........',
      '........',
    ]);
    const r = reach(cells, 8, 0);
    // Steps: right and down (the diagonal is taken by a kitten).
    expect(r.get(1)).toEqual([0, 1]);
    expect(r.get(8)).toEqual([0, 8]);
    expect(r.has(9)).toBe(false);
    // Hop over (1,1) to (2,2), then over (3,3) to (4,4).
    expect(r.get(18)).toEqual([0, 18]);
    expect(r.get(36)).toEqual([0, 18, 36]);
    // Not two squares in one hop over nothing, and no step after a hop.
    expect(r.has(2)).toBe(false);
    expect(r.has(27)).toBe(false);
    expect(r.has(37)).toBe(false);
  });

  test('a hop needs exactly one kitten and an empty square beyond it', () => {
    const cells = rug([
      '01......', //
      '1.......',
      '1.......',
      '........',
      '........',
      '........',
      '........',
      '........',
    ]);
    const r = reach(cells, 8, 0);
    expect(r.get(2)).toEqual([0, 2]);
    // Down: (1,0) has a kitten and (2,0) is taken too, so no hop that way.
    expect(r.has(16)).toBe(false);
    expect(r.get(9)).toEqual([0, 9]);
  });

  test('paths survive the wire as two digits a square', () => {
    expect(encodePath([3, 12, 99])).toBe('031299');
    expect(decodePath('031299')).toEqual([3, 12, 99]);
    expect(decodePath(null)).toEqual([]);
    expect(decodePath('123')).toEqual([]);
  });
});

describe('reducer', () => {
  test('turns alternate; only your own kittens, only where they can go', () => {
    let s = make();
    expect(s.toAct).toBe(0);
    expect(applyMove(s, { kind: 'hop', from: 63, to: 54 }, 'a').ok).toBe(false); // not mine
    expect(applyMove(s, { kind: 'hop', from: 3, to: 4 }, 'b').ok).toBe(false); // not b's turn
    expect(applyMove(s, { kind: 'hop', from: 3, to: 5 }, 'a').ok).toBe(false); // two squares, nothing to hop
    s = play(s, { kind: 'hop', from: 3, to: 4 }, 'a');
    expect(s.toAct).toBe(1);
    expect(s.turn).toBe(1);
    expect(s.turnUid).toBe('b');
    expect(s.lastMove).toEqual({ by: 'a', kind: 'hop', seat: 0, path: '0304' });
    expect(s.version).toBe(2);
    s = play(s, { kind: 'hop', from: 60, to: 52 }, 'b');
    expect(s.toAct).toBe(0);
  });

  test('every move the reducer offers is accepted', () => {
    let s = make(3);
    for (let i = 0; i < 30 && s.phase === 'playing'; i++) {
      const hops = legalHops(s);
      expect(hops.length).toBeGreaterThan(0);
      const h = hops[(i * 7) % hops.length];
      expect(targetsFrom(s, h.from).get(h.to)).toEqual(h.path);
      s = play(s, { kind: 'hop', from: h.from, to: h.to }, s.turnUid);
      expect(normalize(wire(s))).toEqual(s);
    }
  });

  test('a kitten in its bed may move inside it but not leave', () => {
    // Seat 0's bed is the bottom-right triangle (squares 63, 62, 55, 61, 54, 47, ...).
    const base = make();
    const cells = rug([
      '...0000.', //
      '..00....',
      '.0......',
      '........',
      '........',
      '.......1',
      '......11',
      '.0..1111',
    ]);
    // Move a seat-0 kitten into the bed area by hand: put one on 54 (row 6 col 6 is '1' here), use 46.
    const c = Array.from(cells);
    c[57] = EMPTY;
    c[46] = '0'; // (5,6): distance 3 from the corner, inside the depth-4 bed
    c[1] = '1';
    const s: GameState = { ...base, cells: c.join('') };
    const t = targetsFrom(s, 46);
    expect(t.has(38)).toBe(false); // (4,6): outside the bed
    expect(t.has(37)).toBe(false);
    expect(t.has(45)).toBe(false); // (5,5): distance 4, outside
    for (const to of t.keys()) expect(bedCells(s, 0)).toContain(to);
  });

  test('filling the bed with every kitten wins', () => {
    const base = make();
    // Seat 0 has nine kittens in its bed (bottom right) and one a step away at 59.
    const cells = rug([
      '........', //
      '........',
      '..1111..',
      '..111111',
      '.......0',
      '......00',
      '.....000',
      '...0.000',
    ]);
    let s: GameState = { ...base, cells };
    expect(kittensInBed(s, 0)).toBe(9);
    expect(squaresToGo(s, 0)).toBe(1);
    s = play(s, { kind: 'hop', from: 59, to: 60 }, 'a');
    expect(s.phase).toBe('gameover');
    expect(s.toAct).toBeNull();
    expect(s.turnUid).toBe(ANY_PLAYER);
    expect(winner(s)).toBe(0);
    expect(normalize(wire(s))).toEqual(s);
  });

  test('kittens that never leave their basket cannot block a bed, but only from halfway', () => {
    const base = make();
    // Seat 1 has left one kitten at home on 63, in seat 0's bed; 39 is the last gap.
    const cells = rug([
      '........', //
      '..111111',
      '....111.',
      '...0...0',
      '........',
      '......00',
      '.....000',
      '....0001',
    ]);
    const early = play({ ...base, cells }, { kind: 'hop', from: 31, to: 39 }, 'a');
    expect(early.phase).toBe('playing');
    expect(bedFilled(early.cells, 8, 2, 0, 1)).toBe(false);
    expect(bedFilled(early.cells, 8, 2, 0, spoilTurn(8, 2))).toBe(true);
    const late = play({ ...base, cells, turn: spoilTurn(8, 2) }, { kind: 'hop', from: 31, to: 39 }, 'a');
    expect(late.phase).toBe('gameover');
    expect(winner(late)).toBe(0);
  });

  test('when the rounds run out, most kittens in bed wins', () => {
    const base = make();
    const limit = roundsFor(8) * 2;
    let s: GameState = { ...base, turn: limit - 1, toAct: 1, turnUid: 'b' };
    s = play(s, { kind: 'hop', from: 60, to: 52 }, 'b');
    expect(s.phase).toBe('gameover');
    expect(s.turn).toBe(limit);
    // Nobody has a kitten in bed; seat 1 has moved one square nearer.
    expect(winner(s)).toBe(1);
    expect(normalize(wire(s))).toEqual(s);
  });

  test('away moves the absent player on furthest, and marks them sitting out', () => {
    let s = make();
    expect(applyMove(s, { kind: 'away' }, 'a').ok).toBe(false); // for yourself
    const auto = autoHop(s);
    expect(auto).not.toBeNull();
    s = play(s, { kind: 'away' }, 'b');
    expect(s.lastMove.kind).toBe('away');
    expect(s.lastMove.by).toBe('b');
    expect(s.lastMove.seat).toBe(0);
    expect(decodePath(s.lastMove.path)[0]).toBe(auto?.from);
    expect(s.players[0].sitOut).toBe(true);
    s = play(s, { kind: 'hop', from: 60, to: 52 }, 'b');
    const h = legalHops(s)[0];
    s = play(s, { kind: 'hop', from: h.from, to: h.to }, 'a');
    expect(s.players[0].sitOut).toBe(false);
  });

  test('rematch resets the rug and passes the first move along', () => {
    const base = make(3);
    let s: GameState = { ...base, phase: 'gameover', toAct: null, turnUid: ANY_PLAYER };
    expect(applyMove(base, { kind: 'rematch' }, 'a').ok).toBe(false);
    s = play(s, { kind: 'rematch' }, 'c');
    expect(s.cells).toBe(startCells(8, 3));
    expect(s.starter).toBe(1);
    expect(s.toAct).toBe(1);
    expect(s.turn).toBe(0);
    expect(s.gameNo).toBe(2);
    expect(applyMove(s, { kind: 'rematch' }, 'a').ok).toBe(false);
  });

  test('strangers cannot move', () => {
    expect(applyMove(make(), { kind: 'hop', from: 3, to: 4 }, 'zz').ok).toBe(false);
  });
});

describe('normalize', () => {
  test('accepts a fresh game off the wire and from storage', () => {
    for (const n of [2, 3, 4]) {
      for (const size of [8, 10]) {
        const s = make(n, size);
        expect(normalize(wire(s))).toEqual(s);
      }
    }
  });

  test('refuses missing or extra kittens, wrong turn, bad sizes and bad paths', () => {
    const s = play(make(), { kind: 'hop', from: 3, to: 4 }, 'a');
    const bad = (patch: Record<string, unknown>) => normalize({ ...(wire(s) as object), ...patch });
    expect(normalize(wire(s))).not.toBeNull();
    expect(bad({ cells: s.cells.replace('0', '.') })).toBeNull();
    expect(bad({ cells: s.cells.replace('.', '0') })).toBeNull();
    expect(bad({ cells: s.cells.replace('0', '2') })).toBeNull();
    expect(bad({ toAct: 0 })).toBeNull();
    expect(bad({ turn: 2 })).toBeNull();
    expect(bad({ config: { size: 9 } })).toBeNull();
    expect(bad({ phase: 'gameover' })).toBeNull();
    expect(bad({ lastMove: { ...s.lastMove, path: '0305' } })).toBeNull(); // ends on an empty square
    expect(bad({ lastMove: { ...s.lastMove, path: '03' } })).toBeNull();
    expect(bad({ lastMove: { ...s.lastMove, path: 'ab12' } })).toBeNull();
    expect(bad({ players: [] })).toBeNull();
    expect(normalize(null)).toBeNull();
    expect(normalize('x')).toBeNull();
  });

  test('a game marked over must really be over', () => {
    const s = make();
    expect(normalize({ ...(wire(s) as object), phase: 'gameover', toAct: undefined })).toBeNull();
  });
});
