/**
 * Runs the cats for the offline game.
 *
 * One effect, keyed on the state's version. If a cat is on turn, its paw is
 * chosen straight away and made after the slide of the previous paw has
 * finished on screen plus a visible pause from `CPU_PACE`. The timer is
 * cancelled if the state changes or the screen unmounts, so nothing fires
 * into a stale game, and a reload simply schedules it afresh.
 *
 * Between rounds nothing happens here: the human taps "Next round".
 */
import { useEffect } from 'react';
import { AIM_SCALE, decide } from '@/ai';
import { decodeThings, slide, wobble } from '@/engine';
import { thinkDelay } from '@/pace';
import { useSoloStore } from '@/store/soloStore';

/** The beat the playing screen holds after a slide before it shows the new scores. */
const SETTLE_MS = 700;

export function useSoloDriver(): void {
  const version = useSoloStore((s) => s.game?.version);

  useEffect(() => {
    const { game: state, difficulty, send, setThinking } = useSoloStore.getState();
    if (!state || state.toAct === null || state.phase !== 'playing') return;
    const seat = state.toAct;
    const player = state.players[seat];
    if (player.isHuman) return;

    // Math.random is fine HERE, in the app shell; the AI and the engine take it as an argument.
    const aim = decide(state, difficulty, Math.random);
    if (!aim) return;
    const [vx, vy] = wobble(aim.vx, aim.vy, Math.random, AIM_SCALE[difficulty]);

    // Wait for the slide of the paw before this one to play out on screen.
    const m = state.lastMove;
    const from = m.thing !== null && state.before ? decodeThings(state.before) : null;
    const sliding = from && m.thing !== null ? slide(from, m.thing, m.vx, m.vy, false) : null;
    const watch = sliding ? sliding.ms + (sliding.fell.length > 0 ? 450 : 0) + SETTLE_MS : 0;

    let thinking: ReturnType<typeof setTimeout> | undefined;
    const show = setTimeout(() => {
      setThinking(seat);
      thinking = setTimeout(() => send({ kind: 'paw', thing: aim.thing, vx, vy }, player.uid), thinkDelay());
    }, watch);
    return () => {
      clearTimeout(show);
      clearTimeout(thinking);
      setThinking(null);
    };
  }, [version]);
}
