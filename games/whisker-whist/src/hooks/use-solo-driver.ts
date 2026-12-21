/**
 * Runs the cat for the offline game.
 *
 * One effect, keyed on the state's version. If the cat is on turn, its card
 * is chosen straight away and played after a visible pause from `CPU_PACE`
 * (longer when a trick has just finished, so you can see who took it). The
 * timer is cancelled if the state changes or the screen unmounts, so nothing
 * fires into a stale game, and a reload simply schedules it afresh.
 */
import { useEffect } from 'react';
import { decide, toMove } from '@/ai';
import { thinkDelay } from '@/pace';
import { useSoloStore } from '@/store/soloStore';

export function useSoloDriver(): void {
  const version = useSoloStore((s) => s.game?.version);

  useEffect(() => {
    const { game: state, difficulty, send, setThinking } = useSoloStore.getState();
    if (!state || state.toAct === null || state.phase !== 'playing') return;
    const seat = state.toAct;
    const player = state.players[seat];
    if (player.isHuman) return;

    // Math.random is fine HERE, in the app shell; the AI takes it as an argument.
    const decision = decide(state, difficulty, Math.random);
    const last = state.lastMove.kind;
    const delay = thinkDelay({
      opening: last === 'start' || last === 'rematch' || last === 'deal',
      afterTrick: state.trick.length === 0 && state.played.length > 0,
    });
    setThinking(seat);
    const timer = setTimeout(() => send(toMove(decision), player.uid), delay);
    return () => {
      clearTimeout(timer);
      setThinking(null);
    };
  }, [version]);
}
