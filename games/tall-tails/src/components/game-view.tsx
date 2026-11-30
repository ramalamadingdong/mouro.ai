/**
 * The playing screen, shared by the cats and online rooms: the players and
 * their lives, one line saying what is happening, the table (the claim to
 * beat, the cup, and what has been said this round), and the buttons for
 * whoever is on turn: shake the cup, say what is under it, believe it or lift
 * it. When the game is over, the winner and "Play again".
 *
 * Presentational: it knows nothing about stores or the network. The routes
 * pass in the state and the callbacks, and add the seeds that throws need.
 *
 * Only this device's own cup is ever shown uncovered. Online the whole state
 * is readable by every seated player (see AGENTS.md on the trust model); this
 * is the one place that decides what is shown.
 */
import { useState } from 'react';
import {
  LADDER,
  WHISKERS,
  beats,
  canBelieve,
  canYield,
  claimHolds,
  gameWinner,
  rollLabel,
  rollName,
  saidList,
  type GameState,
  type Roll,
} from '@/engine';
import { Avatar } from '@/components/avatar';
import { ClaimChip, Cup, Lives, Pair } from '@/components/dice';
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
  onRoll: () => void;
  onClaim: (value: Roll) => void;
  onBelieve: () => void;
  onDoubt: () => void;
  onYield: () => void;
  /** Start a new game when this one is over. */
  onRematch: () => void;
  onLeave: () => void;
  leaveLabel: string;
}

function nameFor(state: GameState, seat: number, mySeat: number | null): string {
  return seat === mySeat ? 'You' : (state.players[seat]?.name ?? 'Player');
}

/** "loses" for a cat, "lose" for you. */
const verb = (seat: number, mySeat: number | null, one: string, you: string) => (seat === mySeat ? you : one);

function statusLine(state: GameState, mySeat: number | null, thinkingSeat: number | null): string {
  if (state.phase === 'gameover') {
    const won = gameWinner(state);
    if (won === null) return 'Game over';
    return won === mySeat ? 'You win — the last cat with lives!' : `${nameFor(state, won, mySeat)} wins the game`;
  }
  const seat = state.toAct as number;
  const name = nameFor(state, seat, mySeat);
  const mine = seat === mySeat;
  if (!mine && state.players[seat].sitOut) return `${name} is away — the table will play for them`;
  switch (state.phase) {
    case 'roll':
      if (mine) return 'Your turn — shake the cup';
      return thinkingSeat === seat ? `${name} is shaking the cup…` : `${name} to shake the cup`;
    case 'claim':
      if (mine) return state.claim ? `Say more than ${rollLabel(state.claim)}` : 'Say what is under your cup';
      return thinkingSeat === seat ? `${name} is peeking under the cup…` : `${name} is peeking under the cup`;
    case 'respond':
      if (mine) return 'Believe it, or lift the cup?';
      return thinkingSeat === seat ? `${name} is thinking about it…` : `${name} to believe it or lift the cup`;
    default:
      return '';
  }
}

/** One short line about the move just made, so a cat's turn can be followed. */
function lastLine(state: GameState, mySeat: number | null): string | null {
  const m = state.lastMove;
  const who = nameFor(state, m.seat, mySeat);
  switch (m.kind) {
    case 'start':
    case 'rematch':
      return `Everyone has ${state.config.lives} ${state.config.lives === 1 ? 'life' : 'lives'}. ${who} ${verb(m.seat, mySeat, 'shakes', 'shake')} first.`;
    case 'roll':
      return `${who} shook the cup and peeked.`;
    case 'believe':
      return `${who} believed it, took the cup and shook it again.`;
    case 'claim':
      return `${who} ${verb(m.seat, mySeat, 'says', 'said')} ${rollName(m.value ?? WHISKERS)}.`;
    case 'away':
      return m.value
        ? `${who} is away, so the table said ${rollName(m.value)} for them.`
        : `${who} is away, so the table lifted the cup for them.`;
    case 'doubt':
    case 'yield':
      return null; // the reveal panel says it
    default:
      return null;
  }
}

/** What happened at the end of the last round, in a sentence or two. */
function revealText(state: GameState, mySeat: number | null): string | null {
  const r = state.reveal;
  if (!r) return null;
  const teller = nameFor(state, r.claimer, mySeat);
  const by = nameFor(state, r.by, mySeat);
  const loser = nameFor(state, r.loser, mySeat);
  const lives = r.lost === 1 ? 'a life' : 'two lives';
  const out = state.players[r.loser].lives === 0 ? ` and ${verb(r.loser, mySeat, 'is', 'are')} out` : '';
  const said = `${teller} said ${rollName(r.claim)}`;
  if (r.kind === 'yield') {
    return `${said}. ${by} let it stand and ${verb(r.by, mySeat, 'loses', 'lose')} ${lives}${out}.`;
  }
  return `${said}. ${by} lifted the cup: ${rollName(r.cup as Roll)}. ${loser} ${verb(r.loser, mySeat, 'loses', 'lose')} ${lives}${out}.`;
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
  onRoll,
  onClaim,
  onBelieve,
  onDoubt,
  onYield,
  onRematch,
  onLeave,
  leaveLabel,
}: GameViewProps) {
  const [helpOpen, setHelpOpen] = useState(false);
  // A chosen claim belongs to one position: it lapses when the state moves on.
  const [picked, setPicked] = useState<{ value: Roll; version: number } | null>(null);
  const choice = picked !== null && picked.version === state.version ? picked.value : null;

  const over = state.phase === 'gameover';
  const myTurn = mySeat !== null && !over && state.toAct === mySeat;
  const canAct = myTurn && !busy;
  const said = saidList(state.said);
  const roundStart = state.phase === 'roll' || (state.phase === 'claim' && state.claim === null && said.length === 0);
  const showReveal = state.reveal !== null && (roundStart || over);
  const myCup = myTurn && state.phase === 'claim' ? state.cup : null;
  // The cup a lifted reveal shows, while the next round has not been shaken yet.
  const lifted = state.phase === 'roll' || over ? (state.reveal?.cup ?? null) : null;
  const shaking = state.lastMove.kind === 'roll' || state.lastMove.kind === 'believe' || (state.lastMove.kind === 'away' && state.lastMove.value !== null);
  const lastDoubt = state.reveal?.kind === 'doubt';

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
            `Round ${state.round}`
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
              data-winner={over && p.lives > 0 ? 'true' : 'false'}
              data-out={p.lives === 0 ? 'true' : 'false'}
              data-thinking={thinkingSeat === seat ? 'true' : 'false'}
            >
              <span className="score__avatar">
                <Avatar uid={p.uid} name={p.name} />
              </span>
              <span className="score__name">
                {nameFor(state, seat, mySeat)}
                {gone && <span className="score__away">away</span>}
              </span>
              {p.lives > 0 ? (
                <Lives left={p.lives} of={state.config.lives} />
              ) : (
                <span className="score__out">out</span>
              )}
            </li>
          );
        })}
      </ol>

      <div className="play__lines">
        <p className="play__status" role="status" data-seat={state.toAct ?? gameWinner(state) ?? undefined}>
          {statusLine(state, mySeat, thinkingSeat)}
        </p>
        <p className="play__last">{lastLine(state, mySeat)}</p>
      </div>

      <section className="felt" aria-label="The table" data-myturn={myTurn ? 'true' : 'false'}>
        <div className="felt__claim" aria-live="polite">
          {state.claim && state.claimBy !== null ? (
            <>
              <span className="felt__label">
                {nameFor(state, state.claimBy, mySeat)} {verb(state.claimBy, mySeat, 'says', 'said')}
              </span>
              <Pair roll={state.claim} size="md" />
              <span className="felt__claim-name">{rollName(state.claim)}</span>
            </>
          ) : (
            <span className="felt__label">
              {lifted ? 'What was under the cup' : over ? 'Game over' : 'A new round — nothing said yet'}
            </span>
          )}
        </div>

        <div className="felt__cup" data-open={myCup || lifted ? 'true' : 'false'}>
          {myCup ? (
            <>
              <span className="felt__dice" aria-label={`Under your cup: ${rollName(myCup)}`}>
                <Pair roll={myCup} size="lg" />
              </span>
              <span className="felt__lifted">
                <Cup />
              </span>
            </>
          ) : lifted ? (
            <>
              <span className="felt__dice" aria-label={`Under the cup: ${rollName(lifted)}`}>
                <Pair roll={lifted} size="lg" />
              </span>
              <span className="felt__lifted">
                <Cup />
              </span>
            </>
          ) : (
            <span className="felt__closed" key={state.version}>
              <Cup shaking={shaking} />
            </span>
          )}
        </div>

        {said.length > 0 && (
          <ol className="felt__said" aria-label="Said this round">
            {said.map((c, i) => (
              <li key={`${i}${c.roll}`} className="felt__said-item" data-seat={c.seat}>
                <ClaimChip roll={c.roll} />
              </li>
            ))}
          </ol>
        )}
      </section>

      {showReveal && (
        <section
          className="notice play__reveal"
          data-seat={state.reveal?.loser}
          aria-label="How the last round ended"
        >
          <p>
            {lastDoubt && (
              <strong className="play__reveal-head">
                {claimHolds(state.reveal?.cup as Roll, state.reveal?.claim as Roll) ? 'It was true!' : 'A tall tale!'}{' '}
              </strong>
            )}
            {revealText(state, mySeat)}
          </p>
        </section>
      )}

      {myTurn && state.phase === 'roll' && (
        <section className="act" aria-label="Your move">
          <button type="button" className="btn btn--primary btn--block btn--big" onClick={onRoll} disabled={!canAct}>
            Shake the cup
          </button>
        </section>
      )}

      {myTurn && state.phase === 'claim' && myCup && (
        <section className="act" aria-label="Say what is under your cup">
          <p className="act__text">
            You have <strong>{rollName(myCup)}</strong>.{' '}
            {beats(myCup, state.claim)
              ? state.claim
                ? `That beats ${rollLabel(state.claim)} — say it, or say more.`
                : 'Say it, or say more.'
              : `That does not beat ${rollLabel(state.claim as Roll)}: you will have to tell a tall tale.`}
          </p>
          <ul className="ladder" aria-label="What to say">
            {LADDER.map((r) => {
              const ok = beats(r, state.claim);
              return (
                <li key={r}>
                  <button
                    type="button"
                    className="ladder__roll"
                    data-truth={r === myCup ? 'true' : 'false'}
                    data-picked={r === choice ? 'true' : 'false'}
                    data-whiskers={r === WHISKERS ? 'true' : 'false'}
                    disabled={!canAct || !ok}
                    aria-pressed={r === choice}
                    aria-label={`${rollName(r)}${r === myCup ? ' (what you have)' : ''}`}
                    onClick={() => setPicked({ value: r, version: state.version })}
                  >
                    <Pair roll={r} size="sm" />
                    <span className="ladder__label">{rollLabel(r)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="field__hint act__hint">Lowest to highest: mixed rolls, then doubles, then the Whiskers (2-1).</p>
          <button
            type="button"
            className="btn btn--primary btn--block btn--big"
            disabled={!canAct || choice === null}
            onClick={() => choice && onClaim(choice)}
          >
            {choice ? `Say ${rollLabel(choice)}` : 'Pick what to say'}
          </button>
        </section>
      )}

      {myTurn && state.phase === 'respond' && state.claim && (
        <section className="act" aria-label="Believe it, or lift the cup">
          <p className="act__text">
            {nameFor(state, state.claimBy as number, mySeat)} says <strong>{rollName(state.claim)}</strong>.{' '}
            {canYield(state)
              ? 'Nothing beats it. Lift the cup — two lives if it is really there — or let it stand for one.'
              : 'Believe it and you take the cup and must say more. Lift it and someone loses a life.'}
          </p>
          <div className="act__row">
            <button type="button" className="btn btn--primary btn--big" onClick={onDoubt} disabled={!canAct}>
              Lift the cup!
            </button>
            {canBelieve(state) && (
              <button type="button" className="btn btn--secondary btn--big" onClick={onBelieve} disabled={!canAct}>
                Believe it &amp; shake
              </button>
            )}
            {canYield(state) && (
              <button type="button" className="btn btn--secondary btn--big" onClick={onYield} disabled={!canAct}>
                Let it stand
              </button>
            )}
          </div>
        </section>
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
        <section className="panel play__over" aria-label="Game result">
          <div className="stack">
            <button type="button" className="btn btn--primary btn--block" onClick={onRematch} disabled={busy}>
              Play again
            </button>
            <p className="field__hint play__hint">Everyone gets their lives back; the next player along shakes first.</p>
          </div>
        </section>
      )}

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
