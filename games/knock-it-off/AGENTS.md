# Knock It Off — agent notes

An original push-your-luck game (not a classic re-skinned): cats paw things
towards the edge of a table. Shipped as a static PWA at
**https://mouro.ai/knock-it-off/**, added 2026-12-12 at the owner's request
(see `../WEEKLY.md`, "Games added outside the series"). Two modes on one
engine and one screen (`src/components/game-view.tsx`):

- **The cats** — offline, the human against 1–3 computer players.
- **Online rooms** — 2–4 humans, room code + invite link, no computer players.

The app shell (rooms, join, lobby, presence, auth, code input, modal) was
copied from `games/purr-pairs` (which took it from `games/tall-tails`, `games/tabby-eights`,
`games/pawprints`, `games/dots` and `games/holdem`) and changed as little as
possible. When fixing a bug in one of those files, check the other games too.

## Non-negotiable project constraints

- **Analytics tag stays in the page head** (`index.html`):
  `https://mouro.ai/static/js/analytics.js`. See "Analytics" in the root
  `CLAUDE.md`; CI fails without it.
- **Same stack as the other Vite games**: Vite + React 19 + TypeScript
  (strict), React Router v7, zustand v5, plain CSS custom properties, Vitest,
  oxlint. Its own `package.json` and lockfile; never npm workspaces.
- **Sub-path.** Vite `base` is `'/knock-it-off/'`; the router `basename` is
  derived from `import.meta.env.BASE_URL` in `src/app.tsx`.
  `infra/Caddyfile`, `scripts/preview.mjs` and the deploy/CI workflows must
  agree with it. The URL is fixed: invite links depend on it.
- **Backend = the mouro.ai realtime server**, through `@mouro/realtime`. The
  namespace is `knock-it-off` (`server/games.json`); renaming it orphans every
  room.
- **`database.rules.json` is production behaviour.** Read `RULES.md` before
  touching it, and adjust the "knock-it-off rules" cases in
  `server/test/realtime.test.js`.
- **No service worker**, like the other games.
- **No image assets in the UI.** The things on the table and the cat faces
  are inline SVG (`src/components/thing-art.tsx`, `avatar.tsx`). Every kind of
  thing differs in shape as well as colour. The only bitmaps are the app
  icons, rendered from `public/icons/icon.svg` by `scripts/render-icons.mjs`.
- **Light and dark.** `src/theme/tokens.css` has a night palette under
  `prefers-color-scheme: dark`; `index.html` repeats `--page` for both in its
  anti-flash style. The things keep their own colours in both themes.
- **The table is one SVG and one drag surface** (`touch-action: none`).
  Aiming is pointer events on that SVG, converted to table units with
  `getScreenCTM()`. There is no keyboard way to paw; the table is also listed
  in words for screen readers.

## The trust model

Online play is client-authoritative, like Hold'em: the player on turn runs
the physics and writes where everything landed (`things`), together with the
table before (`before`) and the paw (`lastMove`). Everyone else replays
`before` + `lastMove` with the same code to draw the slide, then shows
`things`. `normalize()` checks shape and consistency but does NOT re-run the
slide to compare, on purpose: if two browsers ever rounded differently, an
honest game would be refused. So a modified client could write a better
landing than its paw deserved, or skip the wobble. Accepted: casual play
between friends, no money. Do not add half-measures.

## The engine

`src/engine/` is pure TypeScript with no React / network / DOM imports, and
`src/ai/` depends only on the engine. They are the only layers with tests.

- **The table is 1000 × 1400 whole units**, things are discs seen from above
  (`things.ts`: five kinds with a radius, a grip, a mass and a worth). The
  whole table is ONE string, ten characters per thing: kind `a`–`e`, owner
  (`.` nobody, `0`–`3`, `x` fallen), x and y as four digits each. One scalar
  on the wire, one regex in the rules.
- **`physics.ts` is deterministic**: a fixed 120 Hz step, only + − × ÷ and
  `Math.sqrt`, and the result rounded to whole units (clamped onto the table,
  so rounding never tips a thing off). A thing falls the moment its CENTRE
  leaves the table. Do not add `Math.sin`/`cos`/`random` to `slide`.
- **The wobble** (`wobble()`, ±6% speed, ±0.05 rad) is added by whoever makes
  the paw (the playing screen, the cats' driver) BEFORE the move is sent; the
  move carries the final whole-number velocity. The patch drawn while aiming
  (`shotFor` in `game-view.tsx`) is exactly that spread. This is the luck in
  the game: without it everyone would park on the edge every time.
- **Scoring** (`ZONES`, `SMASH_POINTS`): centre within 50 of an edge is 5,
  within 140 is 3, within 260 is 1; × the kind's worth (vase 2). Anything
  that falls on your turn banks 3 × worth for every OTHER player. A thing
  belongs to whoever pawed it; only unpawed things may be pawed.
- **Rounds.** `playing` until nothing loose is left, then standing points are
  banked and the phase is `roundover` (anyone sends `next` with a seed) or,
  after `laps × players` rounds, `gameover` (anyone sends `rematch`).
  `players[i].score` is banked points only; `totals()` adds what is standing
  while a round is on. First paw moves one seat along each round.
- `applyMove(state, move, uid)` never throws or mutates; the sender's uid is
  an argument. Every success path ends at `commit`, which bumps `version`,
  re-derives `turnUid` and stamps `lastMove`.
- **All randomness is a seed inside the move that lays a table**:
  `createGame`, `next` and `rematch`. `crypto` lives in `src/util/seed.ts`.
- **`away`** makes a gentle, deterministic paw for the absent player
  (`autoPaw`: the first loose thing, a third of the way to its nearest edge),
  so a table of absent players still finishes. It sets `sitOut`, which the
  player's own next paw clears.
- **`normalize()`**: always run states through it, off the wire and out of
  localStorage. It reads a missing `before`, `toAct` or `lastMove.thing` as
  empty, and turns a paw that cannot be replayed into one shown without a
  slide.

## The cats (`src/ai/decide.ts`)

All three levels list the same candidate paws (each loose thing towards the
edges and corners, stopping in each band; plus a shove at a rival's thing).
Easy looks at five at random and imagines each going exactly as aimed; medium
looks at all of them the same way, so it parks on the very edge and sometimes
goes over; hard imagines each paw seven ways across the wobble and takes the
best on average. `AIM_SCALE` also gives easy and medium a bigger wobble.

The test in `src/ai/__tests__` plays 40 heads-up games per pairing and checks
the share of points: medium over easy and hard over medium (~0.6 each). Keep
it passing when tuning.

## Pacing

A cat's paw waits for the slide before it to finish on screen, then a visible
pause (`CPU_PACE.think` in `src/pace.ts`, 1.2–1.9s). The owner asked for
computer players to be followable — do not speed them up to make a test
faster. The playing screen holds the old scores until a slide has finished
(`useReplay`), so the result is never shown before the thing has stopped.

## Disconnects (online)

If the player on turn has no presence node, the other clients wait
`AWAY.graceMs` (30s; 2.5s once they are marked `sitOut`) and one sends `away`.
The rules allow it only while the presence node is absent. Between rounds and after the game
anyone seated can lay the next table or start the rematch, so nothing waits on an absent player.
See `src/hooks/use-online-away.ts` and RULES.md.

## Verify before finishing

`npm run typecheck`, `npm run lint`, `npm test` and `npm run build` clean; for
rules changes also `npm test --prefix ../../server`. For UI changes, build and
`npm run preview` from the repo root, then play a game against the cats and an
online game in two browser windows.
