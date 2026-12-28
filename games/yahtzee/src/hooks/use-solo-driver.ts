/**
 * Plays the cats' turns.
 *
 * One effect, keyed on the state's version: if a cat is on turn, its next step
 * is decided at once and carried out after a visible pause. A re-roll takes two
 * pauses, so the dice the cat is keeping are shown as held before the others
 * roll. Timers are cancelled when the state changes or the screen unmounts, so
 * nothing fires into a stale game, and remounting simply schedules them again.
 */
import { useEffect } from 'react';
import { decide, isCatUid } from '@/ai';
import { CAT_PACE, wait } from '@/pace';
import { useSoloStore } from '@/store/soloStore';
import { randomSeed } from '@/util/seed';

export function useSoloDriver(): void {
  const version = useSoloStore((s) => s.state?.version);

  useEffect(() => {
    const { state, difficulty, send, setHolds } = useSoloStore.getState();
    if (!state || state.phase === 'over' || !isCatUid(state.turnUid)) return;
    const uid = state.turnUid;
    const decision = decide(state, difficulty);

    let timer: number;
    if (decision.kind === 'score') {
      timer = window.setTimeout(() => send(decision, uid), wait(CAT_PACE.score));
    } else {
      const roll = () => send({ ...decision, seed: randomSeed() }, uid);
      if (state.phase === 'roll') {
        timer = window.setTimeout(roll, wait(CAT_PACE.opening));
      } else {
        timer = window.setTimeout(() => {
          setHolds(decision.keep);
          timer = window.setTimeout(roll, wait(CAT_PACE.hold));
        }, wait(CAT_PACE.think));
      }
    }
    return () => window.clearTimeout(timer);
  }, [version]);
}
