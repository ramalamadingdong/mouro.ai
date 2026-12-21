import { describe, expect, test } from 'vitest';
import {
  ANY_PLAYER,
  applyMove,
  autoPlay,
  beats,
  canPlay,
  createGame,
  freshDeck,
  gameWinner,
  handPoints,
  handWinner,
  legal,
  normalize,
  split,
  suitOf,
  upCard,
  type GameState,
  type Move,
} from '@/engine';

const make = (target = 5, seed = [1, 2, 3]) =>
  createGame({
    players: [
      { uid: 'a', name: 'Ann', isHuman: true },
      { uid: 'b', name: 'Bo', isHuman: true },
    ],
    target,
    by: 'a',
    seed,
  });

/** What the realtime server hands back: nulls and empty strings dropped. */
function wire(state: GameState): unknown {
  return JSON.parse(JSON.stringify(state, (_k, v) => (v === null || v === '' ? undefined : v)));
}

function play(s: GameState, move: Move, uid: string, check = true): GameState {
  const r = applyMove(s, move, uid);
  if (!r.ok) throw new Error(r.error);
  if (check) expect(normalize(wire(r.state))).toEqual(r.state);
  return r.state;
}

/** Plays the table's own card (autoPlay) for whoever is on turn until the hand ends. */
function playOut(s: GameState): GameState {
  for (let n = 0; s.phase === 'playing'; n++) {
    if (n > 60) throw new Error('hand did not end');
    const seat = s.toAct as number;
    s = play(s, { kind: 'play', card: autoPlay(s) as string }, s.players[seat].uid);
  }
  return s;
}

/** A state with these hands and stock (the rest of the deck already played), for rigged positions. */
function rig(a: string, b: string, stock: string, trump: GameState['trump'], leader = 0): GameState {
  const base = make();
  const used = new Set([...split(a), ...split(b), ...split(stock)]);
  const rest = freshDeck().filter((c) => !used.has(c));
  // With no stock, the tricks already counted must add up for normalize().
  const counted = stock.length === 0 ? rest.length / 2 - 13 : 0;
  const s: GameState = {
    ...base,
    players: [
      { ...base.players[0], hand: a, shown: '', tricks: Math.ceil(counted / 2) },
      { ...base.players[1], hand: b, shown: '', tricks: Math.floor(counted / 2) },
    ],
    stock,
    played: rest.join(''),
    trick: '',
    trump,
    leader,
    toAct: leader,
    turnUid: base.players[leader].uid,
  };
  return s;
}

describe('engine', () => {
  test('a fresh game: 13 cards each, 26 in the stock, trumps from the face-up card, seat 0 leads', () => {
    const s = make();
    expect(s.players.map((p) => p.hand.length / 2)).toEqual([13, 13]);
    expect(s.stock.length / 2).toBe(26);
    expect(s.trump).toBe(suitOf(upCard(s) as string));
    expect(s.toAct).toBe(0);
    expect(s.turnUid).toBe('a');
    expect(normalize(wire(s))).toEqual(s);
  });

  test('the same seed deals the same cards', () => {
    expect(make(5, [9, 9]).players[0].hand).toBe(make(5, [9, 9]).players[0].hand);
    expect(make(5, [9, 9]).players[0].hand).not.toBe(make(5, [9, 8]).players[0].hand);
  });

  test('beats: higher of the suit led, or a trump', () => {
    expect(beats('fK', 'fQ', 'y')).toBe(true);
    expect(beats('fQ', 'fK', 'y')).toBe(false);
    expect(beats('y2', 'fA', 'y')).toBe(true);
    expect(beats('mA', 'f2', 'y')).toBe(false);
    expect(beats('fA', 'f2', 'f')).toBe(true);
  });

  test('you must follow suit if you can', () => {
    let s = rig('fAy2', 'f3m4', '', 'b');
    s = play(s, { kind: 'play', card: 'fA' }, 'a');
    expect(legal(s)).toEqual(['f3']);
    expect(canPlay(s, 'm4')).toBe(false);
    const r = applyMove(s, { kind: 'play', card: 'm4' }, 'b');
    expect(r.ok).toBe(false);
  });

  test('out of turn, a card you do not hold, or a stranger: refused', () => {
    const s = make();
    const mine = split(s.players[0].hand)[0];
    expect(applyMove(s, { kind: 'play', card: mine }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'play', card: split(s.players[1].hand)[0] }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'play', card: mine }, 'zed').ok).toBe(false);
    expect(applyMove(s, { kind: 'deal', seed: [1] }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'rematch', seed: [1] }, 'a').ok).toBe(false);
  });

  test('while drawing: the winner takes the face-up card, the loser the one under it', () => {
    // a holds fA y2; b holds f3 m4; stock: bK (face up), b2, then two more.
    // (A rigged position, so not a whole deal: normalize() would refuse it.)
    let s = rig('fAy2', 'f3m4', 'bKb2b3b4', 'b');
    s = play(s, { kind: 'play', card: 'fA' }, 'a', false);
    expect(s.toAct).toBe(1);
    s = play(s, { kind: 'play', card: 'f3' }, 'b', false);
    expect(s.lastMove.took).toBe('bK');
    expect(s.players[0].hand).toBe('y2bK');
    expect(s.players[0].shown).toBe('bK');
    expect(s.players[1].hand).toBe('m4b2');
    expect(s.players[1].shown).toBe('');
    expect(upCard(s)).toBe('b3');
    expect(s.leader).toBe(0);
    expect(s.toAct).toBe(0);
    expect(s.players[0].tricks).toBe(0);
    // Playing a shown card takes it out of `shown` too.
    s = play(s, { kind: 'play', card: 'bK' }, 'a', false);
    expect(s.players[0].shown).toBe('');
  });

  test('trumps take the trick, and the winner leads the next', () => {
    let s = rig('fAy2', 'm3b4', '', 'b');
    s = play(s, { kind: 'play', card: 'fA' }, 'a');
    s = play(s, { kind: 'play', card: 'b4' }, 'b');
    expect(s.leader).toBe(1);
    expect(s.toAct).toBe(1);
    expect(s.players[1].tricks).toBe(5 + 1);
  });

  test('a whole hand: 26 tricks, the last 13 counted, the winner scores the tricks over six', () => {
    const s = playOut(make(50));
    expect(s.phase).toBe('handover');
    expect(s.turnUid).toBe(ANY_PLAYER);
    expect(s.players[0].tricks + s.players[1].tricks).toBe(13);
    const w = handWinner(s) as number;
    expect(s.players[w].tricks).toBeGreaterThanOrEqual(7);
    expect(s.players[w].score).toBe(s.players[w].tricks - 6);
    expect(handPoints(s)).toBe(s.players[w].tricks - 6);
    expect(s.players[1 - w].score).toBe(0);
    expect(s.played.length).toBe(104);
  });

  test('deal: next hand keeps the scores, the other seat leads; rematch resets', () => {
    let s = playOut(make(50));
    const scores = s.players.map((p) => p.score);
    expect(applyMove(s, { kind: 'play', card: 'fA' }, 'a').ok).toBe(false);
    s = play(s, { kind: 'deal', seed: [4] }, 'b');
    expect(s.round).toBe(2);
    expect(s.toAct).toBe(1);
    expect(s.players.map((p) => p.score)).toEqual(scores);
    expect(s.players.map((p) => p.tricks)).toEqual([0, 0]);
    // A second deal in a row is refused.
    expect(applyMove(s, { kind: 'deal', seed: [5] }, 'a').ok).toBe(false);
  });

  test('one-hand game: the hand winner wins the game; rematch starts from nought with seat 1 leading', () => {
    let s = playOut(make(1));
    expect(s.phase).toBe('gameover');
    expect(gameWinner(s)).toBe(handWinner(s));
    expect(applyMove(s, { kind: 'deal', seed: [1] }, 'a').ok).toBe(false);
    s = play(s, { kind: 'rematch', seed: [7] }, 'a');
    expect(s.phase).toBe('playing');
    expect(s.gameNo).toBe(2);
    expect(s.round).toBe(1);
    expect(s.toAct).toBe(1);
    expect(s.players.map((p) => p.score)).toEqual([0, 0]);
    s = playOut(s);
    s = play(s, { kind: 'rematch', seed: [8] }, 'b');
    expect(s.toAct).toBe(0);
  });

  test('every game ends: many seeds, played out by the table', () => {
    for (let seed = 1; seed < 40; seed++) {
      let s = createGame({
        players: [
          { uid: 'a', name: 'A', isHuman: true },
          { uid: 'b', name: 'B', isHuman: true },
        ],
        target: 5,
        by: 'a',
        seed: [seed],
      });
      for (let hands = 0; s.phase !== 'gameover'; hands++) {
        if (hands > 40) throw new Error('game did not end');
        s = playOut(s);
        if (s.phase === 'handover') s = play(s, { kind: 'deal', seed: [seed, hands] }, 'a');
      }
      expect(s.players.some((p) => p.score >= 5)).toBe(true);
    }
  });

  describe('away', () => {
    test('plays the lowest card that may be played, keeping trumps, and marks them sitting out', () => {
      let s = rig('fAy2b9', 'f3m4b2', '', 'b', 1);
      s = play(s, { kind: 'away' }, 'a');
      expect(s.lastMove).toMatchObject({ kind: 'away', seat: 1, card: 'f3', by: 'a' });
      expect(s.players[1].sitOut).toBe(true);
      // Their own move clears the mark.
      s = play(s, { kind: 'play', card: 'fA' }, 'a');
      s = play(s, { kind: 'play', card: 'y2' }, 'a');
      s = play(s, { kind: 'play', card: 'b2' }, 'b');
      expect(s.players[1].sitOut).toBe(false);
    });

    test('is refused for yourself, and between hands', () => {
      const s = make();
      expect(applyMove(s, { kind: 'away' }, 'a').ok).toBe(false);
      const over = playOut(make(50));
      expect(applyMove(over, { kind: 'away' }, 'a').ok).toBe(false);
    });
  });

  describe('normalize', () => {
    test('round-trips through the wire, with empty strings dropped', () => {
      const s = playOut(make(50));
      expect(normalize(wire(s))).toEqual(s);
    });

    test('refuses cards appearing, vanishing or doubled', () => {
      const s = make();
      const [c0] = split(s.players[0].hand);
      const [d0] = split(s.players[1].hand);
      expect(normalize({ ...s, players: [{ ...s.players[0], hand: s.players[0].hand.slice(2) }, s.players[1]] })).toBeNull();
      expect(
        normalize({ ...s, players: [{ ...s.players[0], hand: s.players[0].hand.slice(2) + d0 }, s.players[1]] }),
      ).toBeNull();
      expect(normalize({ ...s, stock: s.stock.slice(2) + c0 })).toBeNull();
    });

    test('refuses wrong counts: a hand too big, the wrong player on turn, tricks that do not add up', () => {
      const s = make();
      // Move a stock card into a hand (still 52 cards, but 14 in a hand).
      expect(
        normalize({
          ...s,
          players: [{ ...s.players[0], hand: s.players[0].hand + s.stock.slice(-2) }, s.players[1]],
          stock: s.stock.slice(0, -2),
        }),
      ).toBeNull();
      expect(normalize({ ...s, toAct: 1 })).toBeNull();
      expect(normalize({ ...s, players: [{ ...s.players[0], tricks: 1 }, s.players[1]] })).toBeNull();
      expect(normalize({ ...s, players: [{ ...s.players[0], shown: split(s.players[1].hand)[0] }, s.players[1]] })).toBeNull();
      expect(normalize({ ...s, phase: 'handover', toAct: null })).toBeNull();
      expect(normalize({ ...s, players: [s.players[0]] })).toBeNull();
      expect(normalize({ ...s, players: [{ ...s.players[0], score: 5 }, s.players[1]] })).toBeNull();
    });
  });
});
