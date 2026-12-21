/**
 * Offline play against a cat: the setup form until a game exists, then the
 * table. The game lives in soloStore (persisted), so this route is also where
 * a refresh lands back in the middle of a game.
 */
import { useNavigate } from 'react-router-dom';
import { CATS, CAT_UID_PREFIX, type Difficulty } from '@/ai';
import { TARGET_CHOICES } from '@/engine';
import { Avatar } from '@/components/avatar';
import { GameView } from '@/components/game-view';
import { Segmented } from '@/components/segmented';
import { useSoloDriver } from '@/hooks/use-solo-driver';
import { useSettingsStore } from '@/store/settingsStore';
import { SOLO_UID, useSoloStore } from '@/store/soloStore';
import { MAX_NAME_LENGTH } from '@/util/seat';
import { randomSeed } from '@/util/seed';
import './screen.css';
import './home.css';

const LEVEL_NAME: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

function Setup() {
  const navigate = useNavigate();
  const playerName = useSettingsStore((s) => s.playerName);
  const setPlayerName = useSettingsStore((s) => s.setPlayerName);
  const table = useSettingsStore((s) => s.table);
  const setTable = useSettingsStore((s) => s.setTable);
  const start = useSoloStore((s) => s.start);

  return (
    <main className="screen">
      <form
        className="screen__inner home"
        onSubmit={(e) => {
          e.preventDefault();
          start(playerName, table);
        }}
      >
        <h1 className="screen__title">Play a cat</h1>

        <div className="field">
          <label className="field__label" htmlFor="solo-name">
            Your name
          </label>
          <input
            id="solo-name"
            className="field__input"
            type="text"
            value={playerName}
            maxLength={MAX_NAME_LENGTH}
            placeholder="You"
            autoComplete="nickname"
            onChange={(e) => setPlayerName(e.target.value)}
          />
        </div>

        <fieldset className="setup__pick">
          <legend className="field__label">Which cat?</legend>
          <ul className="setup__cats">
            {CATS.map((cat) => (
              <li key={cat.id}>
                <label className="setup__cat" data-in={table.difficulty === cat.level ? 'true' : 'false'}>
                  <input
                    type="radio"
                    name="cat"
                    className="visually-hidden"
                    checked={table.difficulty === cat.level}
                    onChange={() => setTable({ difficulty: cat.level })}
                  />
                  <Avatar uid={`${CAT_UID_PREFIX}${cat.id}`} name={cat.name} />
                  <span className="setup__cat-text">
                    <span className="setup__cat-name">
                      {cat.name} <span className="setup__cat-level">{LEVEL_NAME[cat.level]}</span>
                    </span>
                    <span className="setup__cat-blurb">{cat.blurb}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>

        <Segmented
          label="Play to"
          value={table.target}
          options={TARGET_CHOICES.map((n) => ({ value: n, label: n === 1 ? 'One hand' : `${n} points` }))}
          onChange={(target) => setTable({ target })}
        />
        <p className="field__hint">A hand takes about five minutes; it scores the tricks you take over six. You lead the first hand, the cat the next.</p>

        <div className="stack">
          <button type="submit" className="btn btn--primary btn--block">
            Start
          </button>
          <button type="button" className="btn btn--ghost btn--block" onClick={() => navigate('/')}>
            Back
          </button>
        </div>
      </form>
    </main>
  );
}

function SoloGame() {
  // Mounted only while a game exists, so the driver's timers start and stop
  // with the board itself.
  useSoloDriver();
  const game = useSoloStore((s) => s.game);
  const thinkingSeat = useSoloStore((s) => s.thinkingSeat);
  const error = useSoloStore((s) => s.error);
  const send = useSoloStore((s) => s.send);
  const clearError = useSoloStore((s) => s.clearError);
  const quit = useSoloStore((s) => s.quit);
  if (!game) return null;

  return (
    <GameView
      state={game}
      mySeat={0}
      thinkingSeat={thinkingSeat}
      error={error}
      onDismissError={clearError}
      onPlay={(card) => send({ kind: 'play', card }, SOLO_UID)}
      onNext={() => send({ kind: game.phase === 'gameover' ? 'rematch' : 'deal', seed: randomSeed() }, SOLO_UID)}
      // Back to the setup form: "a different cat" is the usual reason to leave.
      onLeave={quit}
      leaveLabel="New game"
    />
  );
}

export function SoloRoute() {
  const hasGame = useSoloStore((s) => s.game !== null);
  return hasGame ? <SoloGame /> : <Setup />;
}
