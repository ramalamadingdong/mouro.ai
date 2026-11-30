import { describe, expect, test } from 'vitest';
import { decide, toMove, type Difficulty } from '@/ai';
import { applyMove, createGame, gameWinner, normalize, type GameState } from '@/engine';

function rngFrom(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

function game(players: number, lives: number): GameState {
  return createGame({
    players: Array.from({ length: players }, (_, i) => ({ uid: 'wxyz'[i], name: 'WXYZ'[i], isHuman: false })),
    lives,
    by: 'w',
  });
}

/** Plays a whole game with these levels; returns the winner's seat. */
function playGame(levels: Difficulty[], seed: number, lives = 3, check = true): number {
  const rng = rngFrom(seed * 7 + 1);
  let s = game(levels.length, lives);
  // Rotate who starts so neither side always shakes first.
  const first = seed % levels.length;
  s = { ...s, toAct: first, turnUid: s.players[first].uid, starter: first };
  for (let turns = 0; s.phase !== 'gameover'; turns++) {
    if (turns > 5000) throw new Error('game did not end');
    const seat = s.toAct as number;
    const d = decide(s, levels[seat], rng);
    const r = applyMove(s, toMove(d, [turns, seed, 11]), s.players[seat].uid);
    if (!r.ok) throw new Error(`${levels[seat]} ${d.kind}: ${r.error}`);
    s = r.state;
    if (check) expect(normalize(JSON.parse(JSON.stringify(s)))).toEqual(s);
  }
  return gameWinner(s) as number;
}

describe('cats', () => {
  test('always make a legal move, at every level and table size, to the end of a game', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (let seed = 1; seed < 6; seed++) playGame([level, level], seed);
      playGame([level, level, level], 9);
      playGame([level, level, level, level], 11);
    }
  });

  test('tell the truth when it beats the claim, and never try to beat the Whiskers', () => {
    const base = game(2, 3);
    const s: GameState = { ...base, phase: 'claim', cup: '54', claim: '43', claimBy: 1, said: '143' };
    for (const level of ['easy', 'medium'] as const) {
      expect(decide(s, level, rngFrom(1))).toEqual({ kind: 'claim', value: '54' });
    }
    const w: GameState = { ...base, phase: 'respond', cup: '31', claim: '21', claimBy: 1, said: '121' };
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (let i = 0; i < 20; i++) expect(['doubt', 'yield']).toContain(decide(w, level, rngFrom(i)).kind);
    }
  });

  // A bluffing game is mostly luck in any one game, so skill shows only over
  // many: 2000 heads-up games of three lives per pairing, starts alternating.
  test('stronger cats beat weaker ones over many games', () => {
    const N = 2000;
    const rate = (weak: Difficulty, strong: Difficulty) => {
      let wins = 0;
      for (let seed = 0; seed < N; seed++) {
        const strongSeat = Math.floor(seed / 2) % 2;
        const levels: Difficulty[] = strongSeat === 0 ? [strong, weak] : [weak, strong];
        if (playGame(levels, seed, 3, false) === strongSeat) wins++;
      }
      return wins / N;
    };
    const em = rate('easy', 'medium');
    const mh = rate('medium', 'hard');
    const eh = rate('easy', 'hard');
    // Measured: medium beats easy ~70%, hard beats medium ~52%, hard beats easy ~73%.
    expect(em).toBeGreaterThan(0.65);
    expect(mh).toBeGreaterThan(0.51);
    expect(eh).toBeGreaterThan(0.7);
  });
});
