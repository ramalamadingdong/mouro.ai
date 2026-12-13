import { describe, expect, test } from 'vitest';
import { AIM_SCALE, candidates, decide, type Difficulty } from '@/ai';
import { applyMove, createGame, normalize, thingsOf, totals, wobble, type GameState } from '@/engine';

function rngFrom(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

function game(players: number, seed: number, laps = 1): GameState {
  return createGame({
    players: Array.from({ length: players }, (_, i) => ({ uid: 'wxyz'[i], name: 'WXYZ'[i], isHuman: false })),
    laps,
    seed: [seed, 3],
    by: 'w',
  });
}

/** Plays a whole game with these levels, wobble and all; returns the final state. */
function playGame(levels: Difficulty[], seed: number, check = true): GameState {
  const rng = rngFrom(seed * 7 + 1);
  let s = game(levels.length, seed);
  // Rotate who starts so neither side always goes first.
  const first = seed % levels.length;
  s = { ...s, toAct: first, turnUid: s.players[first].uid, starter: first };
  for (let turns = 0; s.phase !== 'gameover'; turns++) {
    if (turns > 500) throw new Error('game did not end');
    if (s.phase === 'roundover') {
      const r = applyMove(s, { kind: 'next', seed: [seed, turns] }, 'w');
      if (!r.ok) throw new Error(r.error);
      s = r.state;
      continue;
    }
    const seat = s.toAct as number;
    const d = decide(s, levels[seat], rng);
    if (!d) throw new Error('no paw');
    const [vx, vy] = wobble(d.vx, d.vy, rng, AIM_SCALE[levels[seat]]);
    const r = applyMove(s, { kind: 'paw', thing: d.thing, vx, vy }, s.players[seat].uid);
    if (!r.ok) throw new Error(`${levels[seat]}: ${r.error}`);
    s = r.state;
    if (check) expect(normalize(JSON.parse(JSON.stringify(s)))).toEqual(s);
  }
  return s;
}

/** Share of points won by the first level against the second, over `games` heads-up games. */
function share(a: Difficulty, b: Difficulty, games: number): number {
  let mine = 0;
  let theirs = 0;
  for (let g = 0; g < games; g++) {
    const end = totals(playGame([a, b], g, false));
    mine += end[0];
    theirs += end[1];
  }
  return mine / (mine + theirs);
}

describe('cats', () => {
  test('always make a legal paw, at every level and table size, to the end of a game', () => {
    for (const n of [2, 3, 4]) {
      for (const level of ['easy', 'medium', 'hard'] as const) {
        const end = playGame(Array.from({ length: n }, () => level), n * 10 + level.length);
        expect(end.phase).toBe('gameover');
      }
    }
  });

  test('only ever think about things nobody has pawed', () => {
    const s = game(3, 5);
    const things = thingsOf(s).map((t, i) => (i < 4 ? { ...t, owner: i % 3 } : t));
    for (const c of candidates(things, 0)) expect(c.thing).toBeGreaterThanOrEqual(4);
    expect(decide({ ...s, phase: 'roundover', toAct: null }, 'hard', Math.random)).toBeNull();
  });

  test('better cats score more: hard over medium over easy', () => {
    const me = share('medium', 'easy', 40);
    const hm = share('hard', 'medium', 40);
    const he = share('hard', 'easy', 40);
    console.log({ me, hm, he });
    expect(me).toBeGreaterThan(0.54);
    expect(hm).toBeGreaterThan(0.54);
    expect(he).toBeGreaterThan(0.6);
  }, 120_000);
});
