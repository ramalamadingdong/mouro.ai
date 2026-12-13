/**
 * How the computer cats choose a paw. Depends only on the engine.
 *
 * Every cat lists the same candidate paws: each loose thing, sent towards the
 * edges and corners with just enough speed to stop in one of the scoring
 * bands, plus a shove at any rival's thing that is teetering. What differs is
 * how they judge a candidate:
 *
 *  - easy   looks at a handful of candidates, imagines each going exactly as
 *           aimed, and loves the edge: it is the cat that loses the vase.
 *  - medium looks at all of them, but still imagines each going exactly as
 *           aimed, so it parks on the very edge and sometimes goes over.
 *  - hard   imagines each paw several ways (harder, softer, off line, as the
 *           wobble allows) and takes the best on average, so it knows when
 *           the edge is not worth it.
 *
 * The paw returned is the AIM. The caller adds the wobble every paw gets
 * (`wobble` in the engine), scaled by `aimScale` for the difficulty.
 */
import {
  MAX_SPEED,
  MIN_SPEED,
  SMASH_POINTS,
  TABLE,
  WOBBLE,
  ZONES,
  kindOf,
  slide,
  standing,
  thingsOf,
  type GameState,
  type Thing,
} from '@/engine';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface Paw {
  thing: number;
  vx: number;
  vy: number;
}

/** How much more than the usual wobble each difficulty's paw gets. */
export const AIM_SCALE: Record<Difficulty, number> = { easy: 2.2, medium: 1.2, hard: 1 };

const DIRECTIONS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7071, 0.7071],
  [-0.7071, 0.7071],
  [0.7071, -0.7071],
  [-0.7071, -0.7071],
];

/** How far from (x, y) to the edge of the table along the unit direction (dx, dy). */
function rayToEdge(x: number, y: number, dx: number, dy: number): number {
  let best = Infinity;
  if (dx > 0) best = Math.min(best, (TABLE.W - x) / dx);
  if (dx < 0) best = Math.min(best, -x / dx);
  if (dy > 0) best = Math.min(best, (TABLE.H - y) / dy);
  if (dy < 0) best = Math.min(best, -y / dy);
  return best;
}

const speedFor = (distance: number, grip: number): number =>
  Math.min(MAX_SPEED, Math.max(MIN_SPEED + 20, Math.sqrt(2 * grip * Math.max(0, distance))));

/** Every paw worth thinking about. */
export function candidates(things: readonly Thing[], seat: number): Paw[] {
  const out: Paw[] = [];
  // Aim for the middle of each band, measured back from the edge along the line of the paw.
  const stops = [ZONES[0].within / 2, (ZONES[0].within + ZONES[1].within) / 2, (ZONES[1].within + ZONES[2].within) / 2];
  things.forEach((t, thing) => {
    if (!t.on || t.owner !== null) return;
    const grip = kindOf(t.kind).grip;
    for (const [dx, dy] of DIRECTIONS) {
      const toEdge = rayToEdge(t.x, t.y, dx, dy);
      // A diagonal meets the edge at an angle, so the same depth is a longer way back.
      const slant = Math.max(Math.abs(dx), Math.abs(dy));
      for (const back of stops) {
        const speed = speedFor(toEdge - back / slant, grip);
        out.push({ thing, vx: Math.round(dx * speed), vy: Math.round(dy * speed) });
      }
    }
    // Shove a rival's teetering thing: straight at it, hard enough to arrive with plenty left.
    things.forEach((target) => {
      if (!target.on || target.owner === null || target.owner === seat) return;
      const dx = target.x - t.x;
      const dy = target.y - t.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d === 0) return;
      for (const extra of [150, 400]) {
        const speed = speedFor(d + extra, grip);
        out.push({ thing, vx: Math.round((dx / d) * speed), vy: Math.round((dy / d) * speed) });
      }
    });
  });
  return out;
}

/** My points minus the average of everyone else's, if `paw` goes exactly as given. */
function outcome(things: readonly Thing[], seat: number, players: number, paw: Paw): number {
  const done = slide(things, paw.thing, paw.vx, paw.vy, false);
  const after = done.things.map((t, i) => (i === paw.thing && t.on ? { ...t, owner: seat } : t));
  const stand = standing(after, players);
  let smashed = 0;
  for (const i of done.fell) smashed += SMASH_POINTS * kindOf(things[i].kind).worth;
  let others = 0;
  for (let i = 0; i < players; i++) if (i !== seat) others += stand[i] + smashed;
  return stand[seat] - others / Math.max(1, players - 1);
}

/** The same paw, the ways the wobble could send it: [speed factor, turn]. */
const WAYS: readonly [number, number][] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0.6, 1],
  [0.6, -1],
  [-0.6, 1],
  [-0.6, -1],
];

function turned(paw: Paw, speedShare: number, turn: number): Paw {
  const k = 1 + speedShare * WOBBLE.speed;
  const a = turn * WOBBLE.turn;
  // Small angles: cos ≈ 1 − a²/2, sin ≈ a. Good to a hair, and no trigonometry.
  const c = 1 - (a * a) / 2;
  return { thing: paw.thing, vx: (paw.vx * c - paw.vy * a) * k, vy: (paw.vx * a + paw.vy * c) * k };
}

/**
 * Choose a paw for the seat on turn, or null if there is nothing to paw.
 * `rand` is 0–1 and only breaks ties and picks what the easy cat looks at.
 */
export function decide(state: GameState, difficulty: Difficulty, rand: () => number): Paw | null {
  const seat = state.toAct;
  if (seat === null || state.phase !== 'playing') return null;
  const things = thingsOf(state);
  const n = state.players.length;
  let options = candidates(things, seat);
  if (options.length === 0) return null;

  if (difficulty === 'easy') {
    // A handful, picked at random.
    const few: Paw[] = [];
    for (let i = 0; i < 5; i++) few.push(options[Math.floor(rand() * options.length)]);
    options = few;
  }

  let best: Paw | null = null;
  let bestValue = -Infinity;
  for (const paw of options) {
    let value: number;
    if (difficulty === 'hard') {
      value = 0;
      for (const [k, a] of WAYS) value += outcome(things, seat, n, turned(paw, k, a));
      value /= WAYS.length;
    } else {
      value = outcome(things, seat, n, paw);
    }
    value += rand() * 0.01;
    if (value > bestValue) {
      bestValue = value;
      best = paw;
    }
  }
  return best;
}
