/**
 * Cards as two-character strings, and hands as strings of them. Pure helpers;
 * nothing here knows about turns.
 */
import { RANKS, SUITS, type Rank, type Suit } from './types';

export const SUIT_NAMES: Record<Suit, { one: string; many: string }> = {
  f: { one: 'fish', many: 'fish' },
  y: { one: 'yarn ball', many: 'yarn' },
  m: { one: 'mouse', many: 'mice' },
  b: { one: 'bell', many: 'bells' },
};

const RANK_NAMES: Record<Rank, string> = {
  '2': 'two',
  '3': 'three',
  '4': 'four',
  '5': 'five',
  '6': 'six',
  '7': 'seven',
  '8': 'eight',
  '9': 'nine',
  T: 'ten',
  J: 'jack',
  Q: 'queen',
  K: 'king',
  A: 'ace',
};

/** One card: suit letter then rank letter. */
export const CARD_RE = /^[fymb][2-9TJQKA]$/;
/** Any run of cards, including none. Mirrored in database.rules.json. */
export const CARDS_RE = /^(?:[fymb][2-9TJQKA])*$/;

export const isSuit = (v: unknown): v is Suit => typeof v === 'string' && (SUITS as readonly string[]).includes(v);
export const isCard = (v: unknown): v is string => typeof v === 'string' && CARD_RE.test(v);

export const suitOf = (card: string): Suit => card[0] as Suit;
export const rankOf = (card: string): Rank => card[1] as Rank;
/** 0 for a two up to 12 for an ace. */
export const rankValue = (card: string): number => RANKS.indexOf(rankOf(card));

/** "the eight of fish", "the queen of mice". */
export function cardName(card: string): string {
  return `the ${RANK_NAMES[rankOf(card)]} of ${SUIT_NAMES[suitOf(card)].many}`;
}

/** "fAy8" → ["fA", "y8"]. */
export function split(cards: string): string[] {
  const out: string[] = [];
  for (let i = 0; i + 1 < cards.length; i += 2) out.push(cards.slice(i, i + 2));
  return out;
}

/** Does this run of cards contain `card`? (Aligned to card boundaries.) */
export function holds(cards: string, card: string): boolean {
  for (let i = 0; i + 1 < cards.length; i += 2) if (cards.slice(i, i + 2) === card) return true;
  return false;
}

/** The cards of `hand` with one copy of `card` taken out, or null if it is not there. */
export function without(hand: string, card: string): string | null {
  for (let i = 0; i + 1 < hand.length; i += 2) {
    if (hand.slice(i, i + 2) === card) return hand.slice(0, i) + hand.slice(i + 2);
  }
  return null;
}

/** All 52 cards in a fixed order. */
export function freshDeck(): string[] {
  const out: string[] = [];
  for (const s of SUITS) for (const r of RANKS) out.push(s + r);
  return out;
}

/** Fisher–Yates on a copy. */
export function shuffle(cards: readonly string[], rng: () => number): string[] {
  const out = cards.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

/**
 * For display: trumps first, then the other suits in suit order, each from
 * high to low.
 */
export function sortHand(cards: readonly string[], trump: Suit | null = null): string[] {
  const order = (s: Suit) => (s === trump ? -1 : SUITS.indexOf(s));
  const key = (c: string) => order(suitOf(c)) * 20 - rankValue(c);
  return cards.slice().sort((a, b) => key(a) - key(b));
}

/**
 * Which of two cards wins a trick: the led card unless the second follows
 * its suit higher, or trumps it.
 */
export function beats(second: string, led: string, trump: Suit): boolean {
  const s2 = suitOf(second);
  const s1 = suitOf(led);
  if (s2 === s1) return rankValue(second) > rankValue(led);
  return s2 === trump;
}
