/** "How to play", as a modal reachable from every screen. */
import { Modal } from '@/components/modal';
import './help.css';

export function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="How to play" onClose={onClose}>
      <div className="help">
        <p>
          Every family of kittens starts in its own <strong>basket</strong> in a corner of the rug, and is racing to
          the <strong>cat bed</strong> in the corner straight across. Each bed is tinted in the colour of the family
          heading for it.
        </p>
        <p>
          On your turn, move <strong>one kitten</strong>. Tap it, then tap where it should go:
        </p>
        <ul className="help__tips">
          <li>
            <strong>a step</strong> to an empty square next to it — across, up, down or corner to corner (a dot), or
          </li>
          <li>
            <strong>a hop</strong> over one kitten next to it — anyone’s — to the empty square just beyond. Keep hopping
            as far as you like in one turn (a ring). You can’t step after hopping.
          </li>
        </ul>
        <p>
          A kitten that has reached its bed can shuffle about inside it, but never leaves. The first family with{' '}
          <strong>every kitten in bed</strong> wins.
        </p>
        <h3 className="help__heading">Fair play</h3>
        <ul className="help__tips">
          <li>
            No hiding at home: from halfway through the game, a bed that is full counts as filled, as long as the
            only strangers in it are kittens that never left their own basket.
          </li>
          <li>
            The game has a bedtime: 60 rounds on the small rug, 80 on the big one. If it comes first, most kittens in
            bed wins, then the fewest squares still to go.
          </li>
        </ul>
        <h3 className="help__heading">Tips</h3>
        <ul className="help__tips">
          <li>Line kittens up with gaps between them: they become stepping stones for long hops.</li>
          <li>Other families’ kittens make good stepping stones too — and so can yours, for them.</li>
          <li>Don’t leave one kitten behind. You only win when the last one gets home.</li>
        </ul>
      </div>
    </Modal>
  );
}
