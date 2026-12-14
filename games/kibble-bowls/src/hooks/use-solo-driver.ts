/**
 * Runs the cat for the offline game.
 *
 * One effect, keyed on the state's version. If the cat is on turn, its bowl
 * is chosen straight away and scooped after the screen has finished dropping
 * the last scoop's kibble plus a visible pause from `CPU_PACE`. The timer is
 * cancelled if the state changes or the screen unmounts, so nothing fires
 * into a stale game, and a reload simply schedules it afresh.
 */
import { useEffect } from 'react';
import { decide, toMove } from '@/ai';
import { thinkDelay } from '@/pace';
import { sowSteps } from '@/components/sowing';
import { useSoloStore } from '@/store/soloStore';

export function useSoloDriver(): void {
  const version = useSoloStore((s) => s.game?.version);

  useEffect(() => {
    const { game: state, difficulty, send, setThinking } = useSoloStore.getState();
    if (!state || state.toAct === null || state.phase === 'gameover') return;
    const seat = state.toAct;
    const player = state.players[seat];
    if (player.isHuman) return;

    // Math.random is fine HERE, in the app shell; the AI takes it as an argument.
    const decision = decide(state, difficulty, Math.random);
    const delay = thinkDelay({
      again: state.lastMove.again && state.lastMove.seat === seat,
      lastSteps: sowSteps(state.lastMove),
    });
    setThinking(seat);
    const timer = setTimeout(() => send(toMove(decision), player.uid), delay);
    return () => {
      clearTimeout(timer);
      setThinking(null);
    };
  }, [version]);
}
