/**
 * One person against the computer cats, on this device. Imports nothing from
 * `@/net`, so this mode works with no server. Like pass-and-play, the game
 * lives in memory only; the setup choices persist in settingsStore.
 */
import { create } from 'zustand';
import { CATS, CAT_UID_PREFIX, type Difficulty } from '@/ai';
import { applyMove, initialGameState, type GameState, type Move } from '@/engine';

/** The person's uid. Prefixed so it can never be mistaken for a realtime uid. */
export const SOLO_UID = 'local-you';

interface SoloStore {
  state: GameState | null;
  /** Difficulty this game was started with. */
  difficulty: Difficulty;
  /** Dice held by whoever is on turn, person or cat. */
  holds: number[];
  error: string | null;
  start: (name: string, opponents: number, difficulty: Difficulty) => void;
  /** Apply a move as `uid`: the person, or the cat on turn. */
  send: (move: Move, uid: string) => void;
  setHolds: (holds: number[]) => void;
  quit: () => void;
}

export const useSoloStore = create<SoloStore>()((set, get) => ({
  state: null,
  difficulty: 'medium',
  holds: [],
  error: null,

  start: (name, opponents, difficulty) => {
    const cats = CATS.slice(0, Math.min(Math.max(opponents, 1), CATS.length));
    set({
      state: initialGameState([
        { uid: SOLO_UID, name: name.trim() || 'You' },
        ...cats.map((cat) => ({ uid: `${CAT_UID_PREFIX}${cat.id}`, name: cat.name })),
      ]),
      difficulty,
      holds: [],
      error: null,
    });
  },

  send: (move, uid) => {
    const { state, holds } = get();
    if (!state) return;
    const result = applyMove(state, move, uid);
    if (!result.ok) {
      set({ error: result.error });
      return;
    }
    // Held dice carry through a turn's rolls and never into the next turn.
    set({ state: result.state, holds: move.kind === 'roll' ? holds : [], error: null });
  },

  setHolds: (holds) => set({ holds }),
  quit: () => set({ state: null, holds: [], error: null }),
}));
