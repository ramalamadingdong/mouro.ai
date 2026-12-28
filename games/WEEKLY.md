# Weekly cat games

Since November 2026 a new cat-themed multiplayer game is added here every
week. This file is the ledger of what exists, so that no game is repeated and
each week's pick comes from a different family of games than the last few.

Only the newest weekly game is shown on the games hub (`site/games/`, in its
"This week's game" spot). Earlier weekly games are hidden from the hub but
never removed: they keep their folder, server namespace, rules, Caddy route,
CI/deploy entries and tests, and stay playable at their own URL so invites
already sent keep working.

A new game must also load the analytics tag in its `index.html` (or Expo
`+html.tsx`); see "Analytics" in the root `CLAUDE.md`. CI fails without it.

## Games that existed before the series

| Game | Where | What |
|---|---|---|
| Backgammon | `games/backgammon`, `/backgammon/` | Two-player backgammon, Tawleh rules, online or vs a computer cat (Expo) |
| Gin Rummy | `games/gin-rummy`, `/gin-rummy/` | Two-player gin rummy, online or vs a computer cat (Expo) |
| Yahtzee | `games/yahtzee`, `/yahtzee/` | 1–4 player dice scoring game, online or pass-and-play (Vite) |
| Texas Hold'em | `games/holdem`, `/holdem/` | 2–6 player no-limit poker, online or vs computer cats (Vite) |
| Dots and Boxes | `games/dots`, `/dots/` | 2–4 player pencil-and-paper box game, online or vs computer cats (Vite) |
| Sudoku | `site/games/sudoku`, `/games/sudoku/` | Solo number puzzle with a daily puzzle (static page) |
| Cat Café | `site/games/cat-cafe`, `/games/cat-cafe/` | Solo tile-drafting puzzle against a computer cat (static page) |

## Games added outside the series

These are permanent games with their own tile in "Our games" on the hub; they
are not weekly picks and never rotate off it.

| Added | Game | Where | What |
|---|---|---|---|
| 2026-11-23 | Blackjack | `games/blackjack`, `/blackjack/` | Blackjack against a dealer cat for up to eight: 2–8 online, or you plus 0–7 computer cats (Vite) |
| 2026-12-12 | Knock It Off | `games/knock-it-off`, `/knock-it-off/` | An original push-your-luck game (asked for by the owner, who wants original ideas rather than classics re-skinned): paw things towards the edge of a table, 1/3/5 points by how close they stop, and anything knocked off pays everyone else. 2–4 online, or you plus 1–3 computer cats (Vite) |
| 2026-11-22 | Mahjong | `games/mahjong`, `/mahjong/` | Japanese (Riichi) and Hong Kong mahjong, four-handed or heads-up, online or vs computer cats, with lessons and a coach (Vite) |

## Weekly games

| Added | Game | Slug (URL, folder, namespace) | Kind | Players |
|---|---|---|---|---|
| 2026-11-15 | Pawprints — five paws in a row on a patchwork quilt (gomoku; four in a row with 3–4 players) | `pawprints` | Board / abstract strategy | 2–4 online, or 1 vs 1–3 computer cats |
| 2026-11-23 | Tabby Eights — crazy eights with fish, yarn, mice and bells; every eight is a wild tabby; first to 50/100/200 points | `tabby-eights` | Card (shedding) | 2–4 online, or 1 vs 1–3 computer cats |
| 2026-11-30 | Tall Tails — the old two-dice bluffing game (Mia/Meyer) with a cat cup: say what's under it, truly or not; believe it or lift it; the Cat's Whiskers (2-1) is best; last cat with lives wins | `tall-tails` | Bluffing (dice) | 2–4 online, or 1 vs 1–3 computer cats |
| 2026-12-06 | Purr Pairs — the memory game of pairs (Concentration) with cat things on the cards (fish, yarn, mice, bells…); a pair is yours and you go again; most pairs wins; 8, 12 or 18 pairs | `purr-pairs` | Memory | 2–4 online, or 1 vs 1–3 computer cats |
| 2026-12-13 | Kibble Bowls — Kalah, the mancala sowing game, with kibble: scoop one of your six bowls and drop it round the tray; last in your dish is a free turn, last in an empty bowl of yours takes the bowl across; fuller dish wins; 3, 4 or 6 a bowl | `kibble-bowls` | Board / sowing (mancala) | 2 online, or 1 vs a computer cat (3 levels) |
| 2026-12-20 | Whisker Whist — German whist for two with fish, yarn, mice and bells (tabbies on the picture cards): win a trick for the face-up stock card, lose it for the hidden one under it; when the stock is gone the last thirteen tricks count and score the tricks over six; one hand, or first to 5 or 10 | `whisker-whist` | Card (trick-taking) | 2 online, or 1 vs a computer cat (3 levels) |
| 2026-12-27 | Kitten Hop — Halma on a rug: each family of kittens starts in its corner basket and races to the cat bed straight across; step one square, or hop over any kitten (in chains) to the square beyond; first with every kitten in bed wins; small 8×8 or big 10×10 rug | `kitten-hop` | Race (board) | 2–4 online, or 1 vs 1–3 computer cats (3 levels) |
