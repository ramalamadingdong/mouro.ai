import { describe, expect, test } from 'vitest';
import { decide, type Difficulty } from '@/ai';
import { applyMove, createGame, endedOnTime, targetsFrom, winner, type GameState } from '@/engine';

function rngFrom(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

function game(size = 8, players = 2): GameState {
  return createGame({
    players: Array.from({ length: players }, (_, i) => ({ uid: 'xyzw'[i], name: 'XYZW'[i], isHuman: false })),
    size,
    by: 'x',
  });
}

/** Plays a game out with every move checked; returns the winner and whether the clock ended it. */
function playOut(levels: Difficulty[], seed: number, size = 8): { won: number | null; onTime: boolean } {
  const rng = rngFrom(seed);
  let s = game(size, levels.length);
  while (s.phase === 'playing') {
    const hop = decide(s, levels[s.toAct as number], rng);
    expect(targetsFrom(s, hop.from).get(hop.to)).toEqual(hop.path);
    const r = applyMove(s, { kind: 'hop', from: hop.from, to: hop.to }, s.turnUid);
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  return { won: winner(s), onTime: endedOnTime(s) };
}

describe('cats', () => {
  test('always make a legal move, at every level and table size, and fill their beds', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (let seed = 1; seed < 3; seed++) expect(playOut([level, level], seed).onTime).toBe(false);
      expect(playOut([level, level, level], 9).onTime).toBe(false);
      expect(playOut([level, level, level, level], 11).onTime).toBe(false);
    }
    expect(playOut(['medium', 'medium'], 3, 10).onTime).toBe(false);
    expect(playOut(['hard', 'hard', 'hard', 'hard'], 4, 10).onTime).toBe(false);
  });

  test('fill the last gap in the bed when they can', () => {
    let s = game();
    s = {
      ...s,
      cells: [
        '........',
        '........',
        '..1111..',
        '..111111',
        '.......0',
        '......00',
        '.....000',
        '...0.000',
      ].join(''),
    };
    // Easy usually does; medium and hard always.
    for (const level of ['medium', 'hard'] as const) {
      expect(decide(s, level, rngFrom(5))).toMatchObject({ from: 59, to: 60 });
    }
  });

  test('stronger cats beat weaker ones over many games', () => {
    let mediumWins = 0;
    let easyWins = 0;
    let hardWins = 0;
    let hardLosses = 0;
    const games = 16;
    for (let seed = 1; seed <= games; seed++) {
      // Alternate who moves first so neither side keeps the opening.
      const flip = seed % 2 === 0;
      const a = playOut(flip ? ['easy', 'medium'] : ['medium', 'easy'], seed).won;
      if (a !== null && (a === 0) !== flip) mediumWins++;
      else if (a !== null) easyWins++;
      const b = playOut(flip ? ['medium', 'hard'] : ['hard', 'medium'], seed).won;
      if (b !== null && (b === 0) !== flip) hardWins++;
      else if (b !== null) hardLosses++;
    }
    expect(mediumWins).toBeGreaterThan(games * 0.8);
    expect(mediumWins).toBeGreaterThan(easyWins * 3);
    expect(hardWins).toBeGreaterThan(hardLosses * 2);
  }, 60_000);
});
