# Kibble Bowls

The old sowing game — Kalah, the best-known mancala — with cats: each cat has
six food bowls of kibble and a dish at the end of them. Scoop a bowl and drop
the kibble one at a time round the tray; land the last one in your dish for a
free turn, or in an empty bowl of yours to take everything across from it.
No sign-up; shipped as a static PWA at **https://mouro.ai/kibble-bowls/**.
Weekly cat game, added December 13, 2026.

- **Play a cat.** You against Tiger (easy), Marmalade (medium) or Shadow
  (hard), who look one, four or eight scoops ahead. 3, 4 or 6 kibble a bowl.
  Runs entirely on the device; a game in progress survives a refresh.
- **Play a friend online.** Two players. The host creates a room and shares a
  five-character code or an invite link; no accounts.
- **Installable.** Add it to your home screen and it opens standalone.

**How to play:** on your turn, scoop one of your six bowls and drop its
kibble one by one into the places after it, round the tray: into your own
dish, but never the other cat's. Last kibble in your dish: go again. Last
kibble in an empty bowl of yours, with kibble across from it: take both into
your dish. When either side's bowls are empty, each player keeps what is left
on their side, and the fuller dish wins; a tie is shared.

Online games are client-authoritative like the other games: the phone on turn
writes the new board, and every other phone checks it adds up. Fine for
friends; not a tournament platform.

## Develop

```bash
npm ci
npm run dev          # http://localhost:5173/kibble-bowls/  (the cats work with no server)
npm test             # engine + computer players
npm run typecheck && npm run lint && npm run build
```

For online play locally, run the realtime server (`npm start --prefix ../../server`)
and set `VITE_REALTIME_URL=ws://localhost:8787/rt` (see `.env.example`), or use
`npm run build && npm run preview` from the repo root.
