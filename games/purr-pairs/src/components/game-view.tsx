/**
 * The playing screen, shared by the cats and online rooms: the players and
 * their pairs, one line saying what is happening, one line about the last
 * card turned, and the table of cards. Tapping a face-down card on your turn
 * turns it over. When the game is over, the winner and "Play again".
 *
 * Presentational: it knows nothing about stores or the network. The routes
 * pass in the state and the callbacks.
 *
 * Only cards that are face up for everyone are drawn face up. Online the whole
 * deck is readable by every seated player (see AGENTS.md on the trust model);
 * this is the one place that decides what is shown.
 */
import { useState } from 'react';
import {
  canFlip,
  gridOf,
  missCards,
  pairsLeft,
  pictureName,
  pictureWords,
  scores,
  winners,
  type GameState,
} from '@/engine';
import { Avatar } from '@/components/avatar';
import { CardBack, Picture } from '@/components/card-art';
import { HelpModal } from '@/components/help';
import './card.css';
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
  onFlip: (card: number) => void;
  /** Start a new game when this one is over. */
  onRematch: () => void;
  onLeave: () => void;
  leaveLabel: string;
}

function nameFor(state: GameState, seat: number, mySeat: number | null): string {
  return seat === mySeat ? 'You' : (state.players[seat]?.name ?? 'Player');
}

const pairsText = (n: number) => `${n} ${n === 1 ? 'pair' : 'pairs'}`;
const one = (state: GameState, card: number) => pictureWords(state.deck[card], 'one');

function statusLine(state: GameState, mySeat: number | null, thinkingSeat: number | null): string {
  if (state.phase === 'gameover') {
    const won = winners(state);
    const best = scores(state)[won[0]] ?? 0;
    if (won.length > 1) {
      return `A tie at ${pairsText(best)}: ${won.map((s) => nameFor(state, s, mySeat)).join(' & ')}`;
    }
    return won[0] === mySeat ? `You win with ${pairsText(best)}!` : `${nameFor(state, won[0], mySeat)} wins with ${pairsText(best)}`;
  }
  const seat = state.toAct as number;
  const name = nameFor(state, seat, mySeat);
  if (seat === mySeat) return state.up === null ? 'Your turn — turn over a card' : 'Now find its pair';
  if (state.players[seat].sitOut) return `${name} is away — the table will play for them`;
  if (thinkingSeat === seat) return `${name} is thinking…`;
  return `${name}’s turn`;
}

/** One short line about the card just turned, so a cat's turn can be followed. */
function lastLine(state: GameState, mySeat: number | null): string | null {
  const m = state.lastMove;
  const who = nameFor(state, m.seat, mySeat);
  const you = m.seat === mySeat;
  if (m.kind === 'start' || m.kind === 'rematch') {
    return `${pairsText(state.config.pairs)} on the table. ${who} ${you ? 'go' : 'goes'} first.`;
  }
  if (m.card === null) return null;
  const awayNote = m.kind === 'away' ? ' (the table played for them)' : '';
  if (m.match) return `${who} found a pair of ${pictureWords(state.deck[m.card], 'many')}${awayNote}${you && state.phase === 'playing' ? ' — go again!' : '.'}`;
  const miss = missCards(state);
  if (miss.length === 2 && miss[1] === m.card) {
    return `${who} turned ${one(state, miss[0])} and ${one(state, miss[1])} — no pair${awayNote}.`;
  }
  return `${who} turned over ${one(state, m.card)}${awayNote}.`;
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
  onFlip,
  onRematch,
  onLeave,
  leaveLabel,
}: GameViewProps) {
  const [helpOpen, setHelpOpen] = useState(false);

  const over = state.phase === 'gameover';
  const myTurn = mySeat !== null && !over && state.toAct === mySeat;
  const canAct = myTurn && !busy;
  const points = scores(state);
  const won = new Set(winners(state));
  const showing = new Set(missCards(state));
  if (state.up !== null) showing.add(state.up);
  const fresh = state.lastMove.match && state.lastMove.card !== null ? state.deck[state.lastMove.card] : null;
  const { cols, rows } = gridOf(state.config.pairs);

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
            `${pairsText(pairsLeft(state))} left`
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
          return (
            <li
              key={p.uid}
              className="score"
              data-seat={seat}
              data-turn={state.toAct === seat ? 'true' : 'false'}
              data-winner={won.has(seat) ? 'true' : 'false'}
              data-thinking={thinkingSeat === seat ? 'true' : 'false'}
            >
              <span className="score__avatar">
                <Avatar uid={p.uid} name={p.name} />
              </span>
              <span className="score__name">
                {nameFor(state, seat, mySeat)}
                {gone && <span className="score__away">away</span>}
              </span>
              <span className="score__pairs">{pairsText(points[seat])}</span>
            </li>
          );
        })}
      </ol>

      <div className="play__lines">
        <p className="play__status" role="status" data-seat={state.toAct ?? (won.size === 1 ? [...won][0] : undefined)}>
          {statusLine(state, mySeat, thinkingSeat)}
        </p>
        <p className="play__last">{lastLine(state, mySeat)}</p>
      </div>

      <section className="felt" aria-label="The cards" data-myturn={myTurn ? 'true' : 'false'}>
        <ul
          className="grid"
          style={{ ['--cols' as string]: cols, ['--rows' as string]: rows }}
          aria-label={`${cols} by ${rows} cards`}
        >
          {[...state.deck].map((id, i) => {
            const owner = state.taken[i] === '.' ? null : Number(state.taken[i]);
            const faceUp = owner !== null || showing.has(i);
            const flippable = canAct && canFlip(state, i);
            const label = faceUp
              ? `${pictureName(id)}${owner !== null ? `, taken by ${nameFor(state, owner, mySeat)}` : ''}`
              : `Card ${i + 1}, face down`;
            return (
              <li key={`${state.gameNo}-${i}`} className="grid__cell">
                <button
                  type="button"
                  className="card"
                  data-face={faceUp ? 'up' : 'down'}
                  data-taken={owner !== null ? 'true' : 'false'}
                  data-seat={owner ?? undefined}
                  data-fresh={owner !== null && id === fresh ? 'true' : 'false'}
                  data-miss={showing.has(i) && state.up !== i ? 'true' : 'false'}
                  data-last={state.lastMove.card === i ? 'true' : 'false'}
                  disabled={!flippable}
                  aria-label={label}
                  onClick={() => onFlip(i)}
                >
                  <span className="card__inner">
                    <span className="card__back">
                      <CardBack />
                    </span>
                    <span className="card__face">
                      {faceUp && <Picture id={id} />}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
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

      {over && (
        <section className="panel play__over" aria-label="Game result">
          <div className="stack">
            <button type="button" className="btn btn--primary btn--block" onClick={onRematch} disabled={busy}>
              Play again
            </button>
            <p className="field__hint play__hint">A fresh shuffle; the next player along goes first.</p>
          </div>
        </section>
      )}

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
