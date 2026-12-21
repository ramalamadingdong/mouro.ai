/**
 * The playing screen, shared by the cat and online rooms: the two players and
 * their scores, one line saying what is happening, the table (the stock with
 * its face-up card, the trick, and trumps), the cards the other player was
 * seen to take, your hand, and — between hands — the hand's result with
 * "Deal the next hand" / "Play again".
 *
 * Presentational: it knows nothing about stores or the network. The routes
 * pass in the state and the callbacks, and add the seeds that deals need.
 *
 * Only this device's own hand is ever drawn face up (and the cards the other
 * player took face up, which everyone saw). Online the whole state is
 * readable by every seated player (see AGENTS.md on the trust model); this is
 * the one place that decides what is shown.
 */
import { useState } from 'react';
import {
  RULES,
  SUIT_NAMES,
  canPlay,
  cardName,
  drawing,
  gameWinner,
  handPoints,
  handWinner,
  lastTrick,
  sortHand,
  split,
  suitOf,
  tricksDone,
  upCard,
  type GameState,
} from '@/engine';
import { Avatar } from '@/components/avatar';
import { CardBack, CardFace, SuitMark } from '@/components/cards';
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
  onPlay: (card: string) => void;
  /** Deal the next hand, or start a new game when this one is over. */
  onNext: () => void;
  onLeave: () => void;
  leaveLabel: string;
}

function nameFor(state: GameState, seat: number, mySeat: number | null): string {
  return seat === mySeat ? 'You' : (state.players[seat]?.name ?? 'Player');
}

/** "You lead" / "Shadow leads". */
const verb = (seat: number, mySeat: number | null, you: string, them: string) => (seat === mySeat ? you : them);

const tricksWord = (n: number) => (n === 1 ? '1 trick' : `${n} tricks`);
const cardsWord = (n: number) => (n === 1 ? '1 card' : `${n} cards`);

function statusLine(state: GameState, mySeat: number | null, thinkingSeat: number | null): string {
  if (state.phase === 'gameover') {
    const won = gameWinner(state);
    if (won === null) return 'Game over';
    return won === mySeat ? 'You win the game!' : `${nameFor(state, won, mySeat)} wins the game`;
  }
  if (state.phase === 'handover') {
    const won = handWinner(state);
    if (won === null) return 'Hand over';
    return won === mySeat ? 'You won the hand!' : `${nameFor(state, won, mySeat)} won the hand`;
  }
  const seat = state.toAct as number;
  if (seat === mySeat) {
    if (state.trick.length === 0) return drawing(state) ? 'Your lead — play for the face-up card' : 'Your lead';
    return `Your turn — follow ${SUIT_NAMES[suitOf(state.trick)].many} if you can`;
  }
  const name = nameFor(state, seat, mySeat);
  if (thinkingSeat === seat) return `${name} is thinking…`;
  if (state.players[seat].sitOut) return `${name} is away — the game will play for them`;
  return `${name}’s turn`;
}

/** One short line about the move just made, so a cat's turn can be followed. */
function lastLine(state: GameState, mySeat: number | null): string | null {
  const m = state.lastMove;
  const who = nameFor(state, m.seat, mySeat);
  const trumps = `Trumps are ${SUIT_NAMES[state.trump].many}.`;
  const leads = (seat: number) => `${nameFor(state, seat, mySeat)} ${verb(seat, mySeat, 'lead', 'leads')}.`;
  switch (m.kind) {
    case 'start':
    case 'rematch':
      return `${state.config.target === 1 ? 'One hand.' : `First to ${state.config.target} points.`} ${trumps} ${leads(m.seat)}`;
    case 'deal':
      return `Hand ${state.round}. ${trumps} ${leads(m.seat)}`;
    case 'play':
    case 'away': {
      const card = m.card ? cardName(m.card) : 'a card';
      if (state.trick.length > 0) {
        return m.kind === 'away'
          ? `${who} is away, so the table led ${card} for them.`
          : `${who} led ${card}.`;
      }
      // That card finished a trick: say who took it, and what for.
      const winner = state.leader;
      const w = nameFor(state, winner, mySeat);
      const played = m.kind === 'away' ? `The table played ${card} for ${who}. ` : '';
      if (m.took) {
        let line = `${played}${w} ${verb(winner, mySeat, 'take', 'takes')} the trick and ${cardName(m.took)}.`;
        // The loser's hidden card is the last one added to their hand; only they see it.
        if (mySeat !== null && mySeat !== winner) {
          const mine = state.players[mySeat].hand.slice(-2);
          if (mine.length === 2) line += ` You draw ${cardName(mine)}.`;
        }
        return line;
      }
      return `${played}${w} ${verb(winner, mySeat, 'take', 'takes')} the trick.`;
    }
    default:
      return null;
  }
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
  onPlay,
  onNext,
  onLeave,
  leaveLabel,
}: GameViewProps) {
  const [helpOpen, setHelpOpen] = useState(false);

  const playing = state.phase === 'playing';
  const myTurn = mySeat !== null && playing && state.toAct === mySeat;
  const canAct = myTurn && !busy;
  const me = mySeat ?? 0;
  const them = 1 - me;
  const hand = mySeat !== null ? sortHand(split(state.players[mySeat].hand), state.trump) : [];
  const up = upCard(state);
  const stockLeft = state.stock.length / 2;
  const done = tricksDone(state);
  const counting = !drawing(state);
  const handWon = playing ? null : handWinner(state);
  const theirShown = sortHand(split(state.players[them].shown), state.trump);

  // The trick on the table, by seat; or, when it is empty, the last one finished.
  const slots: (string | null)[] = [null, null];
  let lastTaken: number | null = null;
  if (state.trick.length > 0) {
    slots[state.leader] = state.trick;
  } else {
    const last = lastTrick(state);
    const lastMove = state.lastMove;
    if (last && (lastMove.kind === 'play' || lastMove.kind === 'away')) {
      const second = lastMove.seat;
      slots[1 - second] = last.slice(0, 2);
      slots[second] = last.slice(2, 4);
      lastTaken = state.leader;
    }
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
          ) : state.config.target === 1 ? (
            'One hand'
          ) : (
            `Hand ${state.round} · to ${state.config.target}`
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
          const count = p.hand.length / 2;
          return (
            <li
              key={p.uid}
              className="score"
              data-seat={seat}
              data-turn={state.toAct === seat ? 'true' : 'false'}
              data-winner={handWon === seat ? 'true' : 'false'}
              data-thinking={thinkingSeat === seat ? 'true' : 'false'}
            >
              <span className="score__avatar">
                <Avatar uid={p.uid} name={p.name} />
              </span>
              <span className="score__name">
                {nameFor(state, seat, mySeat)}
                {gone && <span className="score__away">away</span>}
              </span>
              <span className="score__points" aria-label={`${p.score} points`}>
                {p.score}
                <span className="score__unit" aria-hidden="true">
                  pts
                </span>
              </span>
              {counting ? (
                <span className="score__cards score__tricks">{tricksWord(p.tricks)}</span>
              ) : (
                <span className="score__cards" aria-label={cardsWord(count)}>
                  <span className="score__fan" aria-hidden="true" />
                  {count}
                </span>
              )}
            </li>
          );
        })}
      </ol>

      <div className="play__lines">
        <p className="play__status" role="status" data-seat={state.toAct ?? handWon ?? undefined}>
          {statusLine(state, mySeat, thinkingSeat)}
        </p>
        <p className="play__last">{lastLine(state, mySeat)}</p>
      </div>

      <section className="felt" aria-label="The table" data-myturn={myTurn ? 'true' : 'false'}>
        <div className="felt__stock" aria-label={up ? `Stock: ${cardsWord(stockLeft)}, ${cardName(up)} face up` : 'The stock is gone'}>
          {up ? (
            <span className="felt__stack">
              {stockLeft > 1 && (
                <span className="felt__under">
                  <CardBack size="large" />
                </span>
              )}
              <span className="felt__up" key={up}>
                <CardFace card={up} size="large" />
              </span>
            </span>
          ) : (
            <span className="card card--large felt__empty" aria-hidden="true" />
          )}
          <span className="felt__count">{up ? `${stockLeft} in the stock` : 'stock gone'}</span>
        </div>

        <div className="felt__trick" aria-label="The trick" data-last={lastTaken !== null ? 'true' : 'false'}>
          {[them, me].map((seat) => (
            <span
              key={seat}
              className="felt__slot"
              data-seat={seat}
              data-took={lastTaken === seat ? 'true' : 'false'}
              aria-label={slots[seat] ? `${nameFor(state, seat, mySeat)}: ${cardName(slots[seat] as string)}` : undefined}
            >
              {slots[seat] ? (
                <span className="felt__played" key={slots[seat]}>
                  <CardFace card={slots[seat] as string} size="large" />
                </span>
              ) : (
                <span className="card card--large felt__empty" aria-hidden="true" />
              )}
            </span>
          ))}
        </div>

        <div className="felt__trump" aria-label={`Trumps: ${SUIT_NAMES[state.trump].many}`}>
          <span className="felt__label">Trumps</span>
          <span className="suit-chip suit-chip--big">
            <SuitMark suit={state.trump} />
          </span>
          <span className="felt__label">{SUIT_NAMES[state.trump].many}</span>
        </div>

        <p className="felt__phase">
          {playing
            ? counting
              ? `Tricks that count: ${done - RULES.HAND + 1} of 13`
              : `Playing for cards: trick ${Math.min(done + 1, RULES.HAND)} of 13`
            : `All ${RULES.TRICKS} tricks played`}
        </p>
      </section>

      {playing && theirShown.length > 0 && (
        <section className="known" aria-label={`${nameFor(state, them, mySeat)} took these face up`} data-seat={them}>
          <span className="known__label">
            {nameFor(state, them, mySeat)} took face up
            <span className="known__hint"> · still in their paws</span>
          </span>
          <span className="known__cards">
            {theirShown.map((c) => (
              <CardFace key={c} card={c} size="small" />
            ))}
          </span>
        </section>
      )}

      {mySeat !== null && playing && (
        <section className="hand" aria-label="Your hand" data-myturn={myTurn ? 'true' : 'false'}>
          <ul className="hand__cards">
            {hand.map((c) => {
              const ok = canPlay(state, c);
              return (
                <li key={c}>
                  <button
                    type="button"
                    className="hand__card"
                    data-ok={myTurn && ok ? 'true' : 'false'}
                    disabled={!canAct || !ok}
                    onClick={() => {
                      if (canAct && ok) onPlay(c);
                    }}
                    aria-label={`${cardName(c)}${myTurn && !ok ? ', must follow suit' : ''}`}
                  >
                    <CardFace card={c} />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="play__hint-line">
            {myTurn
              ? state.trick.length > 0
                ? 'Tap a card to play it. Cards you may not play are dimmed.'
                : 'Tap a card to lead it.'
              : '\u00a0'}
          </p>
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

      {!playing && handWon !== null && (
        <section className="panel play__over" aria-label="Hand result">
          <p className="play__result">
            {`${nameFor(state, handWon, mySeat)} took ${state.players[handWon].tricks} of the last 13 tricks and ${verb(handWon, mySeat, 'score', 'scores')} ${handPoints(state)}.`}
          </p>
          <ul className="over__hands">
            {state.players.map((p, seat) => (
              <li key={p.uid} className="over__row" data-seat={seat}>
                <span className="over__name">{nameFor(state, seat, mySeat)}</span>
                <span className="over__tricks">{tricksWord(p.tricks)}</span>
                <span className="over__points">{p.score} pts</span>
              </li>
            ))}
          </ul>
          <div className="stack">
            <button type="button" className="btn btn--primary btn--block" onClick={onNext} disabled={busy}>
              {state.phase === 'gameover' ? 'Play again' : 'Deal the next hand'}
            </button>
            <p className="field__hint play__hint">
              {state.phase === 'gameover'
                ? 'Scores go back to nought; the other player leads first.'
                : `First to ${state.config.target} points wins. The other player leads the next hand.`}
            </p>
          </div>
        </section>
      )}

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </main>
  );
}
