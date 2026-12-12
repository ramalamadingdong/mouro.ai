/**
 * The computer players. A table with N opponents seats the first N. Their
 * faces are drawn by `components/avatar.tsx` from the same ids. Data only.
 */

export interface Cat {
  id: string;
  name: string;
  /** One line for the setup screen. */
  blurb: string;
}

export const CATS: readonly Cat[] = [
  { id: 'marmalade', name: 'Marmalade', blurb: 'Orange tabby. Never forgets where she saw a fish.' },
  { id: 'shadow', name: 'Shadow', blurb: 'Black cat. Watches every card you turn, without blinking.' },
  { id: 'tiger', name: 'Tiger', blurb: 'Grey tabby. Likes to turn the cards nobody has seen.' },
];

export const CAT_UID_PREFIX = 'cat-';

export function catById(id: string): Cat | undefined {
  return CATS.find((cat) => cat.id === id);
}
