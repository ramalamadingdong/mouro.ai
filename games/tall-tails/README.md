# Tall Tails

The old two-dice bluffing game (Mia, or Meyer) with cats: shake two dice under
a ginger tabby cup, peek, and say what is there — the truth, or a tall tale.
No sign-up; shipped as a static PWA at **https://mouro.ai/tall-tails/**.
Weekly cat game, added November 30, 2026.

- **Play the cats.** You against 1–3 computer cats — Marmalade, Shadow and
  Tiger — at three levels, with 3, 6 or 9 lives each. Runs entirely on the
  device; a game in progress survives a refresh.
- **Play friends online.** 2–4 players. The host creates a room and shares a
  five-character code or an invite link; no accounts.
- **Installable.** Add it to your home screen and it opens standalone.

**How to play:** on your turn shake the cup, peek, and say what you have —
more than the claim before it this round, true or not. The next cat believes
you (takes the cup, shakes again and must say more) or lifts the cup: if the
dice show at least what was said, the one who lifted loses a life, otherwise
the teller does. Rolls rank 3-1 lowest up to 6-5, then doubles 1-1 to 6-6,
then the Cat's Whiskers (2-1), which cannot be believed: lift it and lose two
lives if it is really there, or let it stand and lose one. The last cat with
lives wins.

Online games are client-authoritative like Hold'em: every seated player's
phone holds the dice under the cup and each one only shows its own. Fine for
friends; not a tournament platform.

## Develop

```bash
npm ci
npm run dev          # http://localhost:5173/tall-tails/  (cats work with no server)
npm test             # engine + computer players
npm run typecheck && npm run lint && npm run build
```

For online play locally, run the realtime server (`npm start --prefix ../../server`)
and set `VITE_REALTIME_URL=ws://localhost:8787/rt` (see `.env.example`), or use
`npm run build && npm run preview` from the repo root.
