/**
 * The playing screen, shared by the cats and online rooms: the players and
 * their points, one line saying what is happening, one line about the last
 * paw, and the table seen from above.
 *
 * On your turn, press on a thing nobody has pawed, pull back like a catapult
 * and let go. While you pull, the blue patch ahead of the thing shows where it
 * might stop: a paw is never exact (`wobble` in the engine), and the patch is
 * exactly that spread.
 *
 * Presentational: it knows nothing about stores or the network. The routes
 * pass in the state and the callbacks. A paw is replayed from `state.before`
 * and `state.lastMove` with the engine's own physics, so everyone watches the
 * same slide; until it has finished, the scores and lines stay as they were.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  HZ,
  MAX_SPEED,
  MIN_SPEED,
  SMASH_POINTS,
  TABLE,
  WOBBLE,
  ZONES,
  canPaw,
  decodeThings,
  edgeDistance,
  kindOf,
  reach,
  roundsIn,
  slide,
  standingPoints,
  thingsOf,
  totals,
  winners,
  wobble,
  zonePoints,
  type GameState,
  type Slide,
  type Thing,
} from '@/engine';
import { Avatar } from '@/components/avatar';
import { HelpModal } from '@/components/help';
import { ThingArt } from '@/components/thing-art';
import './game-view.css';

export interface GameViewProps {
  state: GameState;
  /** This device's seat, or null for a spectator. */
  mySeat: number | null;
  /** A cat that is "thinking" (offline only). */
  thinkingSeat?: number | null;
  /** uids whose connection is gone (online only). */
  away?: ReadonlySet<string>;
  /** A move from this device is in flight. */
  busy?: boolean;
  error?: string | null;
  onDismissError?: () => void;
  /** Shown in the header: the room code online. */
  tag?: string;
  /** Send thing `thing` off with this velocity (the wobble already added). */
  onPaw: (thing: number, vx: number, vy: number) => void;
  /** Lay the next table when a round is over. */
  onNext: () => void;
  /** Start a new game when this one is over. */
  onRematch: () => void;
  onLeave: () => void;
  leaveLabel: string;
}

/** Pulling back this far (table units) is a full-strength paw. */
const PULL_FULL = 640;
/** Less pull than this and letting go cancels. */
const PULL_MIN = 45;
/** How long a thing takes to drop out of sight once it is over the edge, in steps. */
const FALL_STEPS = 50;
/** A beat after everything has stopped, before the scores change. */
const REST_STEPS = 24;
/** Margin of floor drawn around the table. */
const FLOOR = 64;

function nameFor(state: GameState, seat: number, mySeat: number | null): string {
  return seat === mySeat ? 'You' : (state.players[seat]?.name ?? 'Player');
}

const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;

function statusLine(state: GameState, mySeat: number | null, thinkingSeat: number | null): string {
  if (state.phase === 'gameover') {
    const won = winners(state);
    const best = totals(state)[won[0]] ?? 0;
    if (won.length > 1) return `A tie at ${pts(best)}: ${won.map((s) => nameFor(state, s, mySeat)).join(' & ')}`;
    return won[0] === mySeat ? `You win with ${pts(best)}!` : `${nameFor(state, won[0], mySeat)} wins with ${pts(best)}`;
  }
  if (state.phase === 'roundover') return `Round ${state.round} of ${roundsIn(state)} is over`;
  const seat = state.toAct as number;
  const name = nameFor(state, seat, mySeat);
  if (seat === mySeat) return 'Your turn: pull back on a thing and let go';
  if (state.players[seat].sitOut) return `${name} is away — the table will paw for them`;
  if (thinkingSeat === seat) return `${name} is choosing…`;
  return `${name}’s turn`;
}

/** One short line about the last paw, so a cat's turn can be followed. */
function lastLine(state: GameState, mySeat: number | null): string | null {
  const m = state.lastMove;
  const who = nameFor(state, m.seat, mySeat);
  const you = m.seat === mySeat;
  if (m.kind === 'start' || m.kind === 'next' || m.kind === 'rematch') {
    return `Round ${state.round} of ${roundsIn(state)}. ${who} ${you ? 'paw' : 'paws'} first.`;
  }
  if (m.thing === null) return null;
  const now = thingsOf(state);
  const was = decodeThings(state.before) ?? now;
  const pawed = now[m.thing];
  const the = kindOf(pawed.kind).the;
  const awayNote = m.kind === 'away' ? ' (the table pawed for them)' : '';
  const gone = now.flatMap((t, i) => (!t.on && was[i]?.on ? [i] : []));
  if (gone.length > 0) {
    const lost = gone.reduce((sum, i) => sum + SMASH_POINTS * kindOf(now[i].kind).worth, 0);
    const what =
      gone.length === 1
        ? gone[0] === m.thing
          ? `knocked ${the} off the table`
          : `pawed ${the} and knocked ${kindOf(now[gone[0]].kind).the} off`
        : `sent ${gone.length} things over the edge`;
    return `${who} ${what}${awayNote}. Everyone else gets ${lost}.`;
  }
  const worth = standingPoints(pawed);
  return `${who} pawed ${the}${awayNote}: ${worth > 0 ? `worth ${worth} where it stands` : 'worth nothing there'}.`;
}

interface Replay {
  slide: Slide;
  from: Thing[];
  /** Step at which each thing went over the edge, or -1. */
  fellAt: number[];
  steps: number;
}

/**
 * Holds the state that is on screen. A new state that is one paw on from it
 * is replayed first; anything else (a new round, a reload, a missed state) is
 * shown at once.
 */
function useReplay(state: GameState): { view: GameState; replay: Replay | null; step: number } {
  const [view, setView] = useState(state);
  const [step, setStep] = useState(0);
  const [replay, setReplay] = useState<Replay | null>(null);
  const shown = useRef({ version: state.version, gameNo: state.gameNo });

  useEffect(() => {
    if (shown.current.version === state.version && shown.current.gameNo === state.gameNo) return;
    const m = state.lastMove;
    const from = m.thing !== null && state.before ? decodeThings(state.before) : null;
    const next = shown.current.gameNo === state.gameNo && state.version === shown.current.version + 1;
    const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const settle = () => {
      shown.current = { version: state.version, gameNo: state.gameNo };
      setReplay(null);
      setView(state);
    };
    if (!from || m.thing === null || !next || calm) {
      settle();
      return;
    }
    const s = slide(from, m.thing, m.vx, m.vy, true);
    const fellAt = from.map((_, i) => s.frames.findIndex((f) => f[i] === null && from[i].on));
    const steps = s.frames.length + (s.fell.length > 0 ? FALL_STEPS : 0) + REST_STEPS;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      // The frame's timestamp can be a hair before `t0` (it is the time the
      // frame began, not now), so never let the step go below zero.
      const at = Math.max(0, Math.floor(((now - t0) * HZ) / 1000));
      if (at >= steps) {
        settle();
        return;
      }
      setStep(at);
      raf = requestAnimationFrame(tick);
    };
    setStep(0);
    setReplay({ slide: s, from, fellAt, steps });
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      // Interrupted (the next state arrived, or the screen went away): what
      // comes next is shown without a replay rather than from a stale table.
      shown.current = { version: -1, gameNo: -1 };
    };
  }, [state]);

  return { view, replay, step };
}

interface Drawn {
  index: number;
  thing: Thing;
  x: number;
  y: number;
  /** 1, shrinking to 0 as it drops off the table. */
  scale: number;
}

/** Where to draw everything at this step of a replay. */
function drawReplay(replay: Replay, step: number, pawed: number | null, seat: number): Drawn[] {
  const frames = replay.slide.frames;
  const at = Math.max(0, Math.min(step, frames.length - 1));
  const out: Drawn[] = [];
  replay.from.forEach((t, index) => {
    if (!t.on) return;
    const thing = index === pawed ? { ...t, owner: seat } : t;
    const fell = replay.fellAt[index];
    if (fell >= 0 && step >= fell) {
      const last = frames[Math.max(0, fell - 1)][index];
      const scale = 1 - (step - fell) / FALL_STEPS;
      if (last && scale > 0) out.push({ index, thing, x: last[0], y: last[1], scale });
      return;
    }
    const p = frames[at][index];
    if (p) out.push({ index, thing, x: p[0], y: p[1], scale: 1 });
  });
  return out;
}

interface Aim {
  thing: number;
  /** Where the finger is, in table units. */
  x: number;
  y: number;
}

interface Shot {
  vx: number;
  vy: number;
  /** The patch where it might stop, as SVG points. */
  patch: string;
  /** Middle of the patch, for the dotted line. */
  midX: number;
  midY: number;
  /** Could it go over the edge? */
  risk: boolean;
  text: string;
}

/** The paw an aim would make, and its forecast; null while the pull is too short to count. */
function shotFor(aim: Aim, t: Thing): Shot | null {
  const px = t.x - aim.x;
  const py = t.y - aim.y;
  const pull = Math.sqrt(px * px + py * py);
  if (pull < PULL_MIN) return null;
  // Distance grows with the square of speed, so speed goes with the root of
  // the pull: pull twice as far and it slides twice as far.
  const speed = Math.max(MIN_SPEED + 10, MAX_SPEED * Math.sqrt(Math.min(1, pull / PULL_FULL)));
  const dx = px / pull;
  const dy = py / pull;
  const grip = kindOf(t.kind).grip;
  const near = reach(speed * (1 - WOBBLE.speed), grip);
  const far = reach(speed * (1 + WOBBLE.speed), grip);
  const turns = [-1, -0.5, 0, 0.5, 1].map((k) => k * WOBBLE.turn);
  const at = (d: number, a: number): [number, number] => {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [t.x + (dx * c - dy * s) * d, t.y + (dx * s + dy * c) * d];
  };
  const ring = [...turns.map((a) => at(near, a)), ...turns.reverse().map((a) => at(far, a))];
  const risk = ring.some(([x, y]) => edgeDistance(x, y) < 0);
  const worths = ring.filter(([x, y]) => edgeDistance(x, y) >= 0).map(([x, y]) => zonePoints(x, y) * kindOf(t.kind).worth);
  const low = worths.length ? Math.min(...worths) : 0;
  const high = worths.length ? Math.max(...worths) : 0;
  const range = worths.length === 0 ? '' : low === high ? `Worth ${low}` : `Worth ${low} to ${high}`;
  const text =
    worths.length === 0
      ? 'That sends it over the edge!'
      : risk
        ? `${range}, or over the edge!`
        : high === 0 ? 'Worth nothing there: too far from an edge' : range;
  const [midX, midY] = at((near + far) / 2, 0);
  return {
    vx: dx * speed,
    vy: dy * speed,
    patch: ring.map(([x, y]) => `${x.toFixed(0)},${y.toFixed(0)}`).join(' '),
    midX,
    midY,
    risk,
    text,
  };
}

/** The three scoring bands, as rectangles from the edge inwards, with their points written on. */
function Bands() {
  const tints = ['var(--zone-5)', 'var(--zone-3)', 'var(--zone-1)'];
  const insets = [0, ...ZONES.map((z) => z.within)];
  return (
    <g aria-hidden="true">
      <rect x={0} y={0} width={TABLE.W} height={TABLE.H} rx={26} className="table__wood" />
      {ZONES.map((z, i) => {
        const a = insets[i];
        const b = z.within;
        // A band is the frame between two rectangles: even-odd fill cuts the hole.
        const d = `M ${a} ${a} H ${TABLE.W - a} V ${TABLE.H - a} H ${a} Z M ${b} ${b} H ${TABLE.W - b} V ${TABLE.H - b} H ${b} Z`;
        const mid = (a + b) / 2;
        return (
          <g key={z.points}>
            <path d={d} fillRule="evenodd" fill={tints[i]} />
            <text x={TABLE.W / 2} y={mid} className="table__points">
              {z.points}
            </text>
            <text x={TABLE.W / 2} y={TABLE.H - mid} className="table__points">
              {z.points}
            </text>
            <text x={mid} y={TABLE.H / 2} className="table__points">
              {z.points}
            </text>
            <text x={TABLE.W - mid} y={TABLE.H / 2} className="table__points">
              {z.points}
            </text>
          </g>
        );
      })}
      <rect x={0} y={0} width={TABLE.W} height={TABLE.H} rx={26} className="table__rim" />
    </g>
  );
}

export function GameView({
  state,
  mySeat,
  thinkingSeat = null,
  away,
  busy = false,
  error,
  onDismissError,
  tag,
  onPaw,
  onNext,
  onRematch,
  onLeave,
  leaveLabel,
}: GameViewProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [aim, setAim] = useState<Aim | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const { view, replay, step } = useReplay(state);

  const settled = replay === null && view.version === state.version && view.gameNo === state.gameNo;
  const over = view.phase === 'gameover';
  const myTurn = mySeat !== null && view.phase === 'playing' && view.toAct === mySeat;
  const canAct = myTurn && settled && !busy;
  const points = totals(view);
  const won = new Set(winners(view));
  const things = useMemo(() => thingsOf(view), [view]);

  const drawn: Drawn[] = replay
    ? drawReplay(replay, step, state.lastMove.thing, state.lastMove.seat)
    : things.flatMap((thing, index) => (thing.on ? [{ index, thing, x: thing.x, y: thing.y, scale: 1 }] : []));

  // An aim only means something while it is still this device's turn.
  const aiming = canAct && aim !== null && canPaw(view, aim.thing) ? aim : null;
  const shot = aiming ? shotFor(aiming, things[aiming.thing]) : null;

  function toTable(e: ReactPointerEvent): [number, number] | null {
    const el = svg.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }

  function handleDown(e: ReactPointerEvent<SVGSVGElement>): void {
    if (!canAct) return;
    const at = toTable(e);
    if (!at) return;
    // The nearest loose thing under (or just beside) the finger.
    let best = -1;
    let bestD = Infinity;
    things.forEach((t, i) => {
      if (!t.on || t.owner !== null) return;
      const d = Math.hypot(t.x - at[0], t.y - at[1]);
      if (d < kindOf(t.kind).r + 36 && d < bestD) {
        best = i;
        bestD = d;
      }
    });
    if (best < 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setAim({ thing: best, x: at[0], y: at[1] });
  }

  function handleMove(e: ReactPointerEvent<SVGSVGElement>): void {
    if (!aiming) return;
    const at = toTable(e);
    if (at) setAim({ thing: aiming.thing, x: at[0], y: at[1] });
  }

  function handleUp(): void {
    if (aiming && shot) {
      // Math.random is fine HERE, in the app shell; the engine takes it as an argument.
      const [vx, vy] = wobble(shot.vx, shot.vy, Math.random);
      onPaw(aiming.thing, vx, vy);
    }
    setAim(null);
  }

  const status = shot ? shot.text : aiming ? 'Pull back further, then let go' : statusLine(view, mySeat, thinkingSeat);
  const aimed = aiming ? things[aiming.thing] : null;

  return (
    <main className="play">
      <header className="play__bar">
        <button type="button" className="btn btn--ghost btn--small" onClick={onLeave}>
          {leaveLabel}
        </button>
        <span className="play__tag">
          {tag && (
            <>
              Room <strong className="code-text selectable">{tag}</strong> ·{' '}
            </>
          )}
          Round {view.round} of {roundsIn(view)}
        </span>
        <button
          type="button"
          className="btn btn--ghost btn--small play__help"
          onClick={() => setHelpOpen(true)}
          aria-label="How to play"
        >
          ?
        </button>
      </header>

      <ol className="play__scores" aria-label="Players">
        {view.players.map((p, seat) => {
          const gone = away?.has(p.uid) ?? false;
          return (
            <li
              key={p.uid}
              className="score"
              data-seat={seat}
              data-turn={view.toAct === seat ? 'true' : 'false'}
              data-winner={won.has(seat) ? 'true' : 'false'}
              data-thinking={thinkingSeat === seat ? 'true' : 'false'}
            >
              <span className="score__avatar">
                <Avatar uid={p.uid} name={p.name} />
              </span>
              <span className="score__name">
                {nameFor(view, seat, mySeat)}
                {gone && <span className="score__away">away</span>}
              </span>
              <span className="score__points">{pts(points[seat])}</span>
            </li>
          );
        })}
      </ol>

      <div className="play__lines">
        <p
          className="play__status"
          role="status"
          data-risk={shot?.risk ? 'true' : 'false'}
          data-seat={shot ? undefined : (view.toAct ?? (won.size === 1 ? [...won][0] : undefined))}
        >
          {status}
        </p>
        <p className="play__last">{lastLine(view, mySeat)}</p>
      </div>

      <section className="table" aria-label="The table" data-myturn={canAct ? 'true' : 'false'}>
        <svg
          ref={svg}
          className="table__svg"
          viewBox={`${-FLOOR} ${-FLOOR} ${TABLE.W + FLOOR * 2} ${TABLE.H + FLOOR * 2}`}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={() => setAim(null)}
          role="img"
          aria-label="The table, seen from above"
        >
          <Bands />

          {shot && aimed && (
            <g aria-hidden="true" className="aim" data-risk={shot.risk ? 'true' : 'false'}>
              <line x1={aimed.x} y1={aimed.y} x2={shot.midX} y2={shot.midY} className="aim__line" />
              <polygon points={shot.patch} className="aim__patch" />
            </g>
          )}

          {drawn.map(({ index, thing, x, y, scale }) => {
            const kind = kindOf(thing.kind);
            const loose = thing.owner === null;
            const initial = thing.owner !== null ? Array.from(nameFor(view, thing.owner, mySeat))[0]?.toUpperCase() : '';
            return (
              <g
                key={`${view.gameNo}-${view.round}-${index}`}
                className="thing"
                transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale.toFixed(3)})`}
                data-seat={thing.owner ?? undefined}
                data-loose={loose ? 'true' : 'false'}
                data-pick={loose && canAct ? 'true' : 'false'}
                data-aimed={aiming?.thing === index ? 'true' : 'false'}
                opacity={scale < 1 ? Math.max(0, scale) : 1}
              >
                <circle r={kind.r + 6} className="thing__shadow" cx={5} cy={8} />
                <circle r={kind.r + 9} className="thing__ring" />
                <ThingArt kind={thing.kind} />
                {kind.worth > 1 && (
                  <g transform={`translate(${-kind.r * 0.8} ${kind.r * 0.8})`}>
                    <circle r={24} className="thing__double" />
                    <text className="thing__double-text">×{kind.worth}</text>
                  </g>
                )}
                {!loose && (
                  <g transform={`translate(${kind.r * 0.8} ${-kind.r * 0.8})`}>
                    <circle r={24} className="thing__flag" />
                    <text className="thing__flag-text">{initial}</text>
                  </g>
                )}
              </g>
            );
          })}

          {aiming && aimed && (
            <g aria-hidden="true" className="aim">
              <line x1={aimed.x} y1={aimed.y} x2={aiming.x} y2={aiming.y} className="aim__pull" />
              <circle cx={aiming.x} cy={aiming.y} r={30} className="aim__paw" />
            </g>
          )}
        </svg>

        {/* The same table in words, for anyone who cannot see the picture. */}
        <ul className="visually-hidden">
          {things.map((t, i) =>
            t.on ? (
              <li key={i}>
                {kindOf(t.kind).name}:{' '}
                {t.owner === null ? 'nobody has pawed it' : `${nameFor(view, t.owner, mySeat)}, worth ${standingPoints(t)}`}
              </li>
            ) : null,
          )}
        </ul>
      </section>

      {error && (
        <div className="notice notice--bad play__error">
          <p>{error}</p>
          {onDismissError && (
            <div className="notice__actions">
              <button type="button" className="btn btn--ghost btn--small" onClick={onDismissError}>
                Dismiss
              </button>
            </div>
          )}
        </div>
      )}

      {settled && view.phase === 'roundover' && (
        <section className="panel play__over" aria-label="Round result">
          <div className="stack">
            <button type="button" className="btn btn--primary btn--block" onClick={onNext} disabled={busy}>
              Next round
            </button>
            <p className="field__hint play__hint">What stood on the table has been counted. A fresh table; the next player along paws first.</p>
          </div>
        </section>
      )}

      {settled && over && (
        <section className="panel play__over" aria-label="Game result">
          <div className="stack">
            <button type="button" className="btn btn--primary btn--block" onClick={onRematch} disabled={busy}>
              Play again
            </button>
            <p className="field__hint play__hint">Everyone starts from nothing; the next player along paws first.</p>
          </div>
        </section>
      )}

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
