/**
 * The computer players. You play one of them; which one sets how well it
 * plays. Their faces are drawn by `components/avatar.tsx` from the same ids.
 * Data only.
 */
import type { Difficulty } from './decide';

export interface Cat {
  id: string;
  name: string;
  level: Difficulty;
  /** One line for the setup screen. */
  blurb: string;
}

export const CATS: readonly Cat[] = [
  { id: 'tiger', name: 'Tiger', level: 'easy', blurb: 'Grey tabby kitten. Scoops whichever bowl smells best.' },
  { id: 'marmalade', name: 'Marmalade', level: 'medium', blurb: 'Orange tabby. Looks a few scoops ahead.' },
  { id: 'shadow', name: 'Shadow', level: 'hard', blurb: 'Black cat. Counts every kibble, and never misses a free turn.' },
];

export const CAT_UID_PREFIX = 'cat-';

export function catById(id: string): Cat | undefined {
  return CATS.find((cat) => cat.id === id);
}

export function catForLevel(level: Difficulty): Cat {
  return CATS.find((cat) => cat.level === level) ?? CATS[1];
}
