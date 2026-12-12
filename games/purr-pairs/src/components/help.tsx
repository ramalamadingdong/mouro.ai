/** "How to play", as a modal reachable from every screen. */
import { Modal } from '@/components/modal';
import { Picture } from '@/components/card-art';
import './help.css';

export function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="How to play" onClose={onClose}>
      <div className="help">
        <p>
          The cards lie <strong>face down</strong> on the table, and every picture is on exactly two of them: a fish
          and a fish, a ball of yarn and a ball of yarn{' '}
          <span className="help__pic">
            <Picture id="b" />
          </span>
          , and so on.
        </p>
        <p>
          On your turn, <strong>turn over one card</strong>, then <strong>a second</strong>. If they show the same
          picture, they are your pair: keep them and <strong>go again</strong>. If not, everyone gets a good look at
          them, they go face down again when the next card is turned, and the turn passes on.
        </p>
        <p>
          When every pair has been found, whoever has <strong>the most pairs</strong> wins. A tie is shared.
        </p>
        <h3 className="help__heading">Tips</h3>
        <ul className="help__tips">
          <li>Watch the other players’ turns: every card they turn over is one you can remember.</li>
          <li>Turn a card nobody has seen yet first — then, if you remember its partner, you have a pair.</li>
          <li>The cats forget too. On easy they forget quickly; on hard, hardly at all.</li>
        </ul>
      </div>
    </Modal>
  );
}
