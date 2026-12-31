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
  { id: 'marmalade', name: 'Ziggy', blurb: 'Orange tabby. Likes any dice that roll off the table.' },
  { id: 'shadow', name: 'Onyx', blurb: 'Black cat. Sits on the scorecard while you count.' },
  { id: 'tiger', name: 'Jasper', blurb: 'Grey tabby. Watches every die until it stops.' },
];

export const CAT_UID_PREFIX = 'cat-';

export function isCatUid(uid: string): boolean {
  return uid.startsWith(CAT_UID_PREFIX);
}
