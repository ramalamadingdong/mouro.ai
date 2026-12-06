/**
 * The pictures on the cards. Data only; `components/card-art.tsx` draws them.
 * A table of N pairs uses the first N.
 */

export interface Picture {
  /** One letter, `a`–`r`, as stored in `deck`. */
  id: string;
  name: string;
  /** With its article, for "turned over a mouse". */
  one: string;
  /** For "a pair of mice". */
  many: string;
}

export const PICTURES: readonly Picture[] = [
  { id: 'a', name: 'Fish', one: 'a fish', many: 'fish' },
  { id: 'b', name: 'Ball of yarn', one: 'a ball of yarn', many: 'balls of yarn' },
  { id: 'c', name: 'Mouse', one: 'a mouse', many: 'mice' },
  { id: 'd', name: 'Bell', one: 'a bell', many: 'bells' },
  { id: 'e', name: 'Paw print', one: 'a paw print', many: 'paw prints' },
  { id: 'f', name: 'Bowl of milk', one: 'a bowl of milk', many: 'bowls of milk' },
  { id: 'g', name: 'Feather', one: 'a feather', many: 'feathers' },
  { id: 'h', name: 'Cardboard box', one: 'a cardboard box', many: 'cardboard boxes' },
  { id: 'i', name: 'Catnip sprig', one: 'a sprig of catnip', many: 'sprigs of catnip' },
  { id: 'j', name: 'Fish bone', one: 'a fish bone', many: 'fish bones' },
  { id: 'k', name: 'Bird', one: 'a bird', many: 'birds' },
  { id: 'l', name: 'Butterfly', one: 'a butterfly', many: 'butterflies' },
  { id: 'm', name: 'Moon', one: 'a moon', many: 'moons' },
  { id: 'n', name: 'Heart', one: 'a heart', many: 'hearts' },
  { id: 'o', name: 'Star', one: 'a star', many: 'stars' },
  { id: 'p', name: 'Cushion', one: 'a cushion', many: 'cushions' },
  { id: 'q', name: 'Collar', one: 'a collar', many: 'collars' },
  { id: 'r', name: 'Cat face', one: 'a cat face', many: 'cat faces' },
];

export const MAX_PAIRS = PICTURES.length;

export function pictureName(id: string): string {
  return PICTURES.find((p) => p.id === id)?.name ?? 'Card';
}

/** "a mouse" (`one`) or "mice" (`many`), for sentences. */
export function pictureWords(id: string, form: 'one' | 'many'): string {
  const p = PICTURES.find((q) => q.id === id);
  return p ? p[form] : form === 'one' ? 'a card' : 'cards';
}

/** Grid shape for a table: columns × rows. */
export function gridOf(pairs: number): { cols: number; rows: number } {
  if (pairs <= 8) return { cols: 4, rows: 4 };
  if (pairs <= 12) return { cols: 4, rows: 6 };
  return { cols: 6, rows: 6 };
}
