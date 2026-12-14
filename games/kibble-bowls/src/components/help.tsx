/** "How to play", as a modal reachable from every screen. */
import { Modal } from '@/components/modal';
import { OneKibble } from '@/components/bowl-art';
import './help.css';

export function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="How to play" onClose={onClose}>
      <div className="help">
        <p>
          Each cat has <strong>six bowls</strong> on their side of the tray and a <strong>dish</strong> at the end of
          them. Every bowl starts with the same number of kibble{' '}
          <span className="help__pic">
            <OneKibble />
          </span>
          .
        </p>
        <p>
          On your turn, tap one of your bowls to <strong>scoop</strong> all its kibble. They are dropped one at a
          time into the places after it, round the tray towards your dish: your own dish gets one, the other
          cat’s dish never does.
        </p>
        <ul className="help__tips">
          <li>
            <strong>Last kibble in your dish?</strong> Free turn — scoop again.
          </li>
          <li>
            <strong>Last kibble in an empty bowl of yours?</strong> If the bowl straight across has kibble, you take
            all of it, and that last one, into your dish.
          </li>
        </ul>
        <p>
          When either side’s bowls are all empty, each cat keeps whatever is left on their own side. The fuller dish
          wins; a tie is shared.
        </p>
        <h3 className="help__heading">Tips</h3>
        <ul className="help__tips">
          <li>A bowl holding exactly as many kibble as places to your dish gives a free turn. Take those first, nearest the dish first.</li>
          <li>Watch the other cat’s empty bowls: a full bowl across from one is a bowl about to be taken.</li>
          <li>Tiger is a kitten, Marmalade looks a few scoops ahead, Shadow looks a long way ahead.</li>
        </ul>
      </div>
    </Modal>
  );
}
