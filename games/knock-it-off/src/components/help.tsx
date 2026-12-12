/** "How to play", as a modal reachable from every screen. */
import { Modal } from '@/components/modal';
import { ThingIcon } from '@/components/thing-art';
import './help.css';

export function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="How to play" onClose={onClose}>
      <div className="help">
        <p>
          You are cats, and there are things on the table. On your turn, <strong>paw one thing</strong> that nobody
          has pawed yet: press on it, <strong>pull back</strong> like a catapult, and let go. From then on it is
          yours.
        </p>
        <p>
          A thing is worth more <strong>the closer it stands to an edge</strong>: 1, then 3, then 5 if it is
          teetering right on it. The vase{' '}
          <span className="help__pic">
            <ThingIcon kind="d" />
          </span>{' '}
          counts double.
        </p>
        <p>
          But if anything <strong>goes over the edge</strong> on your turn, every other player gets 3 points for it
          (6 for the vase), and it is gone.
        </p>
        <p>
          A paw is never exact. While you pull, the <strong>blue patch</strong> shows where the thing might stop. If
          the patch hangs over the edge, so might the thing.
        </p>
        <p>
          Things bump. A later paw can nudge yours further out, back towards the middle, or off. When everything has
          been pawed, the round ends and whatever is still standing is counted for its owner.{' '}
          <strong>Most points after the last round wins.</strong>
        </p>
        <h3 className="help__heading">Tips</h3>
        <ul className="help__tips">
          <li>A short paw is easier to judge than a long one: the patch grows with the distance.</li>
          <li>The glasses and the keys slide a long way and get knocked about; the plant is heavy and stays put.</li>
          <li>Something teetering is a target. Shoving a rival’s 5 off the table costs them more than it gives them.</li>
          <li>Whoever paws last in a round has nobody left to bump them.</li>
        </ul>
      </div>
    </Modal>
  );
}
