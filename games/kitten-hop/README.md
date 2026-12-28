# Kitten Hop

Halma — the old race game of hopping pieces from one corner of a board to the
other — played with kittens on a woven rug. No sign-up; shipped as a static
PWA at **https://mouro.ai/kitten-hop/**. Weekly cat game, added December 27, 2026.

- **Play the cats.** You against 1–3 computer cats — Marmalade, Shadow and
  Tiger — at three levels, on a small 8×8 or a big 10×10 rug. Runs entirely
  on the device; a game in progress survives a refresh.
- **Play friends online.** 2–4 players. The host creates a room and shares a
  five-character code or an invite link; no accounts.
- **Installable.** Add it to your home screen and it opens standalone.

**How to play:** every family of kittens starts in its basket in a corner and
races to the cat bed in the opposite corner. On your turn move one kitten:
one step to an empty square next to it (straight or diagonal), or a chain of
hops, each over one neighbouring kitten (anyone's) to the empty square
beyond. A kitten in its bed can shuffle inside it but never leave. First
family with every kitten in bed wins. From halfway through the game, a full
bed counts even if the only strangers in it are kittens that never left their
own basket; and if the rounds run out (60 small, 80 big), most kittens in bed
wins, then fewest squares to go.

Online games are client-authoritative like the other games here: the server
checks who may move, and each client checks the rug is consistent. Fine for
friends; not a tournament platform.

## Develop

```bash
npm ci
npm run dev          # http://localhost:5173/kitten-hop/  (cats work with no server)
npm test             # engine + computer players
npm run typecheck && npm run lint && npm run build
```

For online play locally, run the realtime server (`npm start --prefix ../../server`)
and set `VITE_REALTIME_URL=ws://localhost:8787/rt` (see `.env.example`), or use
`npm run build && npm run preview` from the repo root.
