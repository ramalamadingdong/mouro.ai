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
  { id: 'marmalade', name: 'Marmalade', blurb: 'Orange tabby. Looks you in the eye while she does it.' },
  { id: 'shadow', name: 'Shadow', blurb: 'Black cat. Three in the morning is her best time.' },
  { id: 'tiger', name: 'Tiger', blurb: 'Grey tabby. Has never once been sorry about a vase.' },
];

export const CAT_UID_PREFIX = 'cat-';

export function catById(id: string): Cat | undefined {
  return CATS.find((cat) => cat.id === id);
}
