/**
 * The playing screen, shared by the cats and online rooms: the players with
 * how many kittens each has tucked into bed, one line saying what is
 * happening, the rug, a hint line, and — once a family is home — the result
 * with "Play again".
 *
 * Presentational: it knows nothing about stores or the network. The routes
 * pass in the state and the callbacks.
 */
import { useState } from 'react';
import {
  endedOnTime,
  kittensFor,
  kittensInBed,
  roundNo,
  roundsFor,
  targetsFrom,
  winner,
  type GameState,
} from '@/engine';
import { Avatar } from '@/components/avatar';
import { Kitten, Rug } from '@/components/rug';
import { HelpModal } from '@/components/help';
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
  onHop: (from: number, to: number) => void;
  onRematch: () => void;
  onLeave: () => void;
  leaveLabel: string;
}

function nameFor(state: GameState, seat: number, mySeat: number | null): string {
  return seat === mySeat ? 'You' : (state.players[seat]?.name ?? 'Player');
}

function statusLine(state: GameState, mySeat: number | null, thinkingSeat: number | null, holding: boolean): string {
  if (state.toAct === null) {
    const won = winner(state);
    if (won === null) return 'Time for bed — it’s a draw!';
    return won === mySeat ? 'You win — every kitten is home!' : `${nameFor(state, won, mySeat)} wins`;
  }
  const seat = state.toAct;
  if (seat === mySeat) return holding ? 'Now tap where it should go' : 'Your turn — pick up a kitten';
  const name = nameFor(state, seat, mySeat);
  if (thinkingSeat === seat) return `${name} is thinking…`;
  if (state.players[seat].sitOut) return `${name} is away — the game will move for them`;
  return `${name}’s turn`;
}

function resultLine(state: GameState, won: number | null, mySeat: number | null): string {
  const rounds = roundNo(state);
  if (endedOnTime(state)) {
    if (won === null) return `${rounds} rounds and nobody got everyone home. A dead heat — go again.`;
    return `Time’s up after ${rounds} rounds. ${nameFor(state, won, mySeat)} had the most kittens in bed.`;
  }
  if (won === null) return 'Nobody can move. Back to the baskets!';
  const who = won === mySeat ? 'You' : nameFor(state, won, mySeat);
  return `${who} tucked every kitten into bed in ${rounds} rounds.`;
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
  onHop,
  onRematch,
  onLeave,
  leaveLabel,
}: GameViewProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  // A pick belongs to one position: it lapses by itself when the rug changes.
  const [pick, setPick] = useState<{ cell: number; version: number } | null>(null);
  const over = state.phase === 'gameover';
  const won = over ? winner(state) : null;
  const myTurn = mySeat !== null && state.toAct === mySeat;
  const canPlay = myTurn && !busy;
  const chosen = canPlay && pick !== null && pick.version === state.version ? pick.cell : null;
  const targets = chosen !== null ? targetsFrom(state, chosen) : new Map<number, number[]>();
  const total = kittensFor(state.config.size, state.players.length);

  function onSquare(cell: number): void {
    if (!canPlay || mySeat === null) return;
    if (chosen !== null && targets.has(cell)) {
      setPick(null);
      onHop(chosen, cell);
      return;
    }
    if (state.cells[cell] === String(mySeat) && cell !== chosen) {
      setPick({ cell, version: state.version });
      return;
    }
    setPick(null);
  }

  const stuck = chosen !== null && targets.size === 0;

  return (
    <main className="play">
      <header className="play__bar">
        <button type="button" className="btn btn--ghost btn--small" onClick={onLeave}>
          {leaveLabel}
        </button>
        <span className="play__tag">
          {tag ? (
            <>
              Room <strong className="code-text selectable">{tag}</strong>
            </>
          ) : (
            `${state.config.size}×${state.config.size} rug · ${total} kittens each`
          )}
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
        {state.players.map((p, seat) => {
          const gone = away?.has(p.uid) ?? false;
          const home = kittensInBed(state, seat);
          return (
            <li
              key={p.uid}
              className="score"
              data-seat={seat}
              data-turn={state.toAct === seat ? 'true' : 'false'}
              data-winner={won === seat ? 'true' : 'false'}
              data-thinking={thinkingSeat === seat ? 'true' : 'false'}
            >
              <span className="score__avatar">
                <Avatar uid={p.uid} name={p.name} />
              </span>
              <span className="score__name">
                {nameFor(state, seat, mySeat)}
                {gone && <span className="score__away">away</span>}
              </span>
              <span className="score__points" aria-label={`${home} of ${total} kittens in bed`}>
                <svg className="score__kitten" viewBox="-0.5 -0.5 1 1" aria-hidden="true">
                  <Kitten seat={seat} />
                </svg>
                {home}
                <span className="score__of">/{total}</span>
              </span>
            </li>
          );
        })}
      </ol>

      <p className="play__status" role="status" data-seat={state.toAct ?? undefined}>
        {statusLine(state, mySeat, thinkingSeat, chosen !== null)}
      </p>

      <div className="play__board" data-myturn={myTurn ? 'true' : 'false'}>
        <Rug
          state={state}
          mySeat={mySeat}
          interactive={canPlay}
          chosen={chosen}
          targets={targets}
          onSquare={onSquare}
        />
      </div>

      {!over && (
        <p className="play__hint-line">
          {stuck
            ? 'That kitten is boxed in. Pick another one.'
            : canPlay
              ? 'A dot is one step; a ring is a hop over other kittens.'
              : `Round ${roundNo(state)} of ${roundsFor(state.config.size)}`}
          {canPlay && !stuck && <span className="play__round"> Round {roundNo(state)}.</span>}
        </p>
      )}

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

      {over && (
        <section className="panel play__over">
          <p className="play__result" data-seat={won ?? undefined}>
            {resultLine(state, won, mySeat)}
          </p>
          <div className="stack">
            <button type="button" className="btn btn--primary btn--block" onClick={onRematch} disabled={busy}>
              Play again
            </button>
            <p className="field__hint play__hint">The next player along goes first.</p>
          </div>
        </section>
      )}

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
