import { describe, expect, test } from 'vitest';
import {
  ANY_PLAYER,
  MAX_SPEED,
  SMASH_POINTS,
  TABLE,
  applyMove,
  autoPaw,
  canPaw,
  createGame,
  decodeThings,
  encodeThings,
  kindOf,
  layTable,
  normalize,
  reach,
  roundsIn,
  slide,
  thingCount,
  thingsOf,
  totals,
  winners,
  wobble,
  zonePoints,
  type GameState,
  type Move,
  type Thing,
} from '@/engine';

const make = (n = 2, laps = 1, seed = [1, 2, 3]) =>
  createGame({
    players: Array.from({ length: n }, (_, i) => ({ uid: 'abcd'[i], name: `P${i}`, isHuman: true })),
    laps,
    seed,
    by: 'a',
  });

/** What the realtime server hands back: nulls and empty strings dropped. */
function wire(state: GameState): unknown {
  return JSON.parse(JSON.stringify(state, (_k, v) => (v === null || v === '' ? undefined : v)));
}

function must(state: GameState, move: Move, uid: string): GameState {
  const r = applyMove(state, move, uid);
  if (!r.ok) throw new Error(r.error);
  expect(normalize(wire(r.state))).toEqual(r.state);
  return r.state;
}

/** A state with exactly these things on the table (padded with fallen ones to the right count). */
function withThings(state: GameState, things: Thing[]): GameState {
  const n = thingCount(state.players.length);
  const pad: Thing[] = Array.from({ length: n - things.length }, () => ({ kind: 'a', owner: null, on: false, x: 0, y: 0 }));
  return { ...state, things: encodeThings([...things, ...pad]) };
}

const mug = (x: number, y: number, owner: number | null = null): Thing => ({ kind: 'a', owner, on: true, x, y });

describe('the table', () => {
  test('a fresh table has the right number of things, one vase, all loose, apart, and worth nothing', () => {
    for (const n of [2, 3, 4]) {
      for (let seed = 0; seed < 40; seed++) {
        const things = decodeThings(layTable(n, [seed, 9]));
        expect(things).not.toBeNull();
        const t = things as Thing[];
        expect(t.length).toBe(thingCount(n));
        expect(t.filter((x) => x.kind === 'd').length).toBe(1);
        for (const a of t) {
          expect(a.on && a.owner === null).toBe(true);
          expect(zonePoints(a.x, a.y)).toBe(0);
          for (const b of t) {
            if (a === b) continue;
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            expect(d).toBeGreaterThan(kindOf(a.kind).r + kindOf(b.kind).r);
          }
        }
      }
    }
  });

  test('the same seed lays the same table; things survive the trip to a string and back', () => {
    expect(layTable(3, [5, 6])).toBe(layTable(3, [5, 6]));
    expect(layTable(3, [5, 6])).not.toBe(layTable(3, [5, 7]));
    const s = layTable(2, [1]);
    expect(encodeThings(decodeThings(s) as Thing[])).toBe(s);
    expect(decodeThings('a.05000700')).toBeNull();
    expect(decodeThings(s.replace(/^../, 'z.'))).toBeNull();
  });

  test('closer to the edge is worth more, and off the table is worth nothing', () => {
    expect(zonePoints(500, 700)).toBe(0);
    expect(zonePoints(200, 700)).toBe(1);
    expect(zonePoints(100, 700)).toBe(3);
    expect(zonePoints(20, 700)).toBe(5);
    expect(zonePoints(500, TABLE.H - 10)).toBe(5);
    expect(zonePoints(-1, 700)).toBe(0);
  });
});

describe('physics', () => {
  test('a thing alone slides as far as its speed and grip say, in a straight line', () => {
    const start = [mug(500, 1200)];
    const done = slide(start, 0, 0, -900);
    const want = reach(900, kindOf('a').grip);
    expect(done.things[0].x).toBe(500);
    expect(Math.abs(1200 - done.things[0].y - want)).toBeLessThan(8);
    expect(done.fell).toEqual([]);
    expect(done.frames.length).toBeGreaterThan(10);
  });

  test('too hard and it goes over the edge', () => {
    const done = slide([mug(500, 300)], 0, 0, -MAX_SPEED);
    expect(done.fell).toEqual([0]);
    expect(done.things[0].on).toBe(false);
  });

  test('a bump moves the other thing, and a heavy thing barely notices a light one', () => {
    const keys: Thing = { kind: 'e', owner: null, on: true, x: 500, y: 900 };
    const plant: Thing = { kind: 'c', owner: 1, on: true, x: 500, y: 700 };
    const done = slide([keys, plant], 0, 0, -900);
    expect(done.things[1].y).toBeLessThan(700);
    expect(700 - done.things[1].y).toBeLessThan(120);
    expect(done.things[1].owner).toBe(1);
    // The other way round the keys fly.
    const back = slide([{ ...plant, y: 900, owner: null }, { ...keys, y: 700 }], 0, 0, -900);
    expect(700 - back.things[1].y).toBeGreaterThan(200);
  });

  test('the same paw always ends the same way, and everything stops', () => {
    const things = decodeThings(layTable(3, [4, 4])) as Thing[];
    const a = slide(things, 2, 800, -700, false);
    const b = slide(things, 2, 800, -700, false);
    expect(encodeThings(a.things)).toBe(encodeThings(b.things));
    expect(a.ms).toBeLessThan(5000);
  });

  test('speed is capped, and the wobble stays within its spread', () => {
    const fast = slide([mug(500, 700)], 0, 0, -99999);
    const top = slide([mug(500, 700)], 0, 0, -MAX_SPEED);
    expect(fast.ms).toBe(top.ms);
    let seed = 7;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 200; i++) {
      const [x, y] = wobble(0, -1000, rand);
      const speed = Math.hypot(x, y);
      expect(speed).toBeGreaterThan(935);
      expect(speed).toBeLessThan(1065);
      expect(Math.abs(Math.atan2(x, -y))).toBeLessThan(0.052);
    }
  });
});

describe('a round', () => {
  test('a paw claims the thing, scores where it stops, and passes the turn', () => {
    let s = withThings(make(), [mug(500, 700), mug(300, 1000)]);
    expect(canPaw(s, 0)).toBe(true);
    // Just enough to stop about 95 from the top edge: the 3 band.
    const speed = Math.round(Math.sqrt(2 * kindOf('a').grip * (700 - 95)));
    s = must(s, { kind: 'paw', thing: 0, vx: 0, vy: -speed }, 'a');
    expect(thingsOf(s)[0].owner).toBe(0);
    expect(totals(s)).toEqual([3, 0]);
    expect(s.toAct).toBe(1);
    expect(s.turnUid).toBe('b');
    expect(s.before).not.toBe('');
    expect(canPaw(s, 0)).toBe(false);
    expect(applyMove(s, { kind: 'paw', thing: 0, vx: 0, vy: 500 }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'paw', thing: 1, vx: 0, vy: 500 }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'paw', thing: 1, vx: 0, vy: 5 }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'paw', thing: 1, vx: 0, vy: 500 }, 'z').ok).toBe(false);
  });

  test('knock something off and everyone else banks points; the vase counts double', () => {
    const vase: Thing = { kind: 'd', owner: null, on: true, x: 500, y: 200 };
    let s = withThings(make(3), [vase, mug(300, 1000), mug(700, 1000)]);
    s = must(s, { kind: 'paw', thing: 0, vx: 0, vy: -MAX_SPEED }, 'a');
    expect(s.lastMove.fell).toBe(1);
    expect(s.players.map((p) => p.score)).toEqual([0, SMASH_POINTS * 2, SMASH_POINTS * 2]);
    expect(thingsOf(s)[0].on).toBe(false);
  });

  test('a rival can be shoved off the edge: they lose what stood there', () => {
    // Seat 0 has a mug teetering at the top; seat 1 sends another mug straight into it.
    let s = withThings(make(), [mug(500, 30, 0), mug(500, 400), mug(300, 1000)]);
    s = { ...s, toAct: 1, turnUid: 'b' };
    expect(totals(s)).toEqual([5, 0]);
    s = must(s, { kind: 'paw', thing: 1, vx: 0, vy: -1100 }, 'b');
    expect(thingsOf(s)[0].on).toBe(false);
    expect(s.players[0].score).toBe(SMASH_POINTS);
    expect(s.players[1].score).toBe(0);
  });

  test('the round ends when nothing is loose: standing points are banked, then anyone lays the next table', () => {
    let s = withThings(make(2, 1), [mug(500, 30, 0), mug(500, 700)]);
    s = { ...s, toAct: 1, turnUid: 'b' };
    s = must(s, { kind: 'paw', thing: 1, vx: 300, vy: 0 }, 'b');
    expect(s.phase).toBe('roundover');
    expect(s.toAct).toBeNull();
    expect(s.turnUid).toBe(ANY_PLAYER);
    expect(s.players.map((p) => p.score)).toEqual([5, 0]);
    expect(totals(s)).toEqual([5, 0]);
    expect(applyMove(s, { kind: 'rematch', seed: [1] }, 'a').ok).toBe(false);
    s = must(s, { kind: 'next', seed: [8] }, 'b');
    expect(s.phase).toBe('playing');
    expect(s.round).toBe(2);
    // First paw moves one seat along.
    expect(s.toAct).toBe(1);
    expect(s.before).toBe('');
    expect(s.players.map((p) => p.score)).toEqual([5, 0]);
  });

  test('the last round ends the game; most points wins, a tie is shared, and a rematch starts clean', () => {
    let s = withThings(make(2, 1), [mug(500, 30, 0), mug(500, 700)]);
    s = { ...s, round: roundsIn(s), toAct: 1, turnUid: 'b' };
    s = must(s, { kind: 'paw', thing: 1, vx: 300, vy: 0 }, 'b');
    expect(s.phase).toBe('gameover');
    expect(winners(s)).toEqual([0]);
    expect(applyMove(s, { kind: 'next', seed: [1] }, 'a').ok).toBe(false);
    const tie = { ...s, players: s.players.map((p) => ({ ...p, score: 4 })) };
    expect(winners(tie)).toEqual([0, 1]);
    s = must(s, { kind: 'rematch', seed: [3] }, 'b');
    expect(s.phase).toBe('playing');
    expect(s.round).toBe(1);
    expect(s.gameNo).toBe(2);
    expect(s.starter).toBe(1);
    expect(s.toAct).toBe(1);
    expect(totals(s)).toEqual([0, 0]);
  });

  test('away: the table paws gently for the player on turn, never for yourself', () => {
    let s = make(3);
    expect(applyMove(s, { kind: 'away' }, 'a').ok).toBe(false);
    const auto = autoPaw(s);
    expect(auto).not.toBeNull();
    s = must(s, { kind: 'away' }, 'b');
    expect(s.players[0].sitOut).toBe(true);
    expect(s.lastMove.kind).toBe('away');
    expect(s.lastMove.seat).toBe(0);
    expect(s.lastMove.fell).toBe(0);
    expect(s.toAct).toBe(1);
    // Their own next paw clears the mark.
    s = must(s, { kind: 'paw', thing: thingsOf(s).findIndex((t) => t.owner === null), vx: 200, vy: 0 }, 'b');
    s = must(s, { kind: 'paw', thing: thingsOf(s).findIndex((t) => t.owner === null), vx: 200, vy: 0 }, 'c');
    s = must(s, { kind: 'paw', thing: thingsOf(s).findIndex((t) => t.owner === null), vx: 200, vy: 0 }, 'a');
    expect(s.players[0].sitOut).toBe(false);
  });

  test('a table of absent players still finishes a whole game', () => {
    let s = make(4, 1);
    for (let i = 0; s.phase !== 'gameover'; i++) {
      if (i > 500) throw new Error('did not end');
      if (s.phase === 'roundover') s = must(s, { kind: 'next', seed: [i] }, 'a');
      else s = must(s, { kind: 'away' }, s.toAct === 0 ? 'b' : 'a');
    }
    expect(s.round).toBe(4);
  });
});

describe('normalize', () => {
  test('refuses what is not a game', () => {
    const s = make();
    expect(normalize(null)).toBeNull();
    expect(normalize({ ...s, things: 'nope' })).toBeNull();
    expect(normalize({ ...s, things: layTable(3, [1]) })).toBeNull();
    expect(normalize({ ...s, phase: 'roundover', toAct: null })).toBeNull();
    expect(normalize({ ...s, toAct: 2 })).toBeNull();
    expect(normalize({ ...s, config: { laps: 7 } })).toBeNull();
    expect(normalize({ ...s, players: s.players.map((p) => ({ ...p, score: -1 })) })).toBeNull();
    expect(normalize({ ...s, things: s.things.replace(/^(.)\./, '$13') })).toBeNull();
    expect(normalize(wire(s))).toEqual(s);
  });
});
