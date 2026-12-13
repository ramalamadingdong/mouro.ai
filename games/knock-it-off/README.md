# Knock It Off

A push-your-luck game for cats, original to mouro.ai: there are things on a
table, and on your turn you paw one of them towards the edge. The closer to the
edge it stops, the more it is worth to you; if it goes over, every other
player gets the points instead. No sign-up; shipped as a static PWA at
**https://mouro.ai/knock-it-off/**. Added December 12, 2026.

- **Play the cats.** You against 1–3 computer cats — Marmalade, Shadow and
  Tiger — at three levels. Runs entirely on the device; a game in progress
  survives a refresh.
- **Play friends online.** 2–4 players. The host creates a room and shares a
  five-character code or an invite link; no accounts.
- **Installable.** Add it to your home screen and it opens standalone.

**How to play:** on your turn, press on a thing nobody has pawed yet, pull
back like a catapult and let go. It slides, and it is yours from then on. A
thing is worth 1, 3 or 5 to its owner depending on how close to an edge it
stands (the vase counts double). A paw is never exact: the patch drawn while
you aim shows where the thing might stop. Things bump, so a later paw can push
yours further out, back in, or off. Anything that goes over the edge on your
turn gives every other player 3 points (6 for the vase). When everything has
been pawed, what is standing is counted and a new table is laid; most points
after the last round wins, and a tie is shared.

Online games are client-authoritative like Hold'em: the player on turn works
out where things land and everyone else replays it. Fine for friends; not a
tournament platform.

## Develop

```bash
npm ci
npm run dev          # http://localhost:5173/knock-it-off/  (cats work with no server)
npm test             # engine + computer players
npm run typecheck && npm run lint && npm run build
```

For online play locally, run the realtime server (`npm start --prefix ../../server`)
and set `VITE_REALTIME_URL=ws://localhost:8787/rt` (see `.env.example`), or use
`npm run build && npm run preview` from the repo root.
