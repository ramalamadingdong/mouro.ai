/**
 * Dice, the cup and the lives, all inline SVG. Dice are cream with ink pips
 * in both themes (like the cards in Tabby Eights), so the pips keep their
 * contrast; the cup is a ginger tabby cup with ears.
 */
import { WHISKERS, diceOf, rollLabel, type Roll } from '@/engine';
import './dice.css';

/** Pip positions on a 3×3 grid (0..8, row by row). */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

export function Die({ value, size = 'md' }: { value: number; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <svg className={`die die--${size}`} viewBox="0 0 40 40" aria-hidden="true">
      <rect x="2" y="2" width="36" height="36" rx="8" className="die__face" />
      {PIPS[value]?.map((p) => (
        <circle key={p} cx={10 + (p % 3) * 10} cy={10 + Math.floor(p / 3) * 10} r="3.6" className="die__pip" />
      ))}
    </svg>
  );
}

/** Two dice side by side, the higher first. */
export function Pair({ roll, size = 'md' }: { roll: Roll; size?: 'sm' | 'md' | 'lg' }) {
  const [a, b] = diceOf(roll);
  return (
    <span className={`pair pair--${size}`} data-whiskers={roll === WHISKERS ? 'true' : 'false'}>
      <Die value={a} size={size} />
      <Die value={b} size={size} />
    </span>
  );
}

/** A claim as a chip: two little dice and the words. */
export function ClaimChip({ roll }: { roll: Roll }) {
  return (
    <span className="claim-chip">
      <Pair roll={roll} size="sm" />
      <span className="claim-chip__label">{rollLabel(roll)}</span>
    </span>
  );
}

/** The cup: a ginger tabby beaker with ears, upside down over the dice. */
export function Cup({ shaking = false }: { shaking?: boolean }) {
  return (
    <svg className="cup" data-shaking={shaking ? 'true' : 'false'} viewBox="0 0 120 120" aria-hidden="true">
      <path className="cup__ear" d="M30 30 L36 6 L52 24 Z" />
      <path className="cup__ear" d="M90 30 L84 6 L68 24 Z" />
      <path className="cup__ear-in" d="M35 24 L38 13 L45 22 Z" />
      <path className="cup__ear-in" d="M85 24 L82 13 L75 22 Z" />
      <path className="cup__body" d="M26 30 Q60 14 94 30 L106 104 Q60 118 14 104 Z" />
      <g className="cup__stripe">
        <path d="M48 24 L50 38" />
        <path d="M60 21 L60 37" />
        <path d="M72 24 L70 38" />
        <path d="M18 70 Q30 66 34 74" />
        <path d="M102 70 Q90 66 86 74" />
        <path d="M16 88 Q30 84 36 92" />
        <path d="M104 88 Q90 84 84 92" />
      </g>
      <path className="cup__rim" d="M14 104 Q60 118 106 104" />
      <g className="cup__face">
        <ellipse cx="46" cy="58" rx="5" ry="6" />
        <ellipse cx="74" cy="58" rx="5" ry="6" />
        <path d="M56 70 L64 70 L60 75 Z" />
      </g>
      <g className="cup__whisker">
        <path d="M40 74 L22 70 M40 78 L22 80 M80 74 L98 70 M80 78 L98 80" />
      </g>
    </svg>
  );
}

/** A paw print: one life. */
function Paw({ lost }: { lost: boolean }) {
  return (
    <svg className="paw" data-lost={lost ? 'true' : 'false'} viewBox="0 0 20 20" aria-hidden="true">
      <ellipse cx="10" cy="13.5" rx="5" ry="4.2" />
      <circle cx="4" cy="8" r="2.1" />
      <circle cx="8" cy="4.6" r="2.1" />
      <circle cx="12" cy="4.6" r="2.1" />
      <circle cx="16" cy="8" r="2.1" />
    </svg>
  );
}

export function Lives({ left, of }: { left: number; of: number }) {
  return (
    <span className="lives" aria-label={left === 1 ? '1 life left' : `${left} lives left`}>
      {Array.from({ length: of }, (_, i) => (
        <Paw key={i} lost={i >= left} />
      ))}
    </span>
  );
}
