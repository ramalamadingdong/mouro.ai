/**
 * How a computer cat takes its turn. Depends only on the engine. Kibble Bowls
 * has no hidden information, so the cats see exactly what you see.
 *
 * Every cat searches ahead with alpha-beta (a free turn is searched as the
 * same player moving again) and scores a board by the difference between the
 * dishes, plus a little for kibble still on its own side. How far it looks is
 * the level:
 *
 *  - easy    one scoop ahead, and a third of the time any bowl at all.
 *  - medium  four scoops ahead; now and then settles for its second choice.
 *  - hard    eight scoops ahead, always its best.
 *
 * Equal choices are broken at random so games differ. `rng` is passed in so
 * tests can be deterministic; the app passes Math.random.
 */
import { dishOf, legalPits, readBoard, sow, type GameState, type Move } from '@/engine';

export type Difficulty = 'easy' | 'medium' | 'hard';

/** A turn: the bowl to scoop. */
export type Decision = { kind: 'sow'; pit: number };

const LEVEL: Record<Difficulty, { depth: number; wild: number; second: number }> = {
  easy: { depth: 1, wild: 0.33, second: 0 },
  medium: { depth: 4, wild: 0, second: 0.15 },
  hard: { depth: 8, wild: 0, second: 0 },
};

/** The board from `seat`'s side: dish difference, and a nudge for kibble still on its side. */
function evaluate(b: readonly number[], seat: number): number {
  const mine = b[dishOf(seat)] - b[dishOf(1 - seat)];
  let side = 0;
  for (let k = 0; k < 6; k++) side += b[seat === 0 ? k : 7 + k] - b[seat === 0 ? 7 + k : k];
  return mine * 4 + side;
}

/** Best value for `seat` (the player to move) from board `b`, looking `depth` scoops ahead. */
function search(b: readonly number[], toMove: number, me: number, depth: number, alpha: number, beta: number): number {
  const moves = legalPits(b, toMove);
  if (depth === 0 || moves.length === 0) return evaluate(b, me);
  // Free turns and captures first: they prune the most.
  const kids = moves.map((pit) => sow(b, toMove, pit));
  kids.sort((x, y) => Number(y.again) - Number(x.again) || y.took - x.took);
  const maxing = toMove === me;
  let best = maxing ? -Infinity : Infinity;
  for (const r of kids) {
    const v = r.end
      ? evaluate(r.board, me) * 100
      : search(r.board, r.again ? toMove : 1 - toMove, me, depth - 1, alpha, beta);
    if (maxing) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (beta <= alpha) break;
  }
  return best;
}

/** Every legal bowl with its value for the player on turn, best first. Exported for tests. */
export function rankPits(state: GameState, depth: number): { pit: number; value: number }[] {
  const seat = state.toAct as number;
  const b = readBoard(state.board);
  return legalPits(b, seat)
    .map((pit) => {
      const r = sow(b, seat, pit);
      const value = r.end
        ? evaluate(r.board, seat) * 100
        : search(r.board, r.again ? seat : 1 - seat, seat, depth - 1, -Infinity, Infinity);
      return { pit, value };
    })
    .sort((x, y) => y.value - x.value);
}

const pick = <T,>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length)];

/** The decision for the cat on turn. The state must have someone on turn. */
export function decide(state: GameState, difficulty: Difficulty, rng: () => number): Decision {
  const { depth, wild, second } = LEVEL[difficulty];
  const ranked = rankPits(state, depth);
  if (ranked.length === 0) throw new Error('No move to make.');
  if (wild > 0 && rng() < wild) return { kind: 'sow', pit: pick(ranked, rng).pit };
  const top = ranked.filter((r) => r.value === ranked[0].value);
  if (second > 0 && ranked.length > top.length && rng() < second) {
    return { kind: 'sow', pit: ranked[top.length].pit };
  }
  return { kind: 'sow', pit: pick(top, rng).pit };
}

export function toMove(decision: Decision): Move {
  return decision;
}
