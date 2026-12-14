# Kibble Bowls — agent notes

Kalah (the best-known mancala sowing game) with cats, kibble and food bowls,
shipped as a static PWA at **https://mouro.ai/kibble-bowls/**. The fifth
weekly cat game (added 2026-12-13; see `../WEEKLY.md`). Two modes on one
engine and one screen (`src/components/game-view.tsx`):

- **Play a cat** — offline, the human against one computer cat (the cat you
  pick is the level).
- **Online rooms** — exactly 2 humans, room code + invite link, no computer
  players.

The app shell (rooms, join, lobby, presence, auth, code input, modal) was
copied from `games/purr-pairs` (which took it from `games/tall-tails`,
`games/tabby-eights`, `games/pawprints`, `games/dots` and `games/holdem`) and
changed as little as possible. When fixing a bug in one of those files, check
the other games too. Kalah is a two-player game, so `RULES.MAX_PLAYERS` is 2
and the lobby, `joinRoom()` and the rules all stop at two.

## Non-negotiable project constraints

- **Analytics tag stays in the page head** (`index.html`):
  `https://mouro.ai/static/js/analytics.js`. See "Analytics" in the root
  `CLAUDE.md`; CI fails without it.
- **Same stack as the other Vite games**: Vite + React 19 + TypeScript
  (strict), React Router v7, zustand v5, plain CSS custom properties, Vitest,
  oxlint. Its own `package.json` and lockfile; never npm workspaces.
- **Sub-path.** Vite `base` is `'/kibble-bowls/'`; the router `basename` is
  derived from `import.meta.env.BASE_URL` in `src/app.tsx`.
  `infra/Caddyfile`, `scripts/preview.mjs` and the deploy/CI workflows must
  agree with it. The URL is fixed: invite links depend on it.
- **Backend = the mouro.ai realtime server**, through `@mouro/realtime`. The
  namespace is `kibble-bowls` (`server/games.json`); renaming it orphans every
  room.
- **`database.rules.json` is production behaviour.** Read `RULES.md` before
  touching it, and adjust the "kibble-bowls rules" cases in
  `server/test/realtime.test.js`.
- **No service worker**, like the other games.
- **No image assets in the UI.** The bowls, dishes, kibble and cat faces are
  inline SVG and CSS (`src/components/bowl-art.tsx`, `avatar.tsx`,
  `board.css`). The only bitmaps are the app icons, rendered from
  `public/icons/icon.svg` (by `scripts/render-icons.mjs`).
- **Light and dark.** `src/theme/tokens.css` has a night palette under
  `prefers-color-scheme: dark`; `index.html` repeats `--page` for both in its
  anti-flash style. The bowls stay cream in both themes so the kibble keeps
  its contrast.

## The trust model

Online play is client-authoritative, like every game here: the player on
turn runs the reducer and writes the new board. There is no hidden
information in Kalah, so nothing needs hiding; the defence against a doctored
board is `normalize()` on every other client (kibble must add up) plus the
rules (only the player on turn, only the right labels, version always up).

## The engine

`src/engine/` is pure TypeScript with no React / network / DOM imports, and
`src/ai/` depends only on the engine. They are the only layers with tests.

- **The board is one string of 28 digits**: fourteen two-digit counts in
  sowing order — seat 0's bowls 0–5, seat 0's dish 6, seat 1's bowls 7–12,
  seat 1's dish 13. One scalar on the wire, one regex in the rules.
  `board.ts` holds the layout and `sow()`, which the reducer, the cats and
  the screen's replay all use.
- **Rules decisions**: sowing skips the other player's dish; last kibble in
  your own dish is a free turn; last kibble in an empty bowl of your own takes
  it and the bowl across into your dish, **only if the bowl across has
  kibble**; the game ends as soon as **either** side's bowls are all empty
  (after a move, before the next), and each player sweeps their own side
  into their own dish. Fuller dish wins; a tie is shared.
- `applyMove(state, move, uid)` never throws or mutates; the sender's uid is
  an argument. Every success path ends at `commit`, which bumps `version`,
  re-derives `turnUid` and stamps `lastMove` (`pit`, `count`, `again`,
  `took` — what the screen and the status line need).
- **No randomness at all.** The first game is started by seat 0 (the host,
  or you against a cat); each rematch by the other seat.
- **`away`** scoops for the absent player with `autoPit()`: a bowl whose last
  kibble lands in the dish (nearest the dish first), else the non-empty bowl
  nearest the dish. Deterministic, so racing clients all send the same move.
  It sets `sitOut`, which the player's own next move clears.
- **Every game ends.** A kibble on your side only moves towards your dish, and
  it can only leave your side by passing your dish (dropping one in it). So
  every move either adds to a dish (at most 72 times) or moves kibble strictly
  closer to a dish; there are no cycles. The engine test plays the table
  scooping for both sides to the end at every size.
- **`normalize()` is the only cheat detection**: two players, the kibble adds
  up to 12 × seeds, a playing board has kibble on both sides, a finished one
  has none in any bowl. Always run states through it, off the wire and out of
  localStorage. It reads a missing `toAct` or `lastMove.pit` as null.

## The cats (`src/ai/decide.ts`)

No hidden information, so the cats see what you see. They search with
alpha-beta (a free turn is searched as the same player moving again) on the
dish difference plus a little for kibble on their side.

- **Tiger, easy** — one scoop ahead, and a third of the time any bowl.
- **Marmalade, medium** — four scoops ahead; sometimes its second choice.
- **Shadow, hard** — eight scoops ahead, always its best (≈25 ms a move).

The test in `src/ai/__tests__` plays 20 games per pairing (sides alternate)
and checks medium beats easy and hard beats medium (both about 19 of 20 at
the time of writing). Keep it passing when tuning.

## The screen

`game-view.tsx` draws the board from the viewer's side, as one CSS grid:
lying across from 600px wide (your bowls along the bottom, your dish on the
right) and standing upright on a phone (your bowls down the right, your dish
at the bottom). Each place carries `--a`/`--b` and `board.css` swaps rows and
columns in the media query.

Each scoop is replayed kibble by kibble (`components/sowing.ts`): when the
state moves on by exactly one version, the board before it is re-sown with
frames. Anything else (a reload, a skipped version) just shows the new board.
Your bowls are not tappable while a replay is running.

## Pacing

The numbers are in `src/pace.ts`: 260 ms per kibble in the replay (a big
scoop is sped up to fit 4.2 s), then the cat thinks 1.0–1.8 s (0.7–1.1 s for
a free turn) before scooping. The owner asked for computer players to be
followable — do not speed them up to make a test faster.

## Disconnects (online)

If the player on turn has no presence node, the other client waits
`AWAY.graceMs` (30s; 2.5s once they are marked `sitOut`) and sends `away`.
The rules allow it only while the presence node is absent. After the game
either player can start the rematch, so nothing waits on an absent player.
See `src/hooks/use-online-away.ts` and RULES.md.

## Verify before finishing

`npm run typecheck`, `npm run lint`, `npm test` and `npm run build` clean; for
rules changes also `npm test --prefix ../../server`. For UI changes, build and
`npm run preview` from the repo root, then play a game against a cat and an
online game in two browser windows.
