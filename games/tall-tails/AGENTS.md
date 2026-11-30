# Tall Tails — agent notes

The old two-dice bluffing game (known as Mia or Meyer) with cats, shipped as a
static PWA at **https://mouro.ai/tall-tails/**. The third weekly cat game
(added 2026-11-30; see `../WEEKLY.md`). Two modes on one engine and one screen
(`src/components/game-view.tsx`):

- **The cats** — offline, the human against 1–3 computer players.
- **Online rooms** — 2–4 humans, room code + invite link, no computer players.

The app shell (rooms, join, lobby, presence, auth, code input, modal) was
copied from `games/tabby-eights` (which took it from `games/pawprints`,
`games/dots` and `games/holdem`) and changed as little as possible. When
fixing a bug in one of those files, check the other games too.

## Non-negotiable project constraints

- **Analytics tag stays in the page head** (`index.html`):
  `https://mouro.ai/static/js/analytics.js`. See "Analytics" in the root
  `CLAUDE.md`; CI fails without it.
- **Same stack as the other Vite games**: Vite + React 19 + TypeScript
  (strict), React Router v7, zustand v5, plain CSS custom properties, Vitest,
  oxlint. Its own `package.json` and lockfile; never npm workspaces.
- **Sub-path.** Vite `base` is `'/tall-tails/'`; the router `basename` is
  derived from `import.meta.env.BASE_URL` in `src/app.tsx`.
  `infra/Caddyfile`, `scripts/preview.mjs` and the deploy/CI workflows must
  agree with it. The URL is fixed: invite links depend on it.
- **Backend = the mouro.ai realtime server**, through `@mouro/realtime`. The
  namespace is `tall-tails` (`server/games.json`); renaming it orphans every
  room.
- **`database.rules.json` is production behaviour.** Read `RULES.md` before
  touching it, and adjust the "tall-tails rules" cases in
  `server/test/realtime.test.js`.
- **No service worker**, like the other games.
- **No image assets in the UI.** Dice, the cup, the paw-print lives and the
  cat faces are inline SVG (`src/components/dice.tsx`, `avatar.tsx`). The only
  bitmaps are the app icons, rendered from `public/icons/icon.svg` by
  `scripts/render-icons.mjs`.
- **Light and dark.** `src/theme/tokens.css` has a night palette under
  `prefers-color-scheme: dark`; `index.html` repeats `--page` for both in its
  anti-flash style. Dice stay cream in both themes so the pips keep their
  contrast.

## The trust model

Online play is client-authoritative, exactly like Hold'em and Tabby Eights:
the dice under the cup live in `rooms/<code>/state`, readable by every seated
player, and `game-view.tsx` is the one place that decides to show the cup
uncovered only to the player who shook it (and to everyone once it is
lifted). Whoever shakes also supplies the seed, so a modified client could
choose its own dice. Accepted: casual play between friends, no money; hiding
the cup properly needs server-side dice, which the server does not do. Do not
add half-measures (obfuscating the cup, splitting nodes). See
`../holdem/AGENTS.md`.

## The engine

`src/engine/` is pure TypeScript with no React / network / DOM imports, and
`src/ai/` depends only on the engine. They are the only layers with tests.

- **A roll is a two-character string**, the higher die first (`65`, `33`,
  `21`). `dice.ts` holds the ladder (3-1 lowest … 6-5, then doubles 1-1 … 6-6,
  then the Cat's Whiskers 2-1) and the odds. The round's claims are one
  string, `said`, of seat digit + roll (`065121`), at most 21 entries since
  claims must climb. One scalar each on the wire, one regex each in the rules.
- **Phases**: `roll` (the player on turn must shake), `claim` (they have
  peeked and must say more than the claim before), `respond` (the next
  player believes — and shakes again, keeping the claim to beat — or lifts
  the cup), `gameover`.
- `applyMove(state, move, uid)` never throws or mutates; the sender's uid is
  an argument. Every success path ends at `commit`, which bumps `version`,
  re-derives `turnUid` and stamps `lastMove`.
- **All randomness is a seed inside the move that throws the dice**: `roll`,
  `believe` and `away`. `crypto` lives in `src/util/seed.ts`; `rng.ts` is
  Hold'em's.
- **Rules decisions**: a claim holds if the dice show *at least* what was
  said. A claimed Whiskers cannot be believed: lifting a true one costs two
  lives, letting it stand (`yield`) costs one and the cup is not shown. The
  loser shakes first in the next round (or the next cat along if they are
  out). Cats with no lives are skipped. Each rematch starts with the seat
  after the one that started the last game.
- **The round's end** (`reveal`) stays in the state until the next round
  ends, so the screen can show what was under the cup while the next round
  starts. Nothing waits for an "OK" between rounds.
- **`away`** takes the absent player's turn deterministically: in `respond`
  it lifts the cup; otherwise it shakes (if needed) and says the truth if
  that beats the bar, else the smallest claim that does (`autoClaim`). It
  sets `sitOut`, which the player's own next move clears.
- **`normalize()` is the only cheat detection**: every roll real, claims
  climbing and matching `claim`/`claimBy`, phase consistent with cup and
  claim, lives within the game's, exactly one cat left when it is over.
  Always run states through it, off the wire and out of localStorage. It
  reads a missing `cup`, `claim`, `claimBy`, `said` or `reveal` as empty.

## The cats (`src/ai/decide.ts`)

Difficulty is how well they play; the three cats differ only in looks. They
see only what a player at the table sees (their own cup, the claims, lives).

- **easy** tells the truth when it can, says the smallest fib when it cannot,
  and lifts the cup on a noisy hunch from the odds of a fresh throw.
- **medium** reads a claim against the one before it (a teller who could
  have told the truth probably did; fibs land just above the last claim),
  and sometimes fibs a step higher than the smallest.
- **hard** the same reading, sharper, and weighs its own chance of beating
  the claim if it believes.

The settings are in `STYLE`. The test in `src/ai/__tests__` plays 2000
heads-up games of three lives per pairing and checks medium beats easy
(~70%), hard beats medium (~52%) and hard beats easy (~73%). Bluffing with
dice is mostly luck in any one game, so the edges are modest. Keep it passing
when tuning.

## Pacing

Every cat step — a shake, a claim, believing or lifting — is its own visible
step; the numbers are in `CPU_PACE` in `src/pace.ts` (1.0–1.5s to shake,
2.6–3.4s for the first shake after a cup was lifted so the result can be
read, 1.4–2.3s to claim, 1.5–2.6s to judge a claim). The owner asked for
computer players to be followable — do not speed them up to make a test
faster.

## Disconnects (online)

If the player on turn has no presence node, the other clients wait
`AWAY.graceMs` (30s; 2.5s once they are marked `sitOut`) and one sends `away`.
The rules allow it only while the presence node is absent. After the game
anyone seated can start the rematch, so nothing waits on an absent player.
See `src/hooks/use-online-away.ts` and RULES.md.

## Verify before finishing

`npm run typecheck`, `npm run lint`, `npm test` and `npm run build` clean; for
rules changes also `npm test --prefix ../../server`. For UI changes, build and
`npm run preview` from the repo root, then play a game against the cats and an
online game in two browser windows.
