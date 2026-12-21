# Whisker Whist

German whist — the classic trick-taking game for two — with a cat deck:
fish, yarn, mice and bells, and tabbies on the picture cards. Thirteen cards
each and a stock with its top card face up. Win a trick and you take that
face-up card; lose it and you take the hidden one under it. When the stock is
gone, the last thirteen tricks count. No sign-up; shipped as a static PWA at
**https://mouro.ai/whisker-whist/**. Weekly cat game, added December 20, 2026.

- **Play a cat.** You against Tiger (easy), Marmalade (medium) or Shadow
  (hard, who remembers every card and plays the last thirteen tricks
  perfectly). One hand, or first to 5 or 10 points. Runs entirely on the
  device; a game in progress survives a refresh.
- **Play a friend online.** Two players. The host creates a room and shares a
  five-character code or an invite link; no accounts.
- **Installable.** Add it to your home screen and it opens standalone.

**How to play:** the suit of the first face-up stock card is trumps. One
player leads, the other plays a card back: follow the suit led if you can,
otherwise anything. The higher card of the suit led wins, unless a trump was
played. For the first thirteen tricks, the winner takes the face-up stock card
(everyone sees it) and the loser the card under it (only they see it). Then
the last thirteen tricks are played with what you hold: whoever takes more
wins the hand and scores the tricks over six.

Online games are client-authoritative like the other card games here: every
hand is in the shared state, and each phone shows only its own. Fine for
friends; not a tournament platform.

## Develop

```bash
npm ci
npm run dev          # http://localhost:5173/whisker-whist/  (the cats work with no server)
npm test             # engine + computer players
npm run typecheck && npm run lint && npm run build
```

For online play locally, run the realtime server (`npm start --prefix ../../server`)
and set `VITE_REALTIME_URL=ws://localhost:8787/rt` (see `.env.example`), or use
`npm run build && npm run preview` from the repo root.
