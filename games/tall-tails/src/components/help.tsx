/** "How to play", as a modal reachable from every screen. */
import { Modal } from '@/components/modal';
import { Pair } from '@/components/dice';
import './help.css';

export function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="How to play" onClose={onClose}>
      <div className="help">
        <p>
          On your turn, <strong>shake two dice under the cup</strong> and peek. Then say what is there — the truth, or
          a tall tale. Whatever you say must be <strong>more than the claim before it</strong> this round.
        </p>
        <p>
          The next cat either <strong>believes you</strong> — takes the cup, shakes it again without looking at what you
          had, and must say more still — or <strong>lifts the cup</strong>. If the dice show at least what was said,
          the one who lifted loses a life. If not, the teller of the tall tale does.
        </p>
        <p>
          Rolls are read with the higher die first. From lowest to highest: <strong>3-1</strong>, 3-2, 4-1 … up to
          6-5; then the <strong>doubles</strong>, 1-1 up to 6-6; and best of all the <strong>Cat’s Whiskers</strong>,{' '}
          <span className="help__dice">
            <Pair roll="21" size="sm" />
          </span>{' '}
          2-1.
        </p>
        <p>
          Nothing beats the Whiskers, so it cannot be believed: lift the cup and lose <strong>two lives</strong> if it
          is really there, or let it stand and lose one.
        </p>
        <p>
          Whoever lost a life shakes first in the next round. A cat with no lives left is out; the{' '}
          <strong>last cat with lives</strong> wins.
        </p>
        <h3 className="help__heading">Tips</h3>
        <ul className="help__tips">
          <li>A claim just one step above the last is the classic fib. A big jump is often the truth.</li>
          <li>You don’t have to say everything you have — but saying less makes it easier for the next cat.</li>
          <li>Believe a low claim: you will probably beat it honestly.</li>
        </ul>
      </div>
    </Modal>
  );
}
