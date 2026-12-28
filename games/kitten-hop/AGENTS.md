# Kitten Hop — agent notes

Halma with kittens on a rug, shipped as a static PWA at
**https://mouro.ai/kitten-hop/**. Weekly cat game (added 2026-12-27; see
`../WEEKLY.md`). Two modes on one engine and one screen
(`src/components/game-view.tsx`):

- **The cats** — offline, the human against 1–3 computer players.
- **Online rooms** — 2–4 humans, room code + invite link, no computer players.

The app shell (rooms, join, lobby, presence, auth, code input, modal) was
copied from `games/pawprints` (which took it from `games/dots` and
`games/holdem`) and changed as little as possible. When fixing a bug in one
of those files, check the other games too.

## Non-negotiable project constraints

- **Analytics tag stays in the page head** (`index.html`, or `src/app/+html.tsx` for
  Expo): `https://mouro.ai/static/js/analytics.js`. See "Analytics" in the root
  `CLAUDE.md`; CI fails without it.
- **Same stack as `games/pawprints`, `games/dots` and `games/holdem`**: Vite +
  React 19 + TypeScript (strict), React Router v7, zustand v5, plain CSS
  custom properties, Vitest, oxlint. Its own `package.json` and lockfile;
  never npm workspaces.
- **Sub-path.** Vite `base` is `'/kitten-hop/'`; the router `basename` is
  derived from `import.meta.env.BASE_URL` in `src/app.tsx`.
  `infra/Caddyfile`, `scripts/preview.mjs` and the deploy/CI workflows must
  agree with it. The URL is fixed: invite links depend on it.
- **Backend = the mouro.ai realtime server**, through `@mouro/realtime`. The
  namespace is `kitten-hop` (`server/games.json`); renaming it orphans every
  room.
- **`database.rules.json` is production behaviour.** Read `RULES.md` before
  touching it, and adjust the "kitten-hop rules" cases in
  `server/test/realtime.test.js`.
- **No service worker**, like the other games.
- **No image assets in the UI.** The rug, kittens and cat faces are inline
  SVG. The only bitmaps are the app icons, rendered from
  `public/icons/icon.svg` by `scripts/render-icons.mjs`.
- **Light and dark.** `src/theme/tokens.css` has a night palette under
  `prefers-color-scheme: dark`; `index.html` repeats `--page` for both in its
  anti-flash style. Change them together.

## The engine

`src/engine/` is pure TypeScript with no React / network / DOM imports, and
`src/ai/` depends only on the engine. They are the only layers with tests.

- **The rug is one string**, `size × size` characters row by row: `.` or the
  seat digit of the kitten there. One scalar on the wire, bounded by one regex
  in the rules. Geometry and move generation are in `rug.ts`.
- **Corners**: seat 0 top-left, 1 bottom-right, 2 top-right, 3 bottom-left;
  each heads for the opposite corner (`goalCorner`). A camp is the triangle
  of squares whose across-plus-down distance from its corner is under
  `depthFor(size, players)`: 4 rows (10 kittens) on 8×8 for two, 3 rows (6)
  for three or four; 5 (15) and 4 (10) on 10×10.
- **Moves**: one step to an empty neighbour (8 directions), or a chain of
  hops over one neighbouring kitten each to the empty square beyond, never
  landing twice on a square. `reach()` finds every destination breadth-first
  with a shortest path; the move on the wire is just `{ from, to }`, and the
  reducer re-derives the path (stored in `lastMove.path` for the trail). A
  kitten in its bed may not end its move outside it.
- **Winning** (`bedFilled`): every kitten of yours in your bed. From halfway
  through the rounds (`spoilTurn`) a full bed also counts if it holds at
  least one of yours and every other kitten in it is still in its own home
  camp — the anti-spoiling rule. Without the halfway limit a kitten could
  "win" on turn two by hopping into a bed still full of the other family's
  starting kittens (the first build did exactly that in a test).
- **The clock**: `roundsFor(size)` rounds (60 / 80). `turn` counts turns,
  including any skipped because a seat has no move at all, so the seat on
  turn is always `(starter + turn) % players`. At the limit, most kittens in
  bed wins, then fewest squares to go; an exact tie is a draw. Seeded cat
  games never get near it (2 players on 8×8 finish in ~22–30 rounds).
- `applyMove(state, move, uid)` never throws or mutates; the sender's uid is
  an argument. Every success path ends at `commit`, which bumps `version`,
  re-derives `turnUid` and stamps `lastMove`. `settle()` decides game over
  and skips stuck seats; `normalize()` reuses it.
- **No randomness at all.** The first game is started by seat 0 (the host /
  the human); each rematch passes the first move to the next seat.
- **`away`** makes `autoHop(state)` for the absent player — deterministic
  (biggest gain towards the bed, then the kitten furthest behind, then the
  lowest squares), so racing clients would all make the same move — and sets
  `sitOut`, which the player's own next move clears.
- **`normalize()` is the only cheat detection.** Every family must still have
  all its kittens, `toAct` must follow from `starter` and `turn`, the phase
  must agree with `settle()`, and the last path must end on the mover's
  kitten. Always run states through it, off the wire and out of localStorage.

## The cats (`src/ai/decide.ts`)

Difficulty is how well they play; the three cats differ only in looks. All
levels measure a family by the across-plus-down distance of its kittens to
the goal corner (so shuffling deeper into the bed counts as progress).

- **easy** usually finishes when it can, otherwise picks among the five best
  moves, and sometimes any move at all.
- **medium** always finishes when it can, otherwise the best move, with a
  small penalty on the kitten furthest behind.
- **hard** looks at what each of its best 14 moves sets up: value = now +
  0.7 × the best own follow-up, so it lines kittens up as stepping stones;
  a bigger straggler penalty.

The test in `src/ai/__tests__` checks that medium beats easy and hard beats
medium over seeded 8×8 games, and that every level finishes games at 2, 3 and
4 players on both rugs (never on the clock). Keep it passing when tuning.

## UI notes

- Tap one of your kittens to pick it up; dots mark single steps and rings
  mark hop destinations; tap one to move. Tapping anything else puts the
  kitten down. A pick lapses by itself when the state's version changes.
- The last move is drawn as a dotted trail through every square of its path,
  and the kitten bounds along it one hop per `HOP_MS`. The mover is
  positioned with a CSS `transform` style (so it can transition); every
  other kitten uses the SVG `transform` attribute. Do not put a CSS
  transform animation on those attribute-positioned groups: it would replace
  the translate and the kitten would jump to the corner. The bounce is on an
  inner group (`.rug__bounce`) for the same reason.
- Each corner is tinted in the colour of the family heading for it.
  Kittens differ by colour and by the marking on the forehead (stripes, a
  white muzzle, a diamond, a heart), so colour is never the only cue.

## Pacing

Every cat move is its own visible step; the numbers are in `src/pace.ts`: a
cat waits for the last kitten to finish hopping (`HOP_MS` per hop), then
thinks 1.0–1.7s (0.9–1.3s for the first move). The owner asked for computer
players to be followable — do not speed them up to make a test faster.

## Disconnects (online)

If the player on turn has no presence node, the other clients wait
`AWAY.graceMs` (30s; 2.5s once they are marked `sitOut`) and one sends `away`.
The rules allow it only while the presence node is absent. See
`src/hooks/use-online-away.ts` and RULES.md.

## Verify before finishing

`npm run typecheck`, `npm run lint`, `npm test` and `npm run build` clean; for
rules changes also `npm test --prefix ../../server`. For UI changes, build and
`npm run preview` from the repo root, then play a game against the cats and an
online game in two browser windows.
