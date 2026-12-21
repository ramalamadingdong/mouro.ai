# Whisker Whist — agent notes

German whist (the classic two-handed trick-taking game) with a cat deck —
fish, yarn, mice, bells, tabbies on the picture cards — shipped as a static
PWA at **https://mouro.ai/whisker-whist/**. The sixth weekly cat game (added
2026-12-20; see `../WEEKLY.md`). Two modes on one engine and one screen
(`src/components/game-view.tsx`):

- **Play a cat** — offline, the human against one computer cat (the cat you
  pick is the level).
- **Online rooms** — exactly 2 humans, room code + invite link, no computer
  players.

The app shell (rooms, join, lobby, presence, auth, code input, modal) was
copied from `games/kibble-bowls` (which took it from `games/purr-pairs`,
`games/tall-tails`, `games/tabby-eights`, `games/pawprints`, `games/dots`
and `games/holdem`) and changed as little as possible; the cards, suit marks,
tokens and most of the table's CSS are Tabby Eights'. When fixing a bug in one
of those files, check the other games too. German whist is a two-player game,
so `RULES.MAX_PLAYERS` is 2 and the lobby, `joinRoom()` and the rules all stop
at two.

## Non-negotiable project constraints

- **Analytics tag stays in the page head** (`index.html`):
  `https://mouro.ai/static/js/analytics.js`. See "Analytics" in the root
  `CLAUDE.md`; CI fails without it.
- **Same stack as the other Vite games**: Vite + React 19 + TypeScript
  (strict), React Router v7, zustand v5, plain CSS custom properties, Vitest,
  oxlint. Its own `package.json` and lockfile; never npm workspaces.
- **Sub-path.** Vite `base` is `'/whisker-whist/'`; the router `basename` is
  derived from `import.meta.env.BASE_URL` in `src/app.tsx`.
  `infra/Caddyfile`, `scripts/preview.mjs` and the deploy/CI workflows must
  agree with it. The URL is fixed: invite links depend on it.
- **Backend = the mouro.ai realtime server**, through `@mouro/realtime`. The
  namespace is `whisker-whist` (`server/games.json`); renaming it orphans every
  room.
- **`database.rules.json` is production behaviour.** Read `RULES.md` before
  touching it, and adjust the "whisker-whist rules" cases in
  `server/test/realtime.test.js`.
- **No service worker**, like the other games.
- **No image assets in the UI.** Cards, suit marks, the tabby faces on the
  picture cards and the cat avatars are CSS and inline SVG
  (`src/components/cards.tsx`, `avatar.tsx`). The only bitmaps are the app
  icons, rendered from `public/icons/icon.svg` by `scripts/render-icons.mjs`.
- **Light and dark.** `src/theme/tokens.css` has a night palette under
  `prefers-color-scheme: dark`; `index.html` repeats `--page` for both in its
  anti-flash style. Card faces stay cream in both themes so the suit inks keep
  their contrast; a suit mark off a card sits on a cream `.suit-chip`.

## The trust model

Online play is client-authoritative, exactly like Hold'em and Tabby Eights:
both hands and the stock live in `rooms/<code>/state`, readable by both
players, and `game-view.tsx` is the one place that decides to show only this
device's own hand (plus the other player's `shown` cards, which everyone saw
them take). Do not add half-measures (obfuscating hands, splitting nodes). See
`../holdem/AGENTS.md`.

## The engine

`src/engine/` is pure TypeScript with no React / network / DOM imports, and
`src/ai/` depends only on the engine. They are the only layers with tests.

- **Cards are two-character strings** (`fA`, `y8`, `bT`), two low to ace
  high; a hand, the stock, the trick and the played cards are each one string
  of them. One scalar on the wire, bounded by one regex in the rules.
- **Rules decisions**: thirteen each, 26 in the stock with the top one face
  up; trumps are the suit of the first face-up card, for the whole hand. Must
  follow suit; otherwise anything. While the stock lasts the trick's winner
  takes the face-up card (added to their `shown`) and the loser the next one,
  hidden; those thirteen tricks do not count. The last thirteen do: the hand
  goes to whoever takes more (13 is odd, so never a tie) and scores the
  tricks over six. First to the target (1 = one hand, 5 or 10) wins. Seat 0
  leads the first hand of game 1; the lead of the first trick alternates hand
  by hand, and each game starts with the other seat from the last.
- A trick is finished by the second card **inside the same move** (there is
  no "collect" move): the winner leads, `lastMove.took` says what they took,
  and the screen keeps the finished trick on the table (faded, the winning
  card ringed) until the next card is played. The loser's hidden card is the
  last two characters of their hand right after the trick, which is how the
  screen says "You draw …".
- `applyMove(state, move, uid)` never throws or mutates; the sender's uid is
  an argument. Every success path ends at `commit`, which bumps `version`,
  re-derives `turnUid` and stamps `lastMove`.
- **All randomness is a seed inside the move that uses it**: the first deal
  (`createGame`), `deal` and `rematch`. `crypto` lives in `src/util/seed.ts`;
  `rng.ts` is Hold'em's.
- **`away`** plays `autoPlay(state)` for the absent player — their lowest
  playable card, trumps kept back — deterministic, so racing clients all send
  the same move. It sets `sitOut`, which the player's own next card clears.
- **`normalize()` is the only cheat detection**: all 52 cards exactly once
  across the hands, stock, trick and played cards; hand and stock sizes match
  the number of tricks played; `shown` is part of the hand; the right player
  is on turn; counted tricks add up; phase and scores agree. Always run states
  through it, off the wire and out of localStorage. It reads a missing card
  string as empty.

## The cats (`src/ai/decide.ts`)

They see only what a player at the table sees: their own hand, the played
cards, the face-up card and the other player's `shown` cards. Once the stock
is gone that is everything (every card not seen is in the other paw), so the
last thirteen tricks are perfect information.

- **Tiger, easy** — half the time any card it may play; otherwise as below.
- **Marmalade, medium** — fights for the face-up card only if it is worth it
  (a trump of seven or more, or a queen or better), wins as cheaply as it
  can, throws its lowest card otherwise, and leads its sure winners.
- **Shadow, hard** — sharper judgement of the face-up card while drawing, and
  for the last thirteen tricks an exact solver (`solve`): alpha-beta over
  whole tricks on per-suit bitmasks, with bounds remembered per position and
  touching cards searched once. About 60 ms for the first counting trick on a
  laptop and much less after; a deal that would take more than
  `SOLVE_BUDGET` positions (about 1 in 13 at the first counting trick, about
  0.2 s here) is played by the heuristic for that card instead, so a slow phone
  never freezes.

The tests in `src/ai/__tests__` check the solver against plain minimax over
the engine five cards from the end, and that medium beats easy and hard beats
medium over 200 hands (each deal played from both seats; about 75% and 65%
at the time of writing). Keep them passing when tuning.

## Pacing

The numbers are in `src/pace.ts`: a cat answers in 1.1–1.8 s, leads 1.7–2.4 s
after a trick finished (so you can see who took it and what they took), and
opens a hand after 1.2–1.6 s. The owner asked for computer players to be
followable — do not speed them up to make a test faster.

## Disconnects (online)

If the player on turn has no presence node, the other client waits
`AWAY.graceMs` (30s; 2.5s once they are marked `sitOut`) and sends `away`.
The rules allow it only while the presence node is absent. Between hands and
after the game either player can deal or start the rematch, so nothing waits
on an absent player. See `src/hooks/use-online-away.ts` and RULES.md.

## Verify before finishing

`npm run typecheck`, `npm run lint`, `npm test` and `npm run build` clean; for
rules changes also `npm test --prefix ../../server`. For UI changes, build and
`npm run preview` from the repo root, then play a game against a cat and an
online game in two browser windows.
