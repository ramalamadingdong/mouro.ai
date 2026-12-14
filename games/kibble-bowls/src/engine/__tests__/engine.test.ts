import { describe, expect, test } from 'vitest';
import {
  ANY_PLAYER,
  applyMove,
  autoPit,
  canSow,
  createGame,
  normalize,
  readBoard,
  scores,
  sow,
  winners,
  writeBoard,
  type GameState,
  type Move,
} from '@/engine';

const make = (seeds = 4) =>
  createGame({
    players: [
      { uid: 'a', name: 'Ann', isHuman: true },
      { uid: 'b', name: 'Bo', isHuman: true },
    ],
    seeds,
    by: 'a',
  });

/** What the realtime server hands back: nulls dropped. */
function wire(state: GameState): unknown {
  return JSON.parse(JSON.stringify(state, (_k, v) => (v === null ? undefined : v)));
}

function play(state: GameState, move: Move, uid: string): GameState {
  const r = applyMove(state, move, uid);
  if (!r.ok) throw new Error(r.error);
  expect(normalize(JSON.parse(JSON.stringify(r.state)))).toEqual(r.state);
  expect(normalize(wire(r.state))).toEqual(r.state);
  return r.state;
}

/** A state with this board, seat `toAct` on turn. */
function withBoard(b: number[], toAct = 0, seeds = 4): GameState {
  const s = make(seeds);
  return { ...s, board: writeBoard(b), toAct, turnUid: s.players[toAct].uid };
}

describe('the board', () => {
  test('a fresh game: four in every bowl, empty dishes, seat 0 first', () => {
    const s = make();
    expect(readBoard(s.board)).toEqual([4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0]);
    expect(s.toAct).toBe(0);
    expect(s.turnUid).toBe('a');
    expect(normalize(wire(s))).toEqual(s);
  });

  test('3 and 6 kibble a bowl; anything else falls back to 4', () => {
    expect(readBoard(make(3).board)[0]).toBe(3);
    expect(readBoard(make(6).board)[12]).toBe(6);
    expect(make(5).config.seeds).toBe(4);
  });

  test('sowing skips the other dish', () => {
    const b = [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 10, 0];
    // Seat 1 from bowl 12: 13 (own dish), then 0..5, skips 6, then 7, 8, 9.
    const r = sow(b, 1, 12);
    expect(r.board[6]).toBe(0);
    expect(r.board[13]).toBe(1);
    expect(r.board.slice(0, 6)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(r.board.slice(7, 10)).toEqual([1, 1, 2]);
    expect(r.last).toBe(9);
  });

  test('frames: one per kibble, starting with the scooped bowl empty', () => {
    const r = sow([4, 4, 4, 4, 4, 4, 0, 4, 4, 4, 4, 4, 4, 0], 0, 2, true);
    expect(r.frames).toHaveLength(5);
    expect(r.frames[0][2]).toBe(0);
    expect(r.frames[4]).toEqual(r.board);
  });
});

describe('turns', () => {
  test('last kibble in your own dish: go again', () => {
    let s = make();
    s = play(s, { kind: 'sow', pit: 2 }, 'a'); // 4 from bowl 2 → 3,4,5,dish
    expect(s.toAct).toBe(0);
    expect(s.lastMove).toMatchObject({ kind: 'sow', seat: 0, pit: 2, count: 4, again: true, took: 0 });
    expect(scores(s)).toEqual([1, 0]);
  });

  test('otherwise the turn passes', () => {
    let s = make();
    s = play(s, { kind: 'sow', pit: 0 }, 'a');
    expect(s.toAct).toBe(1);
    expect(s.turnUid).toBe('b');
    expect(s.lastMove.again).toBe(false);
  });

  test('last kibble in an empty bowl of your own takes the bowl across', () => {
    // Bowl 0 has 1 → lands in bowl 1 (empty); across from 1 is 11 with 5.
    const s0 = withBoard([1, 0, 4, 4, 4, 4, 0, 4, 4, 4, 4, 5, 4, 6]);
    const s = play(s0, { kind: 'sow', pit: 0 }, 'a');
    const b = readBoard(s.board);
    expect(b[1]).toBe(0);
    expect(b[11]).toBe(0);
    expect(b[6]).toBe(6);
    expect(s.lastMove.took).toBe(6);
    expect(s.toAct).toBe(1);
  });

  test('no capture from an empty bowl across, or on the other side', () => {
    const s0 = withBoard([1, 0, 4, 4, 4, 4, 0, 4, 4, 4, 4, 0, 9, 6]);
    const s = play(s0, { kind: 'sow', pit: 0 }, 'a');
    expect(readBoard(s.board)[1]).toBe(1);
    expect(s.lastMove.took).toBe(0);
    // Landing in an empty bowl on the other side takes nothing.
    const t0 = withBoard([1, 0, 0, 0, 0, 3, 23, 0, 4, 4, 4, 4, 4, 1]);
    const t = play(t0, { kind: 'sow', pit: 5 }, 'a');
    expect(t.lastMove.took).toBe(0);
    expect(readBoard(t.board)[7]).toBe(1);
  });

  test('a wrap-around lap can capture too', () => {
    // 13 from bowl 0 goes all the way round and lands back in bowl 0.
    const s0 = withBoard([13, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 2, 23]);
    const s = play(s0, { kind: 'sow', pit: 0 }, 'a');
    expect(s.lastMove.took).toBe(4); // 1 landing + (2+1) across in 12
    expect(readBoard(s.board)[0]).toBe(0);
  });

  test('out of turn, a bowl on the other side, or an empty bowl: refused', () => {
    const s = make();
    expect(applyMove(s, { kind: 'sow', pit: 8 }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'sow', pit: 8 }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'sow', pit: 6 }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'sow', pit: 1.5 }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'sow', pit: 0 }, 'zed').ok).toBe(false);
    const e = withBoard([0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0]);
    expect(canSow(e, 0)).toBe(false);
    expect(applyMove(e, { kind: 'sow', pit: 0 }, 'a').ok).toBe(false);
  });
});

describe('the end', () => {
  test('one side empty: the rest go to their owners and the fuller dish wins', () => {
    const s0 = withBoard([0, 0, 0, 0, 0, 1, 20, 1, 2, 0, 0, 0, 0, 24]);
    const s = play(s0, { kind: 'sow', pit: 5 }, 'a');
    expect(s.phase).toBe('gameover');
    expect(s.toAct).toBe(null);
    expect(s.turnUid).toBe(ANY_PLAYER);
    expect(scores(s)).toEqual([21, 27]);
    expect(winners(s)).toEqual([1]);
    expect(s.lastMove.again).toBe(false);
  });

  test('a tie is shared', () => {
    const s0 = withBoard([0, 0, 0, 0, 0, 1, 23, 1, 0, 0, 0, 0, 0, 23]);
    const s = play(s0, { kind: 'sow', pit: 5 }, 'a');
    expect(winners(s)).toEqual([0, 1]);
  });

  test('no moves after the end; rematch refills and the other seat starts', () => {
    const s0 = withBoard([0, 0, 0, 0, 0, 1, 20, 1, 2, 0, 0, 0, 0, 24]);
    const s = play(s0, { kind: 'sow', pit: 5 }, 'a');
    expect(applyMove(s, { kind: 'sow', pit: 0 }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'away' }, 'a').ok).toBe(false);
    const r = play(s, { kind: 'rematch' }, 'b');
    expect(r.toAct).toBe(1);
    expect(r.starter).toBe(1);
    expect(r.gameNo).toBe(2);
    expect(readBoard(r.board)).toEqual(readBoard(make().board));
    expect(applyMove(r, { kind: 'rematch' }, 'a').ok).toBe(false);
  });

  test('every game ends: the table playing for both sides always finishes', () => {
    for (const seeds of [3, 4, 6]) {
      let s = make(seeds);
      for (let i = 0; s.phase === 'playing'; i++) {
        if (i > 500) throw new Error('did not end');
        const other = s.players[1 - (s.toAct as number)].uid;
        s = play(s, { kind: 'away' }, other);
        expect(s.players[s.lastMove.seat].sitOut).toBe(true);
      }
      expect(scores(s).reduce((a, b) => a + b)).toBe(seeds * 12);
    }
  });
});

describe('away', () => {
  test('scoops the bowl that lands in the dish, else the one nearest the dish', () => {
    expect(autoPit(make())).toBe(2);
    expect(autoPit(withBoard([1, 0, 0, 0, 0, 0, 0, 4, 4, 4, 4, 4, 4, 0]))).toBe(0);
    expect(autoPit(withBoard([1, 9, 0, 0, 0, 0, 0, 4, 4, 4, 4, 4, 4, 0]))).toBe(1);
  });

  test('is refused for your own turn, and your own move clears sitOut', () => {
    let s = make();
    expect(applyMove(s, { kind: 'away' }, 'a').ok).toBe(false);
    s = play(s, { kind: 'away' }, 'b'); // bowl 2 lands in the dish: seat 0 again
    expect(s.toAct).toBe(0);
    expect(s.players[0].sitOut).toBe(true);
    expect(s.lastMove.by).toBe('b');
    s = play(s, { kind: 'sow', pit: 0 }, 'a');
    expect(s.players[0].sitOut).toBe(false);
  });
});

describe('normalize', () => {
  test('refuses kibble appearing or vanishing', () => {
    const s = make();
    const b = readBoard(s.board);
    b[0]++;
    expect(normalize({ ...s, board: writeBoard(b) })).toBe(null);
  });

  test('refuses a finished board still marked playing, or an unfinished one marked over', () => {
    const over = withBoard([0, 0, 0, 0, 0, 0, 24, 0, 0, 0, 0, 0, 0, 24]);
    expect(normalize(over)).toBe(null);
    expect(normalize({ ...make(), phase: 'gameover', toAct: null })).toBe(null);
    const half = withBoard([0, 0, 0, 0, 0, 0, 20, 4, 4, 4, 4, 4, 4, 4]);
    expect(normalize(half)).toBe(null);
  });

  test('refuses junk: wrong player count, bad board, unknown seeds or kind', () => {
    const s = make();
    expect(normalize(null)).toBe(null);
    expect(normalize({ ...s, players: [s.players[0]] })).toBe(null);
    expect(normalize({ ...s, board: s.board.slice(2) })).toBe(null);
    expect(normalize({ ...s, board: 'x' + s.board.slice(1) })).toBe(null);
    expect(normalize({ ...s, config: { seeds: 5 } })).toBe(null);
    expect(normalize({ ...s, lastMove: { ...s.lastMove, kind: 'flip' } })).toBe(null);
    expect(normalize({ ...s, toAct: 2 })).toBe(null);
  });

  test('accepts players as an integer-keyed object, as the wire may send them', () => {
    const s = make();
    expect(normalize({ ...s, players: { 0: s.players[0], 1: s.players[1] } })).toEqual(s);
  });
});
