/**
 * Runs the cats for the offline game.
 *
 * One effect, keyed on the state's version. Every state the table reaches is
 * shown to the cats' memories first (`observe`); then, if a cat is on turn,
 * its card is chosen straight away and turned after a visible pause from
 * `CPU_PACE`. The timer is cancelled if the state changes or the screen
 * unmounts, so nothing fires into a stale game, and a reload simply schedules
 * it afresh.
 *
 * The memories live in a ref, not in the saved game: after a reload the cats
 * have forgotten everything that was turned before it. Each cat has its own,
 * because each one forgets differently.
 */
import { useEffect, useRef } from 'react';
import { decide, emptyMemory, observe, toMove, type Memory } from '@/ai';
import { missCards } from '@/engine';
import { thinkDelay } from '@/pace';
import { useSoloStore } from '@/store/soloStore';

export function useSoloDriver(): void {
  const version = useSoloStore((s) => s.game?.version);
  const memories = useRef<Record<string, Memory>>({});

  useEffect(() => {
    const { game: state, difficulty, send, setThinking } = useSoloStore.getState();
    if (!state) return;
    for (const p of state.players) {
      if (!p.isHuman) memories.current[p.uid] = observe(memories.current[p.uid] ?? emptyMemory(), state);
    }
    if (state.toAct === null || state.phase === 'gameover') return;
    const seat = state.toAct;
    const player = state.players[seat];
    if (player.isHuman) return;

    // Math.random is fine HERE, in the app shell; the AI takes it as an argument.
    const decision = decide(state, memories.current[player.uid], difficulty, Math.random);
    const delay = thinkDelay({
      second: state.up !== null,
      afterMiss: missCards(state).length > 0,
      afterPair: state.lastMove.match,
    });
    setThinking(seat);
    const timer = setTimeout(() => send(toMove(decision), player.uid), delay);
    return () => {
      clearTimeout(timer);
      setThinking(null);
    };
  }, [version]);
}
