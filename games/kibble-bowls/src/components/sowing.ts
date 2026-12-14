/**
 * The screen's replay of a scoop, kibble by kibble.
 *
 * The state only ever holds the board after a move. When the state moves on
 * by exactly one version with a `sow` or `away`, the board before it is
 * known (it was on screen), so the engine's `sow` is run again with frames
 * and the screen steps through them. Anything else — a reload, a jump of
 * several versions, a board that does not replay to the one received — just
 * shows the new board.
 *
 * The plan lives in a ref keyed by version, so an effect that re-runs (React
 * strict mode, a presence update re-rendering the table) resumes the same
 * replay instead of losing it.
 */
import { useEffect, useRef, useState } from 'react';
import { readBoard, sow, writeBoard, type GameState, type LastMove } from '@/engine';
import { stepMs } from '@/pace';

interface Plan {
  key: string;
  frames: number[][];
  ms: number;
  start: number;
}

export interface Replay {
  /** The board to draw right now. */
  board: number[];
  /** True while kibble is still being dropped. */
  replaying: boolean;
  /** The place a kibble has just been dropped in, or null. */
  drop: number | null;
}

/** About how many replay steps a scoop takes (the cat waits for them). */
export function sowSteps(m: LastMove): number {
  if ((m.kind !== 'sow' && m.kind !== 'away') || m.pit === null) return 0;
  return 1 + m.count + (m.took > 0 ? 1 : 0);
}

export function useSowReplay(state: GameState): Replay {
  const key = `${state.gameNo}:${state.version}`;
  const seen = useRef<{ key: string; state: GameState } | null>(null);
  const plan = useRef<Plan | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const before = seen.current;
    if (!before || before.key !== key) {
      plan.current = makePlan(before?.state ?? null, state, key);
      seen.current = { key, state };
    }
    const p = plan.current;
    if (!p || p.key !== key) return;
    const timer = setInterval(() => {
      setTick((n) => n + 1);
      if (Date.now() - p.start >= p.frames.length * p.ms) clearInterval(timer);
    }, p.ms / 2);
    return () => clearInterval(timer);
    // `key` identifies the state; the state object itself changes on every snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const final = readBoard(state.board);
  const p = plan.current;
  if (!p || p.key !== key) return { board: final, replaying: false, drop: null };
  const i = Math.floor((Date.now() - p.start) / p.ms);
  if (i >= p.frames.length) return { board: final, replaying: false, drop: null };
  const now = p.frames[i];
  const prev = i > 0 ? p.frames[i - 1] : null;
  let drop: number | null = null;
  if (prev) {
    // One kibble dropped: one place up by one and nothing else changed (a
    // capture or the sweep at the end moves kibble out of bowls instead).
    const changed = now.flatMap((v, k) => (v !== prev[k] ? [k] : []));
    if (changed.length === 1 && now[changed[0]] === prev[changed[0]] + 1) drop = changed[0];
  }
  return { board: now, replaying: true, drop };
}

function makePlan(before: GameState | null, state: GameState, key: string): Plan | null {
  const m = state.lastMove;
  if (!before || before.gameNo !== state.gameNo || before.version + 1 !== state.version) return null;
  if ((m.kind !== 'sow' && m.kind !== 'away') || m.pit === null) return null;
  const r = sow(readBoard(before.board), m.seat, m.pit, true);
  if (writeBoard(r.board) !== state.board) return null;
  return { key, frames: r.frames, ms: stepMs(r.frames.length), start: Date.now() };
}
