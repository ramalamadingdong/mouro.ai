/**
 * Two dice and how they rank. A roll is two characters, the higher die first
 * (`65`, `33`, `21`). From lowest to highest:
 *
 *   31 32 41 42 43 51 52 53 54 61 62 63 64 65   (the higher die, then the lower)
 *   11 22 33 44 55 66                            (doubles beat every mixed roll)
 *   21                                           (the Cat's Whiskers, best of all)
 */
import type { Roll } from './types';

/** Every roll, lowest first. The index is the rank. */
export const LADDER: readonly Roll[] = [
  '31', '32', '41', '42', '43', '51', '52', '53', '54', '61', '62', '63', '64', '65',
  '11', '22', '33', '44', '55', '66',
  '21',
];

/** The best roll there is. */
export const WHISKERS: Roll = '21';

/** Matches exactly the 21 rolls; the rules file holds the same pattern. */
export const ROLL_RE = /^(21|11|22|33|44|55|66|3[12]|4[1-3]|5[1-4]|6[1-5])$/;

export function isRoll(v: unknown): v is Roll {
  return typeof v === 'string' && ROLL_RE.test(v);
}

/** 0 for 3-1 up to 20 for the Whiskers; -1 for anything that is not a roll. */
export function rankOf(roll: Roll): number {
  return LADDER.indexOf(roll);
}

/** Does `a` beat `b`? (`b` null means there is nothing to beat.) */
export function beats(a: Roll, b: Roll | null): boolean {
  return b === null || rankOf(a) > rankOf(b);
}

/** Two dice (1–6 each) as a roll, higher first. */
export function rollOf(d1: number, d2: number): Roll {
  const hi = Math.max(d1, d2);
  const lo = Math.min(d1, d2);
  return `${hi}${lo}`;
}

/** The two dice of a roll, higher first. */
export function diceOf(roll: Roll): [number, number] {
  return [Number(roll[0]), Number(roll[1])];
}

export function isDouble(roll: Roll): boolean {
  return roll[0] === roll[1];
}

/** Chance (out of 36) of throwing exactly this roll: 1 for a double, 2 otherwise. */
export function ways(roll: Roll): number {
  return isDouble(roll) ? 1 : 2;
}

/** Chance that a fresh throw is at least `roll`. */
export function chanceAtLeast(roll: Roll): number {
  const r = rankOf(roll);
  let n = 0;
  for (let i = r; i < LADDER.length; i++) n += ways(LADDER[i]);
  return n / 36;
}

/** Chance that a fresh throw beats `roll` (null: anything beats nothing). */
export function chanceToBeat(roll: Roll | null): number {
  if (roll === null) return 1;
  const r = rankOf(roll);
  return r + 1 >= LADDER.length ? 0 : chanceAtLeast(LADDER[r + 1]);
}

/** The lowest roll that beats `roll`, or null if nothing does. */
export function nextAbove(roll: Roll | null): Roll | null {
  if (roll === null) return LADDER[0];
  const r = rankOf(roll);
  return r + 1 < LADDER.length ? LADDER[r + 1] : null;
}

/** Every roll that beats `roll`, lowest first. */
export function claimsAbove(roll: Roll | null): Roll[] {
  return LADDER.filter((x) => beats(x, roll));
}

/** How a roll is said out loud. */
export function rollName(roll: Roll): string {
  if (roll === WHISKERS) return 'the Cat’s Whiskers';
  if (isDouble(roll)) return `double ${roll[0]}s`;
  return `${roll[0]}-${roll[1]}`;
}

/** A short label for buttons and chips. */
export function rollLabel(roll: Roll): string {
  if (roll === WHISKERS) return 'Whiskers';
  return `${roll[0]}-${roll[1]}`;
}

/** The said-string (seat digit + roll, repeated) as a list. */
export function saidList(said: string): { seat: number; roll: Roll }[] {
  const out: { seat: number; roll: Roll }[] = [];
  for (let i = 0; i + 3 <= said.length; i += 3) out.push({ seat: Number(said[i]), roll: said.slice(i + 1, i + 3) });
  return out;
}
