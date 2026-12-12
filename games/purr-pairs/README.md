# Purr Pairs

The old memory game of pairs (Concentration) with cats: the cards lie face
down; turn over two, and if they show the same cat thing — a fish, a ball of
yarn, a mouse, a bell — they are yours and you go again.
No sign-up; shipped as a static PWA at **https://mouro.ai/purr-pairs/**.
Weekly cat game, added December 6, 2026.

- **Play the cats.** You against 1–3 computer cats — Marmalade, Shadow and
  Tiger — who remember what they have seen, well or badly, at three levels.
  8, 12 or 18 pairs. Runs entirely on the device; a game in progress survives
  a refresh.
- **Play friends online.** 2–4 players. The host creates a room and shares a
  five-character code or an invite link; no accounts.
- **Installable.** Add it to your home screen and it opens standalone.

**How to play:** on your turn, turn over one card and then a second. Same
picture: keep the pair and go again. Different: everyone sees them, they go
face down when the next card is turned, and the turn passes on. When every
pair is found, the most pairs wins; a tie is shared.

Online games are client-authoritative like Hold'em: every seated player's
phone holds the whole shuffled deck and draws only the cards that are face up.
Fine for friends; not a tournament platform.

## Develop

```bash
npm ci
npm run dev          # http://localhost:5173/purr-pairs/  (cats work with no server)
npm test             # engine + computer players
npm run typecheck && npm run lint && npm run build
```

For online play locally, run the realtime server (`npm start --prefix ../../server`)
and set `VITE_REALTIME_URL=ws://localhost:8787/rt` (see `.env.example`), or use
`npm run build && npm run preview` from the repo root.
