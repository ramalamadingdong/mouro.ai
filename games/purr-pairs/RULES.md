# `database.rules.json` — what it enforces and why

Evaluated by the mouro.ai realtime server (`../../server`) on every read and
write; it ships with the server. Rules files cannot hold comments, so the
reasoning lives here. `npm test --prefix ../../server` ("purr-pairs rules")
exercises this file against a live server.

The room, seat, meta and presence rules are **Tall Tails' (Tabby Eights',
Pawprints', Dots', Hold'em's), unchanged**, which are yahtzee's —
`../yahtzee/RULES.md` explains them at length, in particular: **`.write`
cascades downward and `.validate` does not run on ancestors or on deletes**,
so every grant restates its node's complete shape, and every node a non-host
can write is a scalar. Only `state` differs.

## Schema

```
rooms/<CODE>/                 CODE = ^[A-HJKMNP-Z2-9]{5}$
  meta/      { host, status: 'waiting'|'playing', createdAt, updatedAt }
  seats/<uid>     "<joinedAt>|<name>"
  presence/<uid>  <last-seen ms>          exists = connected
  state/
    version, phase ('playing'|'gameover'), starter, gameNo
    config/   { pairs }                   8, 12 or 18
    players/<0..3>/ { uid, name, isHuman, sitOut }
    deck      string, one letter a–r per card (16, 24 or 36)
    taken     string of '.' or seat digit, one per card
    seen      string of '0'/'1', one per card
    up        the card turned this turn, 0..35 — ABSENT when none
    miss      two two-digit card numbers ('0412') — ABSENT when none
    toAct     seat on turn — ABSENT when the game is over
    turnUid   players[toAct].uid, or '*'
    lastMove/ { by, kind: start|flip|away|rematch, seat, card?, match }
```

## `state` — who may write

All in the `.write`, so a deep write cannot dodge them:

1. **Shape**: the required children are present; `deck`, `taken` and `seen`
   are each exactly `2 × config.pairs` long; `version` 1..1,000,000.
2. **Turn consistency** in the new state: `turnUid === '*'` with no `toAct`,
   or `toAct` 0..3 and `turnUid === players[toAct].uid`.
3. **The table is fixed**: the players' uids and `config.pairs` never change
   once there is a state.
4. **Membership**: the writer is seated or is the host.
5. **Authority**, read from the PRE-write state:
   - no state yet → the **host**, stamping `start`;
   - the writer is on turn (`data.turnUid`) and stamps `flip`;
   - nobody is on turn (`'*'`, game over) and any seated player stamps
     `rematch`;
   - somebody else is on turn, **their presence node is absent**, and a
     seated player stamps `away`.
6. **The deal is fixed**: `deck` and `gameNo` stay the same, except in a
   `rematch` (which reshuffles and counts the next game).
7. **`lastMove.by === auth.uid`**.
8. **`version` strictly increases** — no replay, and a partial deep write
   always fails.

Every child is typed and bounded (`deck` by one regex per board size), and
unknown keys are refused, so nothing in `state` can grow without bound.

## What these rules do NOT enforce

| Not enforced | What it means |
|---|---|
| **Pairs.** | The player on turn can write any well-formed `taken`/`seen`. The defence is `normalize()` on every other client, which rejects a table where half a pair is taken, a pair is split between seats, a taken or face-up card was never seen, or a miss is really a pair. Taking a pair that was never turned over in the same write, or handing your pair to someone else, is not detected. Casual play between friends. |
| **Seeing the deck.** | Every seated player can read `deck`; only `game-view.tsx` decides to draw just the face-up cards. See AGENTS.md on the trust model. |
| **What an `away` or `rematch` write changes.** | Rule 5 checks the label, not the diff. |
| **The 30-second grace before `away`.** | The rules see that presence is absent, not for how long. The grace is the honest client's manners. |
| **The 4-player cap.** | Rules cannot count children; `joinRoom()` checks it and `seatOrder` truncates. |
