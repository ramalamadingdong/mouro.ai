/**
 * How a computer cat picks its move. Depends only on the engine.
 *
 * Every level measures a family by how far its kittens still have to go to
 * their bed (across plus down, a kitten deep in the bed counting as nearer).
 * They differ in how carefully they use it:
 *
 *  - easy    usually takes a move that gets somewhere, picked from the better
 *            few, sometimes any move at all, and does not mind stragglers;
 *  - medium  always fills its bed when it can, and otherwise takes the move
 *            that gains the most, nudged towards bringing up the kitten
 *            furthest behind;
 *  - hard    medium, but looks at what each move sets up: of the best few
 *            moves it prefers the one after which its own NEXT move goes
 *            furthest (lining kittens up as stepping stones), and minds
 *            stragglers more.
 *
 * `rng` is passed in so tests can be deterministic; the app passes Math.random.
 */
import { EMPTY, bedFilled, distanceHome, hopsFor, legalHops, type GameState, type Hop } from '@/engine';

export type Difficulty = 'easy' | 'medium' | 'hard';

const pick = <T,>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length) % list.length];

function moved(cells: string, hop: Hop, mark: string): string {
  const out = Array.from(cells);
  out[hop.from] = EMPTY;
  out[hop.to] = mark;
  return out.join('');
}

/**
 * How good `cells` is for `seat`: minus the squares to go, minus a penalty
 * for the kitten furthest behind (a family only finishes when its last
 * kitten does).
 */
function worth(cells: string, size: number, seat: number, straggle: number): number {
  const mark = String(seat);
  let total = 0;
  let worst = 0;
  for (let cell = 0; cell < cells.length; cell++) {
    if (cells[cell] !== mark) continue;
    const d = distanceHome(size, cell, seat);
    total += d;
    if (d > worst) worst = d;
  }
  return -total - straggle * worst;
}

interface Scored {
  hop: Hop;
  score: number;
  after: string;
}

/** The move this cat makes. The state must have a cat on turn with a move to make. */
export function decide(state: GameState, difficulty: Difficulty, rng: () => number): Hop {
  const seat = state.toAct ?? 0;
  const size = state.config.size;
  const n = state.players.length;
  const mark = String(seat);
  const hops = legalHops(state);

  const win = hops.filter((h) => bedFilled(moved(state.cells, h, mark), size, n, seat, state.turn + 1));
  const straggle = difficulty === 'hard' ? 0.8 : difficulty === 'medium' ? 0.4 : 0;
  const scored: Scored[] = hops
    .map((hop) => {
      const after = moved(state.cells, hop, mark);
      return { hop, after, score: worth(after, size, seat, straggle) + rng() * 0.01 };
    })
    .sort((a, b) => b.score - a.score);

  if (difficulty === 'easy') {
    if (win.length > 0 && rng() < 0.8) return pick(win, rng);
    if (rng() < 0.15) return pick(hops, rng);
    return pick(scored.slice(0, 5), rng).hop;
  }

  if (win.length > 0) return pick(win, rng);
  if (difficulty === 'medium') return scored[0].hop;

  // hard: what does each of the best few moves set up for the next turn?
  let best = scored[0];
  let bestValue = -Infinity;
  for (const s of scored.slice(0, 14)) {
    let follow = s.score;
    for (const next of hopsFor(s.after, size, n, seat)) {
      const v = worth(moved(s.after, next, mark), size, seat, straggle);
      if (v > follow) follow = v;
    }
    const value = s.score + 0.7 * follow;
    if (value > bestValue) {
      bestValue = value;
      best = s;
    }
  }
  return best.hop;
}
