import { describe, expect, test } from 'vitest';
import { decide, solve, toMove, type Difficulty } from '@/ai';
import { applyMove, createGame, freshDeck, handWinner, legal, normalize, split, type GameState } from '@/engine';

function rngFrom(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
}

function game(seed: number): GameState {
  return createGame({
    players: [
      { uid: 'w', name: 'W', isHuman: false },
      { uid: 'x', name: 'X', isHuman: false },
    ],
    target: 50,
    by: 'w',
    seed: [seed, 77],
  });
}

/** Plays one hand out with these levels; returns the finished state. */
function playHand(levels: Difficulty[], seed: number, check = true): GameState {
  const rng = rngFrom(seed * 7 + 1);
  let s = game(seed);
  const first = seed % 2;
  s = { ...s, toAct: first, leader: first, starter: first, turnUid: s.players[first].uid };
  for (let turns = 0; s.phase === 'playing'; turns++) {
    if (turns > 60) throw new Error('hand did not end');
    const seat = s.toAct as number;
    const d = decide(s, levels[seat], rng);
    if (check) expect(legal(s)).toContain(d.card);
    const r = applyMove(s, toMove(d), s.players[seat].uid);
    if (!r.ok) throw new Error(`${levels[seat]}: ${r.error}`);
    s = r.state;
    if (check) expect(normalize(JSON.parse(JSON.stringify(s)))).toEqual(s);
  }
  return s;
}

/** Of `hands` hands (seats alternating), the share `strong` won against `weak`. */
function rate(weak: Difficulty, strong: Difficulty, hands: number): number {
  let wins = 0;
  for (let seed = 0; seed < hands; seed++) {
    const strongSeat = seed % 2;
    const levels: Difficulty[] = strongSeat === 0 ? [strong, weak] : [weak, strong];
    // The deal repeats for both seatings, so the luck of the cards evens out.
    const s = playHand(levels, Math.floor(seed / 2) * 2 + 1000, false);
    if (handWinner(s) === strongSeat) wins++;
  }
  return wins / hands;
}

describe('cats', () => {
  test('always play a legal card, at every level, to the end of a hand', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      for (let seed = 1; seed < 4; seed++) playHand([level, level], seed);
    }
  }, 60_000);

  test('the solver counts tricks exactly in a small ending', () => {
    // Trumps are bells. W leads, holding fA and b2; X holds fK and f3.
    // Leading fA wins it, then b2 wins the second (X has no bells): 2 tricks.
    const used = ['fA', 'b2', 'fK', 'f3'];
    const rest = freshDeck().filter((c) => !used.includes(c));
    const base = game(1);
    const s: GameState = {
      ...base,
      players: [
        { ...base.players[0], hand: 'fAb2', shown: '' },
        { ...base.players[1], hand: 'fKf3', shown: '' },
      ],
      stock: '',
      played: rest.join(''),
      trick: '',
      trump: 'b',
      leader: 0,
      toAct: 0,
      turnUid: 'w',
    };
    // played must be a whole number of tricks for normalize; this one is 48 cards = 24 tricks.
    const fixed: GameState = { ...s, players: [{ ...s.players[0], tricks: 6 }, { ...s.players[1], tricks: 5 }] };
    expect(normalize(fixed)).not.toBeNull();
    const scored = Object.fromEntries((solve(fixed) ?? []).map((x) => [x.card, x.tricks]));
    expect(scored).toEqual({ fA: 2, b2: 2 });
    // Both take both tricks; it keeps the trump back.
    expect(decide(fixed, 'hard', rngFrom(1)).card).toBe('fA');
  });

  test('only see what a player at the table sees', () => {
    // Swapping the other hand for a different one with the same shown cards does not change a medium cat's play.
    const s = game(3);
    const d1 = decide(s, 'medium', rngFrom(5));
    const swapped: GameState = {
      ...s,
      // Keep the face-up card where it is; swap their hand for the 13 under it.
      players: [s.players[0], { ...s.players[1], hand: s.stock.slice(2, 28) }],
      stock: s.stock.slice(0, 2) + s.players[1].hand + s.stock.slice(28),
    };
    expect(decide(swapped, 'medium', rngFrom(5))).toEqual(d1);
    expect(split(swapped.stock).length).toBe(26);
  });

  test('the solver agrees with plain minimax over the engine, five cards from the end', () => {
    const step = (s: GameState, card: string) => {
      const r = applyMove(s, { kind: 'play', card }, s.players[s.toAct as number].uid);
      if (!r.ok) throw new Error(r.error);
      return r.state;
    };
    const naive = (s: GameState, me: number): number => {
      if (s.phase !== 'playing') return s.players[me].tricks;
      const vals = legal(s).map((c) => naive(step(s, c), me));
      return s.toAct === me ? Math.max(...vals) : Math.min(...vals);
    };
    for (let seed = 0; seed < 12; seed++) {
      let s = game(seed);
      const rng = rngFrom(seed);
      while (s.players[s.toAct as number].hand.length / 2 > 5 || s.stock.length > 0) {
        s = step(s, decide(s, 'medium', rng).card);
      }
      const me = s.toAct as number;
      const base = s.players[me].tricks;
      for (const { card, tricks } of solve(s) ?? []) expect(naive(step(s, card), me) - base).toBe(tricks);
    }
  }, 60_000);

  // About 75% and 65% when tuned (400 hands, each deal played from both seats).
  test('stronger cats beat weaker ones over many hands', () => {
    expect(rate('easy', 'medium', 200)).toBeGreaterThan(0.62);
    expect(rate('medium', 'hard', 200)).toBeGreaterThan(0.55);
  }, 120_000);
});
