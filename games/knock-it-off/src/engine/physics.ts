/**
 * What happens when a thing is pawed: it slides, slows, bumps other things,
 * and anything whose centre leaves the table falls.
 *
 * Deterministic on purpose. Only + − × ÷ and Math.sqrt are used (every engine
 * rounds those the same way), the step is fixed, and the result is rounded to
 * whole table units, so every client that replays a paw sees the same slide
 * and lands on the table that was written to the room.
 */
import { MAX_SPEED, TABLE, kindOf, type Thing } from './things';

/** Simulation steps per second. */
export const HZ = 120;
const DT = 1 / HZ;
/** How bouncy a bump is: 1 would be billiard balls, 0 lumps of clay. */
const BOUNCE = 0.55;
/** A slide can never last longer than this many steps (a little over four seconds). */
const MAX_STEPS = HZ * 4 + 60;

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  on: boolean;
  /** Step at which it went over the edge, or -1. */
  fellAt: number;
}

export interface Slide {
  /** Where everything ends up, rounded to whole units. */
  things: Thing[];
  /** Indexes of the things that went over the edge, in the order they fell. */
  fell: number[];
  /** Positions at every step, for drawing: `frames[step][thing]` is `[x, y]`, or null once it has fallen. */
  frames: ([number, number] | null)[][];
  /** How long the slide lasts, in milliseconds. */
  ms: number;
}

/** Clamp a velocity to what a paw can do. */
export function clampSpeed(vx: number, vy: number): [number, number] {
  const speed = Math.sqrt(vx * vx + vy * vy);
  if (speed <= MAX_SPEED || speed === 0) return [vx, vy];
  const k = MAX_SPEED / speed;
  return [vx * k, vy * k];
}

/** How far a thing sent off at `speed` slides if it meets nothing. */
export const reach = (speed: number, grip: number): number => (speed * speed) / (2 * grip);

/**
 * Slide thing `index` off with velocity (vx, vy) and let everything settle.
 * `keepFrames` false skips recording the frames (the computer cats try many
 * paws in their heads).
 */
export function slide(start: readonly Thing[], index: number, vx: number, vy: number, keepFrames = true): Slide {
  const kinds = start.map((t) => kindOf(t.kind));
  const bodies: Body[] = start.map((t) => ({ x: t.x, y: t.y, vx: 0, vy: 0, on: t.on, fellAt: -1 }));
  const fell: number[] = [];
  const frames: ([number, number] | null)[][] = [];
  const snap = () => {
    if (keepFrames) frames.push(bodies.map((b) => (b.on ? [b.x, b.y] : null)));
  };

  if (bodies[index]?.on) {
    const [cx, cy] = clampSpeed(vx, vy);
    bodies[index].vx = cx;
    bodies[index].vy = cy;
  }
  snap();

  let step = 0;
  for (; step < MAX_STEPS; step++) {
    let moving = false;
    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];
      if (!b.on) continue;
      const speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (speed === 0) continue;
      const slower = speed - kinds[i].grip * DT;
      if (slower <= 0) {
        b.vx = 0;
        b.vy = 0;
        continue;
      }
      const k = slower / speed;
      b.vx *= k;
      b.vy *= k;
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      moving = true;
      if (b.x < 0 || b.x > TABLE.W || b.y < 0 || b.y > TABLE.H) {
        b.on = false;
        b.fellAt = step;
        fell.push(i);
      }
    }

    // Bumps: push overlapping things apart and swap momentum along the line between them.
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (!a.on) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (!b.on) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = kinds[i].r + kinds[j].r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2);
        // Two things on exactly the same spot: push them apart sideways.
        const nx = d === 0 ? 1 : dx / d;
        const ny = d === 0 ? 0 : dy / d;
        const ma = kinds[i].mass;
        const mb = kinds[j].mass;
        const closing = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        // Only things that are still (or moving together) are pushed apart;
        // a pair at rest must not start drifting because of a rounding overlap.
        if (closing <= 0 && d2 > (min - 2) * (min - 2)) continue;
        const overlap = min - d;
        const share = ma + mb;
        a.x -= nx * overlap * (mb / share);
        a.y -= ny * overlap * (mb / share);
        b.x += nx * overlap * (ma / share);
        b.y += ny * overlap * (ma / share);
        if (closing > 0) {
          const impulse = ((1 + BOUNCE) * closing) / (1 / ma + 1 / mb);
          a.vx -= (impulse / ma) * nx;
          a.vy -= (impulse / ma) * ny;
          b.vx += (impulse / mb) * nx;
          b.vy += (impulse / mb) * ny;
          moving = true;
        }
      }
    }
    snap();
    if (!moving) break;
  }

  const things: Thing[] = start.map((t, i) => {
    const b = bodies[i];
    if (!b.on) return { kind: t.kind, owner: null, on: false, x: 0, y: 0 };
    // Rounding must never be what tips a thing off the table.
    const x = Math.min(TABLE.W, Math.max(0, Math.round(b.x)));
    const y = Math.min(TABLE.H, Math.max(0, Math.round(b.y)));
    return { kind: t.kind, owner: t.owner, on: true, x, y };
  });
  return { things, fell, frames, ms: Math.round(((step + 1) / HZ) * 1000) };
}

/**
 * A cat's paw is not a ruler: every paw comes out a little harder or softer
 * and a little off line. `speed` is the largest change in speed (as a share),
 * `turn` the largest change in direction (radians). The forecast drawn while
 * aiming shows exactly this spread.
 */
export const WOBBLE = { speed: 0.06, turn: 0.05 } as const;

/**
 * Apply the wobble to an aimed paw. `rand` is 0–1; the caller owns the
 * randomness (the app shell passes Math.random). The result is what goes in
 * the move, so nobody else has to reproduce the trigonometry.
 */
export function wobble(vx: number, vy: number, rand: () => number, scale = 1): [number, number] {
  const k = 1 + (rand() * 2 - 1) * WOBBLE.speed * scale;
  const a = (rand() * 2 - 1) * WOBBLE.turn * scale;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const [x, y] = clampSpeed((vx * c - vy * s) * k, (vx * s + vy * c) * k);
  return [Math.trunc(x) + 0, Math.trunc(y) + 0];
}
