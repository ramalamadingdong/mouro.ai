/**
 * How a computer cat takes its turn. Depends only on the engine, reads legality
 * only from `legalCategories`, and never sees a roll before it happens: the
 * seed is attached by the app shell after the decision is made.
 *
 *  - easy    keeps whichever face it has most of, gets bored after its second
 *            roll, and takes a straight or full house only when one lands.
 *            Scores the most points it can right now. (Averages about 155.)
 *  - medium  works out the odds one roll ahead, but still just wants the most
 *            points right now, so it burns Chance early. (About 215.)
 *  - hard    works out the odds through every remaining roll, compares each box
 *            with what that box usually earns, and plays for the upper bonus.
 *            (About 240; perfect play averages about 254.)
 *
 * Medium and hard run an exact expected-value search over the rest of THIS
 * turn: a finished roll is worth its best box, and a set of kept dice is worth
 * the average over every way the other dice can land. Future turns are not
 * searched; `PAR` stands in for them.
 */
import {
  RULES,
  UPPER_CATEGORIES,
  counts,
  isLower,
  isYahtzee,
  legalCategories,
  previewFor,
  type Category,
  type GameState,
} from '@/engine';

export type Difficulty = 'easy' | 'medium' | 'hard';

/** A move without its seed: randomness lives outside the AI. */
export type Decision = { kind: 'roll'; keep: number[] } | { kind: 'score'; category: Category };

/** Roughly what a good player averages in each box: the cost of using it up. */
const PAR: Record<Category, number> = {
  ones: 2,
  twos: 5,
  threes: 8.5,
  fours: 12,
  fives: 15.5,
  sixes: 19,
  threeKind: 21.5,
  fourKind: 13,
  fullHouse: 22.5,
  smallStraight: 29.5,
  largeStraight: 32.5,
  yahtzee: 17,
  chance: 22,
};

/** What a point above or below three-of-each-face is worth toward the bonus. */
const BONUS_WEIGHT = 0.8;

/** Easy never uses its last roll. */
const EASY_ROLLS = 2;

/** Gains smaller than this are rounding noise, not a reason to re-roll. */
const EPSILON = 1e-9;

/** 6^(face - 1), indexed by face. */
const FACE_KEY = [0, 1, 6, 36, 216, 1296, 7776];

/** Order-free key for a set of dice: how many of each face, in base 6. */
function keyOf(dice: readonly number[]): number {
  let key = 0;
  for (const d of dice) key += FACE_KEY[d];
  return key;
}

/** True while the upper bonus is neither banked nor out of reach. */
function bonusInPlay(state: GameState): boolean {
  const card = state.cards[state.turn];
  let have = 0;
  let possible = 0;
  UPPER_CATEGORIES.forEach((cat, i) => {
    const value = card[cat];
    if (value === null) possible += (i + 1) * RULES.DICE;
    else have += value;
  });
  return have < RULES.UPPER_BONUS_AT && have + possible >= RULES.UPPER_BONUS_AT;
}

/** The best box for a finished roll, and what taking it is worth. */
function bestBox(
  state: GameState,
  dice: number[],
  level: Difficulty,
  chasingBonus: boolean,
): { category: Category; value: number } {
  const after: GameState = { ...state, phase: 'decide', dice };
  const seat = state.turn;
  let best: { category: Category; value: number } | null = null;
  for (const category of legalCategories(after, seat)) {
    const points = previewFor(after, seat, category);
    let value = points;
    if (level === 'hard') {
      value -= PAR[category];
      const face = (UPPER_CATEGORIES as readonly Category[]).indexOf(category) + 1;
      if (chasingBonus && face > 0) value += (points - face * 3) * BONUS_WEIGHT;
    }
    if (best === null || value > best.value) best = { category, value };
  }
  // Unreachable in a live game: the seat on turn always has a legal box.
  if (best === null) return { category: 'chance', value: 0 };
  if (isYahtzee(dice) && state.cards[seat].yahtzee === RULES.YAHTZEE) best.value += RULES.YAHTZEE_BONUS;
  return best;
}

/** Easy's whole plan: hold the commonest face (the higher one on a tie). */
function chase(dice: number[]): number[] {
  const c = counts(dice);
  let face = 1;
  for (let f = 2; f <= RULES.FACES; f++) if (c[f] >= c[face]) face = f;
  return dice.flatMap((d, i) => (d === face ? [i] : []));
}

/** Every subset of a roll, as index lists, biggest first so ties keep more dice. */
const KEEPS: readonly number[][] = Array.from({ length: 1 << RULES.DICE }, (_, mask) =>
  Array.from({ length: RULES.DICE }, (_, i) => i).filter((i) => mask & (1 << i)),
).sort((a, b) => b.length - a.length);

/** The decision for the seat on turn. The game must not be over. */
export function decide(state: GameState, level: Difficulty): Decision {
  if (state.phase === 'roll') return { kind: 'roll', keep: [] };

  const chasingBonus = bonusInPlay(state);
  const rollsLeft = RULES.ROLLS_PER_TURN - state.rollsUsed;

  if (level === 'easy') {
    const box = bestBox(state, state.dice, level, chasingBonus);
    const keep = chase(state.dice);
    const made = box.value >= RULES.FULL_HOUSE && isLower(box.category) && box.category !== 'chance';
    if (state.rollsUsed < EASY_ROLLS && !made && keep.length < RULES.DICE) return { kind: 'roll', keep };
    return { kind: 'score', category: box.category };
  }

  const stand = new Map<number, number>();
  const standing = (dice: number[]): number => {
    const key = keyOf(dice);
    let value = stand.get(key);
    if (value === undefined) {
      value = bestBox(state, dice, level, chasingBonus).value;
      stand.set(key, value);
    }
    return value;
  };

  // memo[r] holds the worth of a kept set when, once re-rolled, r rolls remain.
  const memo: Map<number, number>[] = [];
  const keeping = (kept: number[], rollsAfter: number): number => {
    if (kept.length === RULES.DICE) return rolled(kept, rollsAfter);
    const cache = (memo[rollsAfter] ??= new Map());
    const key = keyOf(kept);
    let value = cache.get(key);
    if (value === undefined) {
      value = 0;
      for (let face = 1; face <= RULES.FACES; face++) value += keeping([...kept, face], rollsAfter);
      value /= RULES.FACES;
      cache.set(key, value);
    }
    return value;
  };
  const settled: Map<number, number>[] = [];
  const rolled = (dice: number[], rollsLeft: number): number => {
    if (rollsLeft === 0) return standing(dice);
    const cache = (settled[rollsLeft] ??= new Map());
    const key = keyOf(dice);
    let value = cache.get(key);
    if (value === undefined) {
      value = search(dice, rollsLeft).value;
      cache.set(key, value);
    }
    return value;
  };
  /** Best dice to keep from a roll, with keeping all five meaning "score now". */
  const search = (dice: number[], rollsLeft: number): { keep: number[]; value: number } => {
    let best = { keep: KEEPS[0], value: standing(dice) };
    for (const keep of KEEPS) {
      if (keep.length === RULES.DICE) continue;
      const value = keeping(keep.map((i) => dice[i]), rollsLeft - 1);
      if (value > best.value + EPSILON) best = { keep, value };
    }
    return best;
  };

  if (rollsLeft > 0) {
    const { keep } = search(state.dice, level === 'hard' ? rollsLeft : 1);
    if (keep.length < RULES.DICE) return { kind: 'roll', keep: [...keep] };
  }
  return { kind: 'score', category: bestBox(state, state.dice, level, chasingBonus).category };
}
