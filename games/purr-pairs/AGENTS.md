# Purr Pairs — agent notes

The old memory game of pairs (Concentration) with cats, shipped as a static
PWA at **https://mouro.ai/purr-pairs/**. The fourth weekly cat game (added
2026-12-06; see `../WEEKLY.md`). Two modes on one engine and one screen
(`src/components/game-view.tsx`):

- **The cats** — offline, the human against 1–3 computer players.
- **Online rooms** — 2–4 humans, room code + invite link, no computer players.

The app shell (rooms, join, lobby, presence, auth, code input, modal) was
copied from `games/tall-tails` (which took it from `games/tabby-eights`,
`games/pawprints`, `games/dots` and `games/holdem`) and changed as little as
possible. When fixing a bug in one of those files, check the other games too.

## Non-negotiable project constraints

- **Analytics tag stays in the page head** (`index.html`):
  `https://mouro.ai/static/js/analytics.js`. See "Analytics" in the root
  `CLAUDE.md`; CI fails without it.
- **Same stack as the other Vite games**: Vite + React 19 + TypeScript
  (strict), React Router v7, zustand v5, plain CSS custom properties, Vitest,
  oxlint. Its own `package.json` and lockfile; never npm workspaces.
- **Sub-path.** Vite `base` is `'/purr-pairs/'`; the router `basename` is
  derived from `import.meta.env.BASE_URL` in `src/app.tsx`.
  `infra/Caddyfile`, `scripts/preview.mjs` and the deploy/CI workflows must
  agree with it. The URL is fixed: invite links depend on it.
- **Backend = the mouro.ai realtime server**, through `@mouro/realtime`. The
  namespace is `purr-pairs` (`server/games.json`); renaming it orphans every
  room.
- **`database.rules.json` is production behaviour.** Read `RULES.md` before
  touching it, and adjust the "purr-pairs rules" cases in
  `server/test/realtime.test.js`.
- **No service worker**, like the other games.
- **No image assets in the UI.** The eighteen card pictures, the tabby card
  back and the cat faces are inline SVG (`src/components/card-art.tsx`,
  `avatar.tsx`). Every picture differs in shape as well as colour. The only
  bitmaps are the app icons, rendered from `public/icons/icon.svg` by
  `scripts/render-icons.mjs`.
- **Light and dark.** `src/theme/tokens.css` has a night palette under
  `prefers-color-scheme: dark`; `index.html` repeats `--page` for both in its
  anti-flash style. Card faces stay cream in both themes so the pictures keep
  their contrast.

## The trust model

Online play is client-authoritative, exactly like Hold'em and Tall Tails: the
whole shuffled `deck` lives in `rooms/<code>/state`, readable by every seated
player, and `game-view.tsx` is the one place that decides to draw only the
cards that are face up (taken, the card up this turn, the last miss). The host
supplies the shuffle seed. A modified client could read every card. Accepted:
casual play between friends, no money; hiding the deck properly needs
server-side dealing, which the server does not do. Do not add half-measures
(obfuscating the deck, splitting nodes). See `../holdem/AGENTS.md`.

## The engine

`src/engine/` is pure TypeScript with no React / network / DOM imports, and
`src/ai/` depends only on the engine. They are the only layers with tests.

- **The cards are strings**, one character per card in grid order:
  `deck` (picture letter `a`–`r`, each twice), `taken` (`.` or the seat
  digit), `seen` (`0`/`1`: ever turned over). `up` is the first card of the
  turn; `miss` is the last mismatched pair as two two-digit numbers. One
  scalar each on the wire, one regex each in the rules. `cards.ts` names the
  pictures and picks the grid (4 × 4, 4 × 6, 6 × 6).
- **One move per card.** `flip` turns one card. The first of a turn sets
  `up` and puts the last miss face down; the second either takes the pair
  (same player goes again) or becomes `miss` and passes the turn. There is no
  "hide" step and nothing waits on a timer: the miss simply stays face up
  until the next card is turned, so everyone sees it at their own pace.
- `applyMove(state, move, uid)` never throws or mutates; the sender's uid is
  an argument. Every success path ends at `commit`, which bumps `version`,
  re-derives `turnUid` and stamps `lastMove`.
- **All randomness is a seed inside the move that shuffles**: `createGame`
  and `rematch`. `crypto` lives in `src/util/seed.ts`; `rng.ts` is Hold'em's.
- **Rules decisions**: most pairs wins; a tie is shared (`winners()` returns
  every seat on the top score). Each rematch is a fresh shuffle started by
  the seat after the one that started the last game.
- **`away`** turns one card for the absent player, deterministically from
  public knowledge (`autoCard`): with a card up, its partner if that has been
  seen; otherwise the first card nobody has seen; otherwise the first face-down
  card. So a table of absent players still finishes. It sets `sitOut`, which
  the player's own next move clears.
- **`normalize()` is the only cheat detection**: each picture exactly twice,
  pairs taken whole by one seat, every taken or face-up card seen, a miss of
  two different pictures, phase consistent with the cards left. Always run
  states through it, off the wire and out of localStorage. It reads a missing
  `up`, `miss` or `lastMove.card` as empty.

## The cats (`src/ai/decide.ts`)

Difficulty is how well they remember; the three cats differ only in looks.
They never read the picture of a card they have not watched being turned.

- Each cat has its own **memory** (card → when it saw it), fed every state by
  `observe()`. It is held in a ref in `use-solo-driver.ts`, not in the saved
  game, so after a reload the cats have forgotten the cards turned before it.
  `observe` also drops cards whose `seen` is `0`, so a memory can never leak
  the deck of a new game.
- Recall is a chance that fades with the number of moves since (`RECALL`):
  easy ~70% fading fast, medium ~85% fading slowly, hard ~97% barely fading.
  Cards face up right now are always known.
- With what they recall they all play the same: take a known pair; otherwise
  turn a card nobody has seen; with a card up, turn its partner if known.

The test in `src/ai/__tests__` plays 600 heads-up games of 12 pairs per
pairing and checks medium beats easy (~86%), hard beats medium (~81%), hard
beats easy (~98%). Keep it passing when tuning.

## Pacing

Every card a cat turns is its own visible step; the numbers are in `CPU_PACE`
in `src/pace.ts` (1.0–1.6s for a first card, 0.9–1.5s for the second,
2.0–2.7s for the first card after a miss so it can be looked at, 1.3–1.9s to
go again after a pair). The owner asked for computer players to be
followable — do not speed them up to make a test faster.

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
