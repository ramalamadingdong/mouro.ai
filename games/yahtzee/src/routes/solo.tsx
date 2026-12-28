/**
 * One person against the computer cats: the setup form until a game exists,
 * then the same <Table/> every other mode renders. No network, so like
 * pass-and-play it is never gated on a connection.
 */
import { useNavigate } from 'react-router-dom';
import { CATS, CAT_UID_PREFIX } from '@/ai';
import type { GameState } from '@/engine';
import { Avatar } from '@/components/avatar';
import { CATEGORY_LABELS } from '@/components/category-labels';
import { Segmented } from '@/components/segmented';
import { Table } from '@/components/table';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { useSoloDriver } from '@/hooks/use-solo-driver';
import { useSettingsStore } from '@/store/settingsStore';
import { SOLO_UID, useSoloStore } from '@/store/soloStore';
import { randomSeed } from '@/util/seed';
import './screen.css';
import './solo.css';

function Setup() {
  const navigate = useNavigate();
  const playerName = useSettingsStore((s) => s.playerName);
  const setPlayerName = useSettingsStore((s) => s.setPlayerName);
  const cats = useSettingsStore((s) => s.cats);
  const setCats = useSettingsStore((s) => s.setCats);
  const start = useSoloStore((s) => s.start);

  return (
    <main className="screen screen--centred">
      <form
        className="screen__inner solo"
        onSubmit={(e) => {
          e.preventDefault();
          start(playerName, cats.opponents, cats.difficulty);
        }}
      >
        <h1 className="screen__title">Play the cats</h1>

        <div className="field">
          <label className="field__label" htmlFor="solo-name">
            Your name
          </label>
          <input
            id="solo-name"
            className="field__input"
            type="text"
            value={playerName}
            maxLength={24}
            placeholder="You"
            autoComplete="nickname"
            onChange={(e) => setPlayerName(e.target.value)}
          />
        </div>

        <Segmented
          label="Cats"
          value={cats.opponents}
          options={CATS.map((_, i) => ({ value: i + 1, label: String(i + 1) }))}
          onChange={(opponents) => setCats({ ...cats, opponents })}
        />

        <ul className="solo__cats" aria-label="Who is playing">
          {CATS.map((cat, i) => (
            <li key={cat.id} className="solo__cat" data-in={i < cats.opponents ? 'true' : 'false'}>
              <Avatar uid={`${CAT_UID_PREFIX}${cat.id}`} />
              <span className="solo__cat-text">
                <span className="solo__cat-name">{cat.name}</span>
                <span className="solo__cat-blurb">{cat.blurb}</span>
              </span>
            </li>
          ))}
        </ul>

        <Segmented
          label="How well the cats play"
          value={cats.difficulty}
          options={[
            { value: 'easy', label: 'Easy' },
            { value: 'medium', label: 'Medium' },
            { value: 'hard', label: 'Hard' },
          ]}
          onChange={(difficulty) => setCats({ ...cats, difficulty })}
        />

        <div className="stack">
          <button type="submit" className="btn btn--primary btn--block">
            Start game
          </button>
          <button type="button" className="btn btn--ghost btn--block" onClick={() => navigate('/')}>
            Back
          </button>
        </div>
      </form>
    </main>
  );
}

/**
 * What the last cat did, shown until the next player rolls. The dice are
 * cleared the moment a box is scored, so without this a cat's choice would
 * have to be spotted by comparing the scorecard.
 */
function lastCatScore(state: GameState): string {
  const last = state.lastMove;
  if (state.phase !== 'roll' || last?.kind !== 'score' || !last.category || last.by === SOLO_UID) return '';
  const name = state.players[last.seat]?.name ?? 'The cat';
  const box = CATEGORY_LABELS[last.category];
  return last.points === 0 ? `${name} scratched ${box}` : `${name} scored ${last.points} in ${box}`;
}

function SoloGame({ state }: { state: GameState }) {
  // Mounted only while a game exists, so the driver's timers live and die with
  // the table.
  useSoloDriver();
  const holds = useSoloStore((s) => s.holds);
  const error = useSoloStore((s) => s.error);
  const send = useSoloStore((s) => s.send);
  const setHolds = useSoloStore((s) => s.setHolds);
  const quit = useSoloStore((s) => s.quit);
  const motionSetting = useSettingsStore((s) => s.motion);
  const osReduced = useReducedMotion();
  const motion = motionSetting && !osReduced;

  return (
    <Table
      state={state}
      mySeat={0}
      holds={holds}
      pending={false}
      error={error}
      note={lastCatScore(state)}
      // The cats never need asking, so the vote is already settled.
      rematch={{ voted: false, count: 0, total: 1 }}
      motion={motion}
      onRoll={(keep) => send({ kind: 'roll', keep, seed: randomSeed() }, SOLO_UID)}
      onScore={(category) => {
        send({ kind: 'score', category }, SOLO_UID);
        // On a phone the box just tapped is a scroll below the dice, and the
        // cats play straight away: go back up so their turns can be watched.
        window.scrollTo({ top: 0, behavior: motion ? 'smooth' : 'auto' });
      }}
      onToggleHold={(i) =>
        setHolds(holds.includes(i) ? holds.filter((h) => h !== i) : [...holds, i].sort((a, b) => a - b))
      }
      onRematch={() => send({ kind: 'rematch' }, SOLO_UID)}
      // Back to the setup form: different cats is the usual reason to leave.
      onLeave={quit}
    />
  );
}

export function SoloRoute() {
  const state = useSoloStore((s) => s.state);
  return state ? <SoloGame state={state} /> : <Setup />;
}
