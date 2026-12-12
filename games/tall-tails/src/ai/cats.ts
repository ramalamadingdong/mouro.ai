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
  { id: 'marmalade', name: 'Marmalade', blurb: 'Orange tabby. Tells the truth when she can, and purrs when she can’t.' },
  { id: 'shadow', name: 'Shadow', blurb: 'Black cat. Never blinks, whatever is under the cup.' },
  { id: 'tiger', name: 'Tiger', blurb: 'Grey tabby. Remembers every claim said this round.' },
];

export const CAT_UID_PREFIX = 'cat-';

export function catById(id: string): Cat | undefined {
  return CATS.find((cat) => cat.id === id);
}
