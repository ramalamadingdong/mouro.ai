/**
 * Rug geometry and the moves a kitten can make. A rug of `size × size`
 * squares is numbered row by row: square (r, c) is `r * size + c`. Pure
 * functions only; the reducer, the cats and the rug view all use them.
 *
 * Corners: seat 0 starts top-left, seat 1 bottom-right, seat 2 top-right,
 * seat 3 bottom-left. Every family heads for the corner diagonally opposite
 * its own basket. A corner's camp is the triangle of squares whose
 * across-plus-down distance from the corner is less than the depth.
 */
import { EMPTY, depthFor } from './types';

/** All eight directions, as [dRow, dCol]: kittens step and hop straight or corner to corner. */
export const DIRECTIONS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

export function rowOf(size: number, cell: number): number {
  return Math.floor(cell / size);
}

export function colOf(size: number, cell: number): number {
  return cell % size;
}

/** The square `steps` along (dr, dc) from `cell`, or -1 off the rug. */
export function stepFrom(size: number, cell: number, dr: number, dc: number, steps = 1): number {
  const r = rowOf(size, cell) + dr * steps;
  const c = colOf(size, cell) + dc * steps;
  return r < 0 || c < 0 || r >= size || c >= size ? -1 : r * size + c;
}

/** [row, col] of corner 0..3 (top-left, bottom-right, top-right, bottom-left). */
export function cornerOf(size: number, corner: number): [number, number] {
  const far = size - 1;
  return ([[0, 0], [far, far], [0, far], [far, 0]] as const)[corner].slice() as [number, number];
}

/** The corner a seat starts in is its own number; the one it heads for is the opposite. */
export function goalCorner(seat: number): number {
  return [1, 0, 3, 2][seat];
}

/** Across-plus-down distance from `cell` to a corner. */
export function cornerDistance(size: number, cell: number, corner: number): number {
  const [r, c] = cornerOf(size, corner);
  return Math.abs(rowOf(size, cell) - r) + Math.abs(colOf(size, cell) - c);
}

/** How far a seat's kitten on `cell` still is from its goal corner. */
export function distanceHome(size: number, cell: number, seat: number): number {
  return cornerDistance(size, cell, goalCorner(seat));
}

export function campCells(size: number, depth: number, corner: number): number[] {
  const out: number[] = [];
  for (let cell = 0; cell < size * size; cell++) if (cornerDistance(size, cell, corner) < depth) out.push(cell);
  return out;
}

export function inCamp(size: number, depth: number, cell: number, corner: number): boolean {
  return cornerDistance(size, cell, corner) < depth;
}

/** The starting rug: each seat's kittens fill its own corner. */
export function startCells(size: number, players: number): string {
  const depth = depthFor(size, players);
  const cells = Array.from({ length: size * size }, () => EMPTY);
  for (let seat = 0; seat < players; seat++) {
    for (const cell of campCells(size, depth, seat)) cells[cell] = String(seat);
  }
  return cells.join('');
}

/**
 * Every square the kitten on `from` can end its move on, each with the path
 * that gets it there (from first). A move is EITHER one step to an empty
 * neighbouring square OR a chain of hops: over one neighbouring kitten (any
 * family) to the empty square just beyond, as many times as you like, never
 * landing on the same square twice. Found breadth-first, so each path is a
 * shortest one.
 */
export function reach(cells: string, size: number, from: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const [dr, dc] of DIRECTIONS) {
    const to = stepFrom(size, from, dr, dc);
    if (to >= 0 && cells[to] === EMPTY) out.set(to, [from, to]);
  }
  const seen = new Set<number>([from]);
  const queue: number[][] = [[from]];
  while (queue.length > 0) {
    const path = queue.shift() as number[];
    const at = path[path.length - 1];
    for (const [dr, dc] of DIRECTIONS) {
      const over = stepFrom(size, at, dr, dc, 1);
      const to = stepFrom(size, at, dr, dc, 2);
      // The hopping kitten has left `from`, so `from` is empty while it hops.
      if (over < 0 || to < 0 || over === from || cells[over] === EMPTY) continue;
      if (to !== from && cells[to] !== EMPTY) continue;
      if (seen.has(to)) continue;
      seen.add(to);
      const next = [...path, to];
      if (to !== from && !out.has(to)) out.set(to, next);
      queue.push(next);
    }
  }
  return out;
}

/** Two digits per square: the wire form of a path. */
export function encodePath(path: readonly number[]): string {
  return path.map((c) => String(c).padStart(2, '0')).join('');
}

export function decodePath(s: string | null): number[] {
  if (!s || s.length % 2 !== 0) return [];
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 2) out.push(Number(s.slice(i, i + 2)));
  return out;
}
