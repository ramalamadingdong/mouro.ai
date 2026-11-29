/**
 * Animating the opponent's STAGED turn as it changes, so the watcher sees each
 * checker they try fly to its point — and fly back when they undo it — instead
 * of the board silently snapping between positions.
 *
 * `useBoardMotion` replays a COMMITTED turn; this is the live counterpart, fed
 * by the published draft. Same timers-and-`Animated` approach, same
 * `CheckerFlyOverlay`, so the two look identical.
 */
import { useEffect, useRef, useState } from 'react';

import { OFF, ownAt } from '@/engine/board';
import { previewDraft } from '@/engine/moves';
import type { GameState, Seat, Step } from '@/engine/types';
import { draftTransitions, packSteps, type DraftTransition } from '@/util/draft';

/** Matches the committed-turn replay. */
const STEP_MS = 300;
/** How long "took a move back" stays in the banner after an undo. */
const UNDO_NOTE_MS = 1800;
/** A draft that changed by more than this many checkers just jumps. */
const MAX_ANIMATED = 8;

export interface WatchMotion {
  /** The staged steps to draw right now (lags the real draft mid-flight). */
  steps: Step[];
  /** The checker in the air, as a step in the stager's frame (already reversed for an undo). */
  flying: Step | null;
  flyingHit: boolean;
  /** The opponent undid a move a moment ago. */
  recentUndo: boolean;
}

const NONE: Step[] = [];

export function useWatchMotion(
  state: GameState,
  seat: Seat,
  /** The staged steps for THIS position, or null when not watching. */
  steps: Step[] | null,
  enabled: boolean,
): WatchMotion {
  const target = steps ?? NONE;
  const targetKey = steps ? `${state.version}|${packSteps(steps)}` : null;

  const [queue, setQueue] = useState<{ items: DraftTransition[]; k: number } | null>(null);
  const [recentUndo, setRecentUndo] = useState(false);

  // What is settled on screen: a new position starts from no staged steps.
  const settledRef = useRef<{ version: number; steps: Step[] }>({ version: -1, steps: NONE });
  const queueRef = useRef(queue);
  queueRef.current = queue;

  useEffect(() => {
    if (targetKey === null) {
      setQueue(null);
      return;
    }
    const settled =
      settledRef.current.version === state.version ? settledRef.current.steps : NONE;
    // Mid-flight, restart from the position under the checker in the air.
    const q = queueRef.current;
    const from = q && q.k < q.items.length ? q.items[q.k].before : settled;
    settledRef.current = { version: state.version, steps: target };

    const items = draftTransitions(from, target);
    if (!enabled || items.length === 0 || items.length > MAX_ANIMATED) {
      setQueue(null);
      return;
    }
    if (items.some((t) => t.reverse)) setRecentUndo(true);
    setQueue({ items, k: 0 });
    // `targetKey` captures version + steps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, enabled]);

  useEffect(() => {
    if (!queue) return;
    const t = setTimeout(() => {
      setQueue((cur) => {
        if (!cur || cur !== queue) return cur;
        return cur.k + 1 >= cur.items.length ? null : { ...cur, k: cur.k + 1 };
      });
    }, STEP_MS);
    return () => clearTimeout(t);
  }, [queue]);

  useEffect(() => {
    if (!recentUndo) return;
    const t = setTimeout(() => setRecentUndo(false), UNDO_NOTE_MS);
    return () => clearTimeout(t);
  }, [recentUndo, targetKey]);

  // The note only makes sense while there is still a staged turn to watch.
  const undoNote = recentUndo && steps !== null;

  if (queue && steps) {
    const cur = queue.items[queue.k];
    const flying = cur.reverse ? { from: cur.step.to, to: cur.step.from } : cur.step;
    let hit = false;
    if (!cur.reverse && cur.step.to !== OFF) {
      // A lone checker of the OTHER colour on the landing point, in the
      // stager's frame, is negative.
      const before = previewDraft(state, seat, cur.before);
      hit = ownAt(before.points, seat, cur.step.to) === -1;
    }
    return { steps: cur.before, flying, flyingHit: hit, recentUndo: undoNote };
  }
  return { steps: target, flying: null, flyingHit: false, recentUndo: undoNote };
}
