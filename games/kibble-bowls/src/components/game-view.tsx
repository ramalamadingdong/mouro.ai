/**
 * The playing screen, shared by the cat and online rooms: the two players and
 * their dishes, one line saying what is happening, one line about the last
 * scoop, and the board. Tapping one of your bowls on your turn scoops it.
 * When the game is over, the winner and "Play again".
 *
 * Presentational: it knows nothing about stores or the network. The routes
 * pass in the state and the callbacks.
 *
 * The board is drawn from the viewer's side: your bowls nearest you, your
 * dish at the end of them. On a phone the board stands upright (your bowls
 * down the right, your dish at the bottom); from 600px wide it lies across
 * (your bowls along the bottom, your dish on the right). Both are one CSS
 * grid; the media query in board.css swaps rows and columns.
 */
import { useState, type CSSProperties } from 'react';
import { bowlsOf, canSow, dishOf, scores, winners, type GameState } from '@/engine';
import { Avatar } from '@/components/avatar';
import { BowlArt, HeapArt } from '@/components/bowl-art';
import { HelpModal } from '@/components/help';
import { useSowReplay } from '@/components/sowing';
import './board.css';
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
  onSow: (pit: number) => void;
  /** Start a new game when this one is over. */
  onRematch: () => void;
  onLeave: () => void;
  leaveLabel: string;
}

function nameFor(state: GameState, seat: number, mySeat: number | null): string {
  return seat === mySeat ? 'You' : (state.players[seat]?.name ?? 'Player');
}

const kibble = (n: number) => `${n} kibble`;

function statusLine(state: GameState, mySeat: number | null, thinkingSeat: number | null): string {
  const pts = scores(state);
  if (state.phase === 'gameover') {
    const won = winners(state);
    if (won.length > 1) return `A tie — ${pts[0]} each`;
    const w = won[0];
    const score = `${pts[w]} to ${pts[1 - w]}`;
    return w === mySeat ? `You win, ${score}!` : `${nameFor(state, w, mySeat)} wins, ${score}`;
  }
  const seat = state.toAct as number;
  const name = nameFor(state, seat, mySeat);
  const again = state.lastMove.again && state.lastMove.seat === seat;
  if (seat === mySeat) return again ? 'Free turn — scoop again!' : 'Your turn — scoop one of your bowls';
  if (state.players[seat].sitOut) return `${name} is away — the table will scoop for them`;
  if (thinkingSeat === seat) return again ? `${name} goes again…` : `${name} is thinking…`;
  return again ? `${name} goes again` : `${name}’s turn`;
}

/** One short line about the last scoop, so a cat's turn can be followed. */
function lastLine(state: GameState, mySeat: number | null): string | null {
  const m = state.lastMove;
  const who = nameFor(state, m.seat, mySeat);
  const you = m.seat === mySeat;
  if (m.kind === 'start' || m.kind === 'rematch') {
    return `${kibble(state.config.seeds)} in every bowl. ${who} ${you ? 'go' : 'goes'} first.`;
  }
  if (m.pit === null) return null;
  const bowl = bowlsOf(m.seat).indexOf(m.pit) + 1;
  const awayNote = m.kind === 'away' ? ' (the table played for them)' : '';
  let line = `${who} scooped ${m.count} from bowl ${bowl}${awayNote}`;
  if (m.took > 0) line += ` and took ${m.took} from across the board!`;
  else if (m.again) line += ' — the last one landed in the dish.';
  else line += '.';
  if (state.phase === 'gameover') line += ' One side is empty, so each keeps what is left on their side.';
  return line;
}

/** Grid placement for a place on the board, as seen by `viewer`. See board.css. */
function placeStyle(i: number, viewer: number): CSSProperties {
  const near = bowlsOf(viewer).indexOf(i);
  const far = bowlsOf(1 - viewer).indexOf(i);
  let a: number;
  let b: number;
  let span = 1;
  if (i === dishOf(viewer)) [a, b, span] = [8, 1, 2];
  else if (i === dishOf(1 - viewer)) [a, b, span] = [1, 1, 2];
  else if (near >= 0) [a, b] = [2 + near, 2];
  else [a, b] = [7 - far, 1];
  return { ['--a' as string]: a, ['--b' as string]: b, ['--sb' as string]: span };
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
  onSow,
  onRematch,
  onLeave,
  leaveLabel,
}: GameViewProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  const replay = useSowReplay(state);

  const over = state.phase === 'gameover';
  const viewer = mySeat ?? 0;
  const myTurn = mySeat !== null && !over && state.toAct === mySeat;
  const canAct = myTurn && !busy && !replay.replaying;
  const shown = replay.board;
  const dishes = [shown[dishOf(0)], shown[dishOf(1)]];
  const won = new Set(replay.replaying ? [] : winners(state));
  const lastPit = state.lastMove.pit;

  function bowlLabel(i: number): string {
    const owner = bowlsOf(0).includes(i) ? 0 : 1;
    const k = bowlsOf(owner).indexOf(i) + 1;
    const whose = owner === mySeat ? 'Your' : `${nameFor(state, owner, mySeat)}’s`;
    return `${whose} bowl ${k}: ${kibble(shown[i])}`;
  }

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
            `Game ${state.gameNo}`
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
              <span className="score__pairs">{dishes[seat]} in the dish</span>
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

      <section className="tray" aria-label="The board" data-myturn={canAct ? 'true' : 'false'}>
        <div className="board">
          {[0, 1].map((seat) => {
            const i = dishOf(seat);
            return (
              <div
                key={`dish-${seat}`}
                className="dish"
                data-seat={seat}
                data-drop={replay.drop === i ? 'true' : 'false'}
                style={placeStyle(i, viewer)}
                aria-label={`${seat === mySeat ? 'Your' : `${nameFor(state, seat, mySeat)}’s`} dish: ${kibble(shown[i])}`}
                role="img"
              >
                <span className="dish__heap">
                  <HeapArt n={shown[i]} />
                </span>
                <span className="dish__count">{shown[i]}</span>
                <span className="dish__name">{seat === mySeat ? 'Your dish' : `${nameFor(state, seat, mySeat)}’s dish`}</span>
              </div>
            );
          })}
          {[...bowlsOf(0), ...bowlsOf(1)].map((i) => {
            const owner = i <= 5 ? 0 : 1;
            const legal = canAct && owner === mySeat && canSow(state, i);
            return (
              <button
                key={i}
                type="button"
                className="bowl"
                data-seat={owner}
                data-mine={owner === mySeat ? 'true' : 'false'}
                data-legal={legal ? 'true' : 'false'}
                data-drop={replay.drop === i ? 'true' : 'false'}
                data-from={lastPit === i ? 'true' : 'false'}
                style={placeStyle(i, viewer)}
                disabled={!legal}
                aria-label={bowlLabel(i)}
                onClick={() => onSow(i)}
              >
                <BowlArt n={shown[i]} />
                <span className="bowl__count">{shown[i]}</span>
              </button>
            );
          })}
        </div>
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

      {over && !replay.replaying && (
        <section className="panel play__over" aria-label="Game result">
          <div className="stack">
            <button type="button" className="btn btn--primary btn--block" onClick={onRematch} disabled={busy}>
              Play again
            </button>
            <p className="field__hint play__hint">The bowls are filled again; the other player scoops first.</p>
          </div>
        </section>
      )}

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
