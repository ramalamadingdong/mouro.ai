/**
 * The rug: one SVG, drawn from the state alone.
 *
 * Kittens sit on the squares of a woven rug. Each corner is tinted in the
 * colour of the family heading for it (its bed), so you can always see where
 * your kittens are going. On your turn, tap one of your kittens: the squares
 * it can reach light up; tap one to hop there. Tap the kitten again (or
 * anywhere else) to put it back down.
 *
 * The last move is drawn as a dotted trail through every square the kitten
 * hopped to, and the kitten itself bounds along it, one hop at a time.
 *
 * Layers, bottom to top: squares, beds, the trail, kittens, the chosen
 * kitten's ring, reachable squares, hit zones.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import {
  EMPTY,
  campCells,
  colOf,
  depth,
  goalCorner,
  lastPath,
  rowOf,
  type GameState,
} from '@/engine';
import { HOP_MS } from '@/pace';
import './rug.css';

/** SVG units per square, and the fringe round the edge. */
const CELL = 60;
const PAD = 14;

const px = (i: number) => PAD + i * CELL + CELL / 2;

/** A kitten's face centred on (0, 0), about 0.8 units across. A different marking per seat. */
export function Kitten({ seat, ghost = false }: { seat: number; ghost?: boolean }) {
  return (
    <g className={`kitten${ghost ? ' kitten--ghost' : ''}`} data-seat={seat}>
      <path className="kitten__ear" d="M-0.36 -0.08 L-0.31 -0.42 L-0.07 -0.27 Z" />
      <path className="kitten__ear" d="M0.36 -0.08 L0.31 -0.42 L0.07 -0.27 Z" />
      <path className="kitten__inner" d="M-0.3 -0.16 L-0.28 -0.33 L-0.16 -0.25 Z" />
      <path className="kitten__inner" d="M0.3 -0.16 L0.28 -0.33 L0.16 -0.25 Z" />
      <ellipse className="kitten__head" cx="0" cy="0.04" rx="0.38" ry="0.33" />
      {seat === 0 && (
        <g className="kitten__mark kitten__mark--line">
          <path d="M-0.1 -0.27 L-0.08 -0.16 M0 -0.29 L0 -0.17 M0.1 -0.27 L0.08 -0.16" />
        </g>
      )}
      {seat === 1 && <ellipse className="kitten__mark" cx="0" cy="0.13" rx="0.15" ry="0.12" />}
      {seat === 2 && <path className="kitten__mark" d="M0 -0.28 L0.08 -0.17 L0 -0.08 L-0.08 -0.17 Z" />}
      {seat === 3 && (
        <path
          className="kitten__mark"
          d="M0 -0.08 C-0.02 -0.12 -0.1 -0.14 -0.1 -0.2 C-0.1 -0.25 -0.03 -0.27 0 -0.22 C0.03 -0.27 0.1 -0.25 0.1 -0.2 C0.1 -0.14 0.02 -0.12 0 -0.08 Z"
        />
      )}
      <circle className="kitten__eye" cx="-0.13" cy="0.01" r="0.055" />
      <circle className="kitten__eye" cx="0.13" cy="0.01" r="0.055" />
      <ellipse className="kitten__pupil" cx="-0.13" cy="0.01" rx="0.018" ry="0.045" />
      <ellipse className="kitten__pupil" cx="0.13" cy="0.01" rx="0.018" ry="0.045" />
      <path className="kitten__nose" d="M-0.04 0.1 L0.04 0.1 L0 0.15 Z" />
      <path className="kitten__whisker" d="M-0.12 0.15 L-0.42 0.1 M-0.12 0.19 L-0.4 0.22 M0.12 0.15 L0.42 0.1 M0.12 0.19 L0.4 0.22" />
    </g>
  );
}

function squareName(size: number, cell: number): string {
  return `Row ${rowOf(size, cell) + 1}, column ${colOf(size, cell) + 1}`;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/** Steps along the last hop's path, one square per HOP_MS, starting over whenever the state changes. */
function useHopStep(version: number, hops: number): number {
  const [shown, setShown] = useState({ version, step: 0 });
  const still = reducedMotion();
  useEffect(() => {
    if (hops <= 0 || still) return;
    let k = 0;
    // The first hop starts at once, so the kitten is never seen standing still where it was.
    const tick = () => {
      k += 1;
      setShown({ version, step: k });
    };
    const first = setTimeout(tick, 30);
    const timer = setInterval(() => {
      if (k >= hops) clearInterval(timer);
      else tick();
    }, HOP_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [version, hops, still]);
  if (still) return hops;
  return Math.min(shown.version === version ? shown.step : 0, hops);
}

export interface RugProps {
  state: GameState;
  /** This device's seat, or null for a spectator. */
  mySeat: number | null;
  /** False while it is not this device's turn (or a move is in flight). */
  interactive: boolean;
  /** The kitten picked up, or null. */
  chosen: number | null;
  /** Where the chosen kitten can go. */
  targets: ReadonlyMap<number, number[]>;
  onSquare: (cell: number) => void;
}

export function Rug({ state, mySeat, interactive, chosen, targets, onSquare }: RugProps) {
  const size = state.config.size;
  const span = PAD * 2 + size * CELL;
  const path = lastPath(state);
  const hops = Math.max(0, path.length - 1);
  const step = useHopStep(state.version, hops);
  const mover = hops > 0 ? path[path.length - 1] : -1;
  const d = depth(state);

  const squares = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      squares.push(
        <rect
          key={`${r}-${c}`}
          className={(r + c) % 2 ? 'rug__square rug__square--b' : 'rug__square'}
          x={PAD + c * CELL}
          y={PAD + r * CELL}
          width={CELL}
          height={CELL}
        />,
      );
    }
  }

  const beds = state.players.map((_, seat) => (
    <g key={seat} className="rug__bed" data-seat={seat}>
      {campCells(size, d, goalCorner(seat)).map((cell) => (
        <rect
          key={cell}
          x={PAD + colOf(size, cell) * CELL + 3}
          y={PAD + rowOf(size, cell) * CELL + 3}
          width={CELL - 6}
          height={CELL - 6}
          rx="10"
        />
      ))}
    </g>
  ));

  const kittens = [];
  for (let cell = 0; cell < state.cells.length; cell++) {
    const mark = state.cells[cell];
    if (mark === EMPTY || cell === mover) continue;
    kittens.push(
      <g
        key={`${state.gameNo}-${cell}`}
        className={`rug__kitten${cell === chosen ? ' rug__kitten--chosen' : ''}`}
        transform={`translate(${px(colOf(size, cell))} ${px(rowOf(size, cell))}) scale(${CELL})`}
      >
        <Kitten seat={Number(mark)} />
      </g>,
    );
  }
  if (mover >= 0 && state.cells[mover] !== EMPTY) {
    const at = path[step];
    kittens.push(
      // Positioned by a CSS transform (not the attribute) so it glides from square to square.
      <g
        // Keyed by version: each move gets a fresh element that starts on its first square
        // instead of gliding there from wherever the previous mover ended.
        key={`mover-${state.version}`}
        className={`rug__kitten rug__kitten--mover${step > 0 ? ' rug__kitten--hopping' : ''}`}
        style={{ transform: `translate(${px(colOf(size, at))}px, ${px(rowOf(size, at))}px) scale(${CELL})` }}
      >
        <g className="rug__bounce" key={step}>
          <Kitten seat={Number(state.cells[mover])} />
        </g>
      </g>,
    );
  }

  const trail =
    hops > 0 && chosen === null ? (
      <g className="rug__trail" data-seat={state.lastMove.seat}>
        <polyline
          points={path.map((c) => `${px(colOf(size, c))},${px(rowOf(size, c))}`).join(' ')}
          fill="none"
        />
        {path.slice(0, -1).map((c, i) => (
          <circle key={`${c}-${i}`} cx={px(colOf(size, c))} cy={px(rowOf(size, c))} r={i === 0 ? 9 : 6} />
        ))}
      </g>
    ) : null;

  const mine = mySeat === null ? '' : String(mySeat);

  return (
    <svg
      className={`rug${state.lastMove.kind === 'start' || state.lastMove.kind === 'rematch' ? ' rug--fresh' : ''}`}
      viewBox={`0 0 ${span} ${span}`}
      role="group"
      aria-label={`Rug, ${size} by ${size} squares`}
      style={{ '--hop-ms': `${HOP_MS}ms` } as CSSProperties}
    >
      <rect className="rug__fringe" x="2" y="2" width={span - 4} height={span - 4} rx="12" />
      <g>{squares}</g>
      <g>{beds}</g>
      {trail}
      <g>{kittens}</g>
      {chosen !== null && (
        <circle
          className="rug__chosen"
          data-seat={mySeat ?? undefined}
          cx={px(colOf(size, chosen))}
          cy={px(rowOf(size, chosen))}
          r={CELL * 0.47}
        />
      )}
      {chosen !== null && (
        <g className="rug__targets" data-seat={mySeat ?? undefined}>
          {[...targets.entries()].map(([cell, p]) => (
            <circle
              key={cell}
              className={p.length > 2 ? 'rug__target rug__target--hop' : 'rug__target'}
              cx={px(colOf(size, cell))}
              cy={px(rowOf(size, cell))}
              r={p.length > 2 ? 11 : 8}
            />
          ))}
        </g>
      )}
      {interactive && (
        <g className="rug__hits">
          {Array.from({ length: size * size }, (_, cell) => {
            const own = state.cells[cell] === mine;
            const target = chosen !== null && targets.has(cell);
            const label = own
              ? `Your kitten, ${squareName(size, cell)}`
              : target
                ? `Hop to ${squareName(size, cell)}`
                : squareName(size, cell);
            return (
              <rect
                key={cell}
                x={PAD + colOf(size, cell) * CELL}
                y={PAD + rowOf(size, cell) * CELL}
                width={CELL}
                height={CELL}
                role="button"
                tabIndex={own || target ? 0 : -1}
                aria-label={label}
                aria-pressed={own ? cell === chosen : undefined}
                data-kind={own ? 'kitten' : target ? 'target' : 'empty'}
                onClick={() => onSquare(cell)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    onSquare(cell);
                  }
                }}
              />
            );
          })}
        </g>
      )}
    </svg>
  );
}
