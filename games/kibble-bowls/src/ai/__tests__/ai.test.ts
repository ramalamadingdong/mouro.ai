import { describe, expect, test } from 'vitest';
import { decide, rankPits, toMove, type Difficulty } from '@/ai';
import { applyMove, createGame, normalize, scores, writeBoard, type GameState } from '@/engine';

function rngFrom(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

function game(seeds = 4): GameState {
  return createGame({
    players: [
      { uid: 'w', name: 'W', isHuman: false },
      { uid: 'x', name: 'X', isHuman: false },
    ],
    seeds,
    by: 'w',
  });
}

/** Plays a whole game with these levels; returns the final state. */
function playGame(levels: Difficulty[], seed: number, seeds = 4): GameState {
  const rng = rngFrom(seed * 7 + 1);
  let s = game(seeds);
  const first = seed % 2;
  s = { ...s, toAct: first, turnUid: s.players[first].uid, starter: first };
  for (let turns = 0; s.phase !== 'gameover'; turns++) {
    if (turns > 500) throw new Error('game did not end');
    const seat = s.toAct as number;
    const d = decide(s, levels[seat], rng);
    const r = applyMove(s, toMove(d), s.players[seat].uid);
    if (!r.ok) throw new Error(`${levels[seat]} ${d.pit}: ${r.error}`);
    s = r.state;
    expect(normalize(JSON.parse(JSON.stringify(s)))).toEqual(s);
  }
  return s;
}

/** Of `games` games (sides alternating), how many `a` won outright against `b`. */
function wins(a: Difficulty, b: Difficulty, games: number): number {
  let won = 0;
  for (let seed = 1; seed <= games; seed++) {
    const aSeat = seed % 2;
    const levels: Difficulty[] = aSeat === 0 ? [a, b] : [b, a];
    const sc = scores(playGame(levels, seed));
    if (sc[aSeat] > sc[1 - aSeat]) won++;
  }
  return won;
}

describe('cats', () => {
  test('always make a legal move, at every level and size, to the end of a game', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (const seeds of [3, 4, 6]) playGame([level, level], seeds, seeds);
    }
  }, 60_000);

  test('take a free turn when one is there', () => {
    // From the opening, bowl 2 (four kibble) ends in the dish.
    expect(rankPits(game(), 1)[0].pit).toBe(2);
  });

  test('take a big capture', () => {
    const s0 = game();
    // Bowl 0 has one kibble and bowl 1 is empty; across from 1 (bowl 11) holds 12.
    const board = [1, 0, 1, 1, 1, 2, 10, 1, 1, 1, 1, 12, 1, 15];
    const s = { ...s0, board: writeBoard(board) };
    expect(normalize(s)).not.toBe(null);
    expect(rankPits(s, 1)[0].pit).toBe(0);
    expect(decide(s, 'hard', rngFrom(1)).pit).toBe(0);
  });

  test('medium beats easy, and hard beats medium, most of the time', () => {
    expect(wins('medium', 'easy', 20)).toBeGreaterThanOrEqual(14);
    expect(wins('hard', 'medium', 20)).toBeGreaterThanOrEqual(13);
    // 80 searched games: about 5 s on a slow CI runner, well over vitest's default.
  }, 60_000);
});
