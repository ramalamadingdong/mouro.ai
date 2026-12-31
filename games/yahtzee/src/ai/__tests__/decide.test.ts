import { describe, expect, it } from 'vitest';
import { applyMove, initialGameState, type Category, type GameState } from '@/engine';
import { decide, type Difficulty } from '@/ai';

const LEVELS: Difficulty[] = ['easy', 'medium', 'hard'];

/** Plays one full solitaire card and returns its total. Throws on any illegal move. */
function play(level: Difficulty, game: number): number {
  let s = initialGameState([{ uid: 'cat-tiger', name: 'Jasper' }]);
  for (let step = 0; s.phase !== 'over'; step++) {
    if (step > 13 * 4) throw new Error('the cat never finished');
    const d = decide(s, level);
    const r = applyMove(s, d.kind === 'roll' ? { ...d, seed: [game, step] } : d, 'cat-tiger');
    if (!r.ok) throw new Error(`${level} game ${game}: ${r.error}`);
    s = r.state;
  }
  return s.result!.scores[0].total;
}

function average(level: Difficulty, games: number): number {
  let total = 0;
  for (let g = 0; g < games; g++) total += play(level, g);
  return total / games;
}

function mid(dice: number[], rollsUsed: number, used: Partial<Record<Category, number>> = {}): GameState {
  const s = initialGameState([{ uid: 'cat-tiger', name: 'Jasper' }]);
  Object.assign(s.cards[0], used);
  return { ...s, phase: 'decide', dice, rollsUsed };
}

describe('decide', () => {
  it('only ever makes legal moves, and the levels are really different', () => {
    const [easy, medium, hard] = LEVELS.map((l) => average(l, 60));
    console.info({ easy, medium, hard });
    expect(medium).toBeGreaterThan(easy + 10);
    expect(hard).toBeGreaterThan(medium + 10);
    expect(hard).toBeGreaterThan(215);
  }, 60_000);

  it('opens a turn by rolling everything', () => {
    const s = initialGameState([{ uid: 'cat-tiger', name: 'Jasper' }]);
    expect(decide(s, 'hard')).toEqual({ kind: 'roll', keep: [] });
  });

  it('scores a made hand instead of re-rolling it', () => {
    for (const level of LEVELS) {
      expect(decide(mid([4, 4, 4, 4, 4], 1), level)).toEqual({ kind: 'score', category: 'yahtzee' });
      expect(decide(mid([2, 3, 4, 5, 6], 1), level)).toEqual({ kind: 'score', category: 'largeStraight' });
    }
  });

  it('keeps four of a kind and re-rolls the odd die', () => {
    expect(decide(mid([6, 6, 2, 6, 6], 1), 'hard')).toEqual({ kind: 'roll', keep: [0, 1, 3, 4] });
  });

  it('must score when the rolls are gone, and never into a scratched box', () => {
    for (const level of LEVELS) {
      const d = decide(mid([1, 1, 2, 4, 6], 3, { chance: 0, ones: 0 }), level);
      expect(d.kind).toBe('score');
      if (d.kind === 'score') expect(['chance', 'ones']).not.toContain(d.category);
    }
  });

  it('follows the joker rule', () => {
    const d = decide(mid([3, 3, 3, 3, 3], 1, { yahtzee: 50 }), 'hard');
    expect(d).toEqual({ kind: 'score', category: 'threes' });
  });
});
