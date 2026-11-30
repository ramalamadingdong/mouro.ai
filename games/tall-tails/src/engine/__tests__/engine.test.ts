import { describe, expect, test } from 'vitest';
import {
  ANY_PLAYER,
  LADDER,
  WHISKERS,
  applyMove,
  autoClaim,
  beats,
  chanceAtLeast,
  chanceToBeat,
  claimsAbove,
  createGame,
  gameWinner,
  isRoll,
  normalize,
  rankOf,
  rollOf,
  saidList,
  throwDice,
  type GameState,
  type Move,
} from '@/engine';

const make = (n = 2, lives = 3) =>
  createGame({
    players: Array.from({ length: n }, (_, i) => ({ uid: 'abcd'[i], name: `P${i}`, isHuman: true })),
    lives,
    by: 'a',
  });

function play(state: GameState, move: Move, uid: string): GameState {
  const r = applyMove(state, move, uid);
  if (!r.ok) throw new Error(r.error);
  const back = normalize(JSON.parse(JSON.stringify(r.state)));
  expect(back).toEqual(r.state);
  return r.state;
}

/** A seed whose throw is `roll`. */
function seedFor(roll: string): number[] {
  for (let i = 0; i < 100_000; i++) if (throwDice([i, 7]) === roll) return [i, 7];
  throw new Error(`no seed for ${roll}`);
}

describe('dice', () => {
  test('the ladder has all 21 rolls once, mixed < doubles < Whiskers', () => {
    expect(LADDER).toHaveLength(21);
    expect(new Set(LADDER).size).toBe(21);
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) expect(isRoll(rollOf(a, b))).toBe(true);
    expect(rankOf('31')).toBe(0);
    expect(beats('11', '65')).toBe(true);
    expect(beats('21', '66')).toBe(true);
    expect(beats('43', '43')).toBe(false);
    expect(beats('31', null)).toBe(true);
    expect(isRoll('12')).toBe(false);
    expect(isRoll('77')).toBe(false);
    expect(claimsAbove('66')).toEqual(['21']);
    expect(claimsAbove(WHISKERS)).toEqual([]);
  });

  test('chances add up', () => {
    expect(chanceAtLeast('31')).toBe(1);
    expect(chanceAtLeast('21')).toBeCloseTo(2 / 36);
    expect(chanceToBeat(null)).toBe(1);
    expect(chanceToBeat('21')).toBe(0);
    expect(chanceToBeat('66')).toBeCloseTo(2 / 36);
  });

  test('throws are fair-ish and the same for the same seed', () => {
    expect(throwDice([1, 2, 3])).toBe(throwDice([1, 2, 3]));
    const counts = new Map<string, number>();
    for (let i = 0; i < 36_000; i++) {
      const r = throwDice([i]);
      counts.set(r, (counts.get(r) ?? 0) + 1);
    }
    expect(counts.size).toBe(21);
    expect(counts.get('66')).toBeGreaterThan(800);
    expect(counts.get('66')).toBeLessThan(1200);
    expect(counts.get('21')).toBeGreaterThan(1700);
  });
});

describe('a round', () => {
  test('roll, claim, believe, claim higher, doubt a fib', () => {
    let s = make(2);
    expect(s.phase).toBe('roll');
    expect(s.turnUid).toBe('a');
    s = play(s, { kind: 'roll', seed: seedFor('42') }, 'a');
    expect(s.phase).toBe('claim');
    expect(s.cup).toBe('42');
    expect(s.toAct).toBe(0);
    s = play(s, { kind: 'claim', value: '42' }, 'a');
    expect(s.phase).toBe('respond');
    expect(s.toAct).toBe(1);
    expect(s.claimBy).toBe(0);
    s = play(s, { kind: 'believe', seed: seedFor('31') }, 'b');
    expect(s.phase).toBe('claim');
    expect(s.cup).toBe('31');
    expect(s.toAct).toBe(1);
    expect(applyMove(s, { kind: 'claim', value: '41' }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'claim', value: '42' }, 'b').ok).toBe(false);
    s = play(s, { kind: 'claim', value: '43' }, 'b');
    expect(saidList(s.said)).toEqual([
      { seat: 0, roll: '42' },
      { seat: 1, roll: '43' },
    ]);
    s = play(s, { kind: 'doubt' }, 'a');
    expect(s.reveal).toEqual({ kind: 'doubt', cup: '31', claim: '43', claimer: 1, by: 0, loser: 1, lost: 1 });
    expect(s.players[1].lives).toBe(2);
    expect(s.phase).toBe('roll');
    expect(s.toAct).toBe(1);
    expect(s.round).toBe(2);
    expect(s.said).toBe('');
    expect(s.cup).toBeNull();
  });

  test('doubting a true claim costs the doubter; a true Whiskers costs two', () => {
    let s = make(2, 3);
    s = play(s, { kind: 'roll', seed: seedFor('55') }, 'a');
    s = play(s, { kind: 'claim', value: '44' }, 'a');
    s = play(s, { kind: 'doubt' }, 'b');
    expect(s.reveal?.loser).toBe(1);
    expect(s.players.map((p) => p.lives)).toEqual([3, 2]);
    s = play(s, { kind: 'roll', seed: seedFor('21') }, 'b');
    s = play(s, { kind: 'claim', value: '21' }, 'b');
    expect(applyMove(s, { kind: 'believe', seed: [1] }, 'a').ok).toBe(false);
    s = play(s, { kind: 'doubt' }, 'a');
    expect(s.reveal?.lost).toBe(2);
    expect(s.players.map((p) => p.lives)).toEqual([1, 2]);
    expect(s.toAct).toBe(0);
  });

  test('letting the Whiskers stand costs one and shows nothing', () => {
    let s = make(2, 3);
    s = play(s, { kind: 'roll', seed: seedFor('31') }, 'a');
    s = play(s, { kind: 'claim', value: '21' }, 'a');
    expect(applyMove(s, { kind: 'yield' }, 'a').ok).toBe(false);
    s = play(s, { kind: 'yield' }, 'b');
    expect(s.reveal).toEqual({ kind: 'yield', cup: null, claim: '21', claimer: 0, by: 1, loser: 1, lost: 1 });
    expect(s.players[1].lives).toBe(2);
  });

  test('yield only on the Whiskers; out-of-turn and out-of-phase moves are refused', () => {
    let s = make(3);
    expect(applyMove(s, { kind: 'roll', seed: [1] }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'claim', value: '31' }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'doubt' }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'rematch' }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'roll', seed: [] }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'roll', seed: [1] }, 'z').ok).toBe(false);
    s = play(s, { kind: 'roll', seed: [1] }, 'a');
    expect(applyMove(s, { kind: 'roll', seed: [1] }, 'a').ok).toBe(false);
    expect(applyMove(s, { kind: 'claim', value: '12' }, 'a').ok).toBe(false);
    s = play(s, { kind: 'claim', value: '51' }, 'a');
    expect(applyMove(s, { kind: 'yield' }, 'b').ok).toBe(false);
    expect(applyMove(s, { kind: 'doubt' }, 'c').ok).toBe(false);
  });

  test('a game to the end with three players: the out cat is skipped, the last one wins, rematch', () => {
    let s = make(3, 1);
    // a fibs, b lifts: a is out.
    s = play(s, { kind: 'roll', seed: seedFor('31') }, 'a');
    s = play(s, { kind: 'claim', value: '65' }, 'a');
    s = play(s, { kind: 'doubt' }, 'b');
    expect(s.players[0].lives).toBe(0);
    expect(s.toAct).toBe(1); // the loser is out, so the next one along starts
    s = play(s, { kind: 'roll', seed: seedFor('31') }, 'b');
    s = play(s, { kind: 'claim', value: '32' }, 'b');
    expect(s.toAct).toBe(2);
    s = play(s, { kind: 'believe', seed: seedFor('41') }, 'c');
    s = play(s, { kind: 'claim', value: '41' }, 'c');
    expect(s.toAct).toBe(1); // a is skipped
    s = play(s, { kind: 'doubt' }, 'b');
    expect(s.phase).toBe('gameover');
    expect(s.turnUid).toBe(ANY_PLAYER);
    expect(gameWinner(s)).toBe(2);
    expect(applyMove(s, { kind: 'roll', seed: [1] }, 'c').ok).toBe(false);
    s = play(s, { kind: 'rematch' }, 'a');
    expect(s.players.map((p) => p.lives)).toEqual([1, 1, 1]);
    expect(s.toAct).toBe(1);
    expect(s.gameNo).toBe(2);
    expect(s.reveal).toBeNull();
  });
});

describe('away', () => {
  test('rolls and claims for the absent player, or lifts the cup, and marks them', () => {
    let s = make(2);
    expect(applyMove(s, { kind: 'away', seed: [1] }, 'a').ok).toBe(false);
    s = play(s, { kind: 'away', seed: seedFor('52') }, 'b');
    expect(s.phase).toBe('respond');
    expect(s.claim).toBe('52');
    expect(s.players[0].sitOut).toBe(true);
    expect(s.lastMove).toMatchObject({ kind: 'away', seat: 0, value: '52', by: 'b' });
    s = play(s, { kind: 'believe', seed: seedFor('31') }, 'b');
    s = play(s, { kind: 'claim', value: '53' }, 'b');
    s = play(s, { kind: 'away', seed: [9] }, 'b');
    expect(s.reveal?.kind).toBe('doubt');
    expect(s.reveal?.by).toBe(0);
    expect(s.reveal?.loser).toBe(1);
    // Their own next move clears the mark.
    s = play(s, { kind: 'roll', seed: [3] }, 'b');
    s = play(s, { kind: 'claim', value: s.cup! }, 'b');
    s = play(s, { kind: 'believe', seed: [4] }, 'a');
    expect(s.players[0].sitOut).toBe(false);
  });

  test('autoClaim says the truth when it beats the bar, else the smallest fib', () => {
    const s = { ...make(2), phase: 'claim' as const, cup: '43', claim: '42', claimBy: 1, said: '142' };
    expect(autoClaim(s)).toBe('43');
    expect(autoClaim({ ...s, claim: '61', said: '161' })).toBe('62');
  });
});

describe('normalize', () => {
  test('accepts a fresh game, refuses broken ones', () => {
    const s = make(2);
    expect(normalize(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(normalize(null)).toBeNull();
    expect(normalize({ ...s, config: { lives: 10 } })).toBeNull();
    expect(normalize({ ...s, players: [{ ...s.players[0], lives: 4 }, s.players[1]] })).toBeNull();
    expect(normalize({ ...s, cup: '43' })).toBeNull(); // a cup in the roll phase
    expect(normalize({ ...s, phase: 'respond', cup: '43' })).toBeNull(); // nothing claimed
    const r = { ...s, phase: 'respond', cup: '43', claim: '52', claimBy: 0, said: '052', toAct: 1, turnUid: 'b' };
    expect(normalize(r)).not.toBeNull();
    expect(normalize({ ...r, said: '152' })).toBeNull(); // wrong teller
    expect(normalize({ ...r, said: '053052' })).toBeNull(); // claims must climb
    expect(normalize({ ...r, claim: '12' })).toBeNull();
    expect(normalize({ ...r, toAct: 0, turnUid: 'a' })).toBeNull(); // judging your own claim
    expect(normalize({ ...s, phase: 'gameover', toAct: null })).toBeNull(); // two cats left
    expect(normalize({ ...s, players: [{ ...s.players[0], lives: 0 }, s.players[1]] })).toBeNull();
  });

  test('reads dropped empty fields as empty', () => {
    const s = make(2);
    const wire = JSON.parse(JSON.stringify(s));
    delete wire.cup;
    delete wire.claim;
    delete wire.claimBy;
    delete wire.said;
    delete wire.reveal;
    delete wire.lastMove.value;
    expect(normalize(wire)).toEqual(s);
  });
});
