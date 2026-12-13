/**
 * The things on the table: what kinds there are, how they are written into
 * the state, how a fresh table is laid, and what a spot on the table is worth.
 *
 * The table is 1000 wide and 1400 deep, in whole "table units". A thing is a
 * disc seen from above. It is ON the table while its centre is, and worth more
 * the closer its centre is to an edge.
 */
import { makeRng } from './rng';
import type { Seed } from './types';

export const TABLE = { W: 1000, H: 1400 } as const;

export type KindId = 'a' | 'b' | 'c' | 'd' | 'e';

export interface Kind {
  id: KindId;
  name: string;
  /** With an article, for sentences: "the mug". */
  the: string;
  /** Radius in table units. */
  r: number;
  /** How quickly it slows down, units per second squared. Smaller slides further. */
  grip: number;
  /** Weight, for when things bump. */
  mass: number;
  /** Points multiplier: the vase counts double, standing or smashed. */
  worth: number;
}

export const KINDS: readonly Kind[] = [
  { id: 'a', name: 'Mug', the: 'the mug', r: 58, grip: 900, mass: 1, worth: 1 },
  { id: 'b', name: 'Glasses', the: 'the glasses', r: 50, grip: 700, mass: 0.5, worth: 1 },
  { id: 'c', name: 'Plant', the: 'the plant', r: 62, grip: 1200, mass: 2, worth: 1 },
  { id: 'd', name: 'Vase', the: 'the vase', r: 52, grip: 850, mass: 0.9, worth: 2 },
  { id: 'e', name: 'Keys', the: 'the keys', r: 46, grip: 800, mass: 0.4, worth: 1 },
];

const BY_ID = new Map<string, Kind>(KINDS.map((k) => [k.id, k]));
export const kindOf = (id: string): Kind => BY_ID.get(id) ?? KINDS[0];

/** The fastest a paw can send anything, units per second. */
export const MAX_SPEED = 1700;
/** Slower than this is not a paw at all. */
export const MIN_SPEED = 120;

/** What is banked by every OTHER player when a thing goes over the edge (× its worth). */
export const SMASH_POINTS = 3;

/**
 * Bands by distance from the centre of a thing to the nearest edge. The first
 * band the distance fits in gives the points.
 */
export const ZONES = [
  { within: 50, points: 5, name: 'teetering on the edge' },
  { within: 140, points: 3, name: 'near the edge' },
  { within: 260, points: 1, name: 'on the way' },
] as const;

export interface Thing {
  kind: KindId;
  /** Seat that pawed it, or null while nobody has. */
  owner: number | null;
  /** False once it has gone over the edge. */
  on: boolean;
  x: number;
  y: number;
}

/** Things on the table per round: three each, or two each at a table of four. */
export const thingCount = (players: number): number => (players >= 4 ? 8 : Math.max(2, players) * 3);

const pad4 = (n: number) => String(Math.max(0, Math.min(9999, Math.round(n)))).padStart(4, '0');

/** Ten characters per thing: kind, owner (`.` nobody, `0`–`3`, `x` fallen), x and y as four digits each. */
export function encodeThings(things: readonly Thing[]): string {
  return things
    .map((t) => (t.on ? `${t.kind}${t.owner === null ? '.' : t.owner}${pad4(t.x)}${pad4(t.y)}` : `${t.kind}x00000000`))
    .join('');
}

export const THINGS_PATTERN = /^(?:[a-e][.0-3x][0-9]{8}){6,9}$/;

/** The reverse of `encodeThings`, or null for anything that is not a table. */
export function decodeThings(s: string): Thing[] | null {
  if (typeof s !== 'string' || !THINGS_PATTERN.test(s)) return null;
  const out: Thing[] = [];
  for (let i = 0; i < s.length; i += 10) {
    const kind = s[i] as KindId;
    const o = s[i + 1];
    const x = Number(s.slice(i + 2, i + 6));
    const y = Number(s.slice(i + 6, i + 10));
    if (o === 'x') {
      out.push({ kind, owner: null, on: false, x: 0, y: 0 });
      continue;
    }
    if (x > TABLE.W || y > TABLE.H) return null;
    out.push({ kind, owner: o === '.' ? null : Number(o), on: true, x, y });
  }
  return out;
}

/** Distance from a point to the nearest edge of the table (negative once off it). */
export const edgeDistance = (x: number, y: number): number => Math.min(x, TABLE.W - x, y, TABLE.H - y);

/** Points a thing standing at (x, y) is worth, before its `worth`. */
export function zonePoints(x: number, y: number): number {
  const d = edgeDistance(x, y);
  if (d < 0) return 0;
  for (const z of ZONES) if (d < z.within) return z.points;
  return 0;
}

/** What a thing is worth to its owner where it stands now. */
export const standingPoints = (t: Thing): number => (t.on ? zonePoints(t.x, t.y) * kindOf(t.kind).worth : 0);

/** Points each seat has standing on the table right now. */
export function standing(things: readonly Thing[], players: number): number[] {
  const out = Array.from({ length: players }, () => 0);
  for (const t of things) if (t.on && t.owner !== null && t.owner < players) out[t.owner] += standingPoints(t);
  return out;
}

/** Is there anything left on the table that nobody has pawed? */
export const anyLoose = (things: readonly Thing[]): boolean => things.some((t) => t.on && t.owner === null);

/**
 * A fresh table: one vase and a mix of everything else, set out in the middle
 * (worth nothing yet) on a loose three-by-four grid so that nothing touches.
 */
export function layTable(players: number, seed: Seed): string {
  const rng = makeRng(seed);
  const n = thingCount(players);
  const others = KINDS.filter((k) => k.worth === 1);
  const kinds: KindId[] = ['d'];
  // Deal the other kinds round and round from a shuffled order, so a table is never all mugs.
  const order = [...others];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let i = 0; kinds.length < n; i++) kinds.push(order[i % order.length].id);

  const cells = Array.from({ length: 12 }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  const things: Thing[] = kinds.map((kind, i) => {
    const col = cells[i] % 3;
    const row = Math.floor(cells[i] / 3);
    const x = 333 + col * 167 + Math.round((rng() * 2 - 1) * 16);
    const y = 400 + row * 200 + Math.round((rng() * 2 - 1) * 34);
    return { kind, owner: null, on: true, x, y };
  });
  // The order on the wire is shuffled too, so thing 0 is not always the vase.
  for (let i = things.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [things[i], things[j]] = [things[j], things[i]];
  }
  return encodeThings(things);
}
