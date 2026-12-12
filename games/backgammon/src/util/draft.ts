/**
 * Wire format for a staged (not yet committed) turn, published so the opponent
 * can watch it. See `publishDraft` in net/rooms.ts. Pure, so it can be tested
 * without the network layer.
 */
import type { Step } from '@/engine/types';

/** Pack staged steps for the wire. A string, because RTDB prunes empty arrays. */
export function packSteps(steps: Step[]): string {
  return steps.map((s) => `${s.from}:${s.to}`).join(',');
}

/**
 * Unpack a draft from the wire. Anything malformed yields no steps — this is
 * another client's data, and the worst a bad value may do is show nothing.
 * (Legality is not checked here: `previewDraft` ignores an illegal sequence.)
 */
export function unpackSteps(packed: unknown): Step[] {
  if (typeof packed !== 'string' || packed === '') return [];
  if (!/^-?\d{1,2}:-?\d{1,2}(,-?\d{1,2}:-?\d{1,2}){0,3}$/.test(packed)) return [];
  return packed.split(',').map((pair) => {
    const [from, to] = pair.split(':').map(Number);
    return { from, to };
  });
}

/**
 * The point the stager has picked a checker up from, in their own frame, or
 * null. Published as `p` beside the steps; -1 (or anything malformed) is none.
 */
export function unpackSelected(p: unknown): number | null {
  if (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p > 24) return null;
  return p;
}

/** One checker movement the watcher sees as a draft changes. */
export interface DraftTransition {
  /** The step as staged (from → to in the stager's frame). */
  step: Step;
  /** True when this is an undo: the checker flies from `step.to` back to `step.from`. */
  reverse: boolean;
  /** The staged steps drawn while this checker is in the air. */
  before: Step[];
  /** The staged steps once it has landed. */
  after: Step[];
}

/**
 * How to get from one staged draft to the next, one checker at a time: undo
 * back to the shared prefix (last step first), then play the new steps. A
 * player who taps "Undo" is watched taking the checker back; one who undoes
 * and tries something else is watched doing both.
 */
export function draftTransitions(from: Step[], to: Step[]): DraftTransition[] {
  let k = 0;
  while (k < from.length && k < to.length && from[k].from === to[k].from && from[k].to === to[k].to) {
    k += 1;
  }
  const out: DraftTransition[] = [];
  for (let i = from.length - 1; i >= k; i -= 1) {
    out.push({ step: from[i], reverse: true, before: from.slice(0, i + 1), after: from.slice(0, i) });
  }
  for (let j = k; j < to.length; j += 1) {
    out.push({ step: to[j], reverse: false, before: to.slice(0, j), after: to.slice(0, j + 1) });
  }
  return out;
}
