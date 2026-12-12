import { describe, expect, test } from 'vitest';
import { decide, emptyMemory, observe, toMove, type Difficulty, type Memory } from '@/ai';
import { applyMove, createGame, normalize, scores, winners, type GameState } from '@/engine';

function rngFrom(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

function game(players: number, pairs: number, seed: number): GameState {
  return createGame({
    players: Array.from({ length: players }, (_, i) => ({ uid: 'wxyz'[i], name: 'WXYZ'[i], isHuman: false })),
    pairs,
    seed: [seed, 3],
    by: 'w',
  });
}

/** Plays a whole game with these levels; returns the final state. */
function playGame(levels: Difficulty[], seed: number, pairs = 12, check = true): GameState {
  const rng = rngFrom(seed * 7 + 1);
  let s = game(levels.length, pairs, seed);
  // Rotate who starts so neither side always goes first.
  const first = seed % levels.length;
  s = { ...s, toAct: first, turnUid: s.players[first].uid, starter: first };
  let memories: Memory[] = levels.map(() => observe(emptyMemory(), s));
  for (let turns = 0; s.phase !== 'gameover'; turns++) {
    if (turns > 5000) throw new Error('game did not end');
    const seat = s.toAct as number;
    const d = decide(s, memories[seat], levels[seat], rng);
    const r = applyMove(s, toMove(d), s.players[seat].uid);
    if (!r.ok) throw new Error(`${levels[seat]} ${d.card}: ${r.error}`);
    s = r.state;
    memories = memories.map((m) => observe(m, s));
    if (check) expect(normalize(JSON.parse(JSON.stringify(s)))).toEqual(s);
  }
  return s;
}

describe('cats', () => {
  test('always make a legal move, at every level and table size, to the end of a game', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (let seed = 1; seed < 4; seed++) for (const pairs of [8, 12, 18]) playGame([level, level], seed, pairs);
      playGame([level, level, level], 9);
      playGame([level, level, level, level], 11, 18);
    }
  });

  test('take a pair they have seen, and turn the partner of a card they know', () => {
    let s = game(2, 8, 5);
    const [x, y] = [...s.deck].flatMap((c, i) => (c === 'a' ? [i] : []));
    const z = [...s.deck].findIndex((c) => c !== 'a');
    // Seat 0 turns x and z (a miss); seat 1 has watched.
    s = (applyMove(s, { kind: 'flip', card: x }, 'w') as { state: GameState }).state;
    let m = observe(emptyMemory(), s);
    s = (applyMove(s, { kind: 'flip', card: z }, 'w') as { state: GameState }).state;
    m = observe(m, s);
    // Seat 1 turns y: the hard cat knows x is its partner.
    s = (applyMove(s, { kind: 'flip', card: y }, 'x') as { state: GameState }).state;
    m = observe(m, s);
    expect(decide(s, m, 'hard', rngFrom(2))).toEqual({ kind: 'flip', card: x });
  });

  test('never turn a card that has not been seen by reading the deck', () => {
    // With nothing seen, the choice is the same whatever the pictures are.
    const a = game(2, 8, 1);
    const b = { ...a, deck: [...a.deck].reverse().join('') };
    for (let i = 0; i < 20; i++) {
      expect(decide(a, emptyMemory(), 'hard', rngFrom(i))).toEqual(decide(b, emptyMemory(), 'hard', rngFrom(i)));
    }
  });

  test('memory resets with a new game and drops taken cards', () => {
    const s = game(2, 8, 1);
    const m: Memory = { gameNo: s.gameNo, cards: { 0: 1, 1: 1 } };
    expect(observe(m, { ...s, gameNo: 2 }).cards).toEqual({});
    // A new game with the same number (a fresh solo game) starts empty too.
    expect(observe(m, s).cards).toEqual({});
    // Cards this table has never shown are never remembered.
    const later = { ...s, lastMove: { ...s.lastMove, kind: 'flip' as const, card: 2 }, seen: '0011' + '0'.repeat(12) };
    expect(observe(m, later).cards).toEqual({ 2: s.version });
  });

  // Heads-up on 12 pairs, starts alternating.
  test('stronger cats beat weaker ones over many games', () => {
    const N = 600;
    const rate = (weak: Difficulty, strong: Difficulty) => {
      let wins = 0;
      for (let seed = 0; seed < N; seed++) {
        const strongSeat = Math.floor(seed / 2) % 2;
        const levels: Difficulty[] = strongSeat === 0 ? [strong, weak] : [weak, strong];
        const end = playGame(levels, seed, 12, false);
        const w = winners(end);
        if (w.length === 1 && w[0] === strongSeat) wins++;
        else if (w.length === 2) wins += 0.5;
        expect(scores(end).reduce((p, q) => p + q, 0)).toBe(12);
      }
      return wins / N;
    };
    const em = rate('easy', 'medium');
    const mh = rate('medium', 'hard');
    const eh = rate('easy', 'hard');
    // Measured: medium beats easy ~86%, hard beats medium ~81%, hard beats easy ~98%.
    expect(em).toBeGreaterThan(0.75);
    expect(mh).toBeGreaterThan(0.7);
    expect(eh).toBeGreaterThan(0.9);
  });
});
