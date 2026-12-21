/** "How to play", as a modal reachable from every screen. */
import { SUITS, SUIT_NAMES } from '@/engine';
import { SuitMark } from '@/components/cards';
import { Modal } from '@/components/modal';
import './help.css';

export function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} title="How to play" onClose={onClose}>
      <div className="help">
        <p>
          Two cats, one deck of 52 in four suits, ace high:
        </p>
        <p className="help__suits">
          {SUITS.map((s) => (
            <span key={s} className="help__suit">
              <span className="suit-chip">
                <SuitMark suit={s} />
              </span>
              {SUIT_NAMES[s].many}
            </span>
          ))}
        </p>
        <p>
          Each cat gets <strong>thirteen cards</strong>. The rest are the <strong>stock</strong>, with its top card
          face up. The suit of that first face-up card is <strong>trumps</strong> for the whole hand.
        </p>
        <p>
          One cat leads a card, the other plays one back. You must <strong>follow the suit led</strong> if you can;
          if you can’t, play anything. The higher card of the suit led takes the trick, unless a trump was played:
          then the trump takes it.
        </p>
        <ul className="help__tips">
          <li>
            <strong>The first thirteen tricks are for cards.</strong> Whoever takes the trick also takes the face-up
            card from the stock; the other cat takes the hidden card under it. Then the next card is turned up.
          </li>
          <li>
            <strong>The last thirteen tricks count.</strong> When the stock is gone, play out your hand. Whoever takes
            more of these tricks wins the hand and scores the tricks over six (7 tricks is 1 point, 13 is 7).
          </li>
        </ul>
        <p>The winner of each trick leads the next. The lead of the first trick takes turns from hand to hand.</p>
        <h3 className="help__heading">Tips</h3>
        <ul className="help__tips">
          <li>Not every face-up card is worth a fight. Let a low one go and throw away your worst card.</li>
          <li>Trumps win the last thirteen tricks. Collect them early.</li>
          <li>
            Cards the other cat took face up are shown by their name, as a real player would remember them. By the
            last thirteen tricks, every card you have not seen played is in their paws.
          </li>
          <li>Tiger is a kitten, Marmalade plays for the good cards, Shadow remembers everything.</li>
        </ul>
      </div>
    </Modal>
  );
}
