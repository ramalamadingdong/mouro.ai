# `database.rules.json` — what it enforces and why

Evaluated by the mouro.ai realtime server (`../../server`) on every read and
write; it ships with the server. Rules files cannot hold comments, so the
reasoning lives here. `npm test --prefix ../../server` ("kibble-bowls rules")
exercises this file against a live server.

The room, seat, meta and presence rules are **Purr Pairs'**, unchanged, which
are Hold'em's and yahtzee's — `../yahtzee/RULES.md` explains them at length,
in particular: **`.write` cascades downward and `.validate` does not run on
ancestors or on deletes**, so every grant restates its node's complete shape,
and every node a non-host can write is a scalar. Only `state` differs.

## Schema

```
rooms/<CODE>/                 CODE = ^[A-HJKMNP-Z2-9]{5}$
  meta/      { host, status: 'waiting'|'playing', createdAt, updatedAt }
  seats/<uid>     "<joinedAt>|<name>"
  presence/<uid>  <last-seen ms>          exists = connected
  state/
    version, phase ('playing'|'gameover'), starter (0|1), gameNo
    config/   { seeds }                   3, 4 or 6
    players/<0|1>/ { uid, name, isHuman, sitOut }     exactly two
    board     28 digits: fourteen two-digit counts
    toAct     0|1 — ABSENT when the game is over
    turnUid   players[toAct].uid, or '*'
    lastMove/ { by, kind: start|sow|away|rematch, seat, pit?, count, again, took }
```

## `state` — who may write

All in the `.write`, so a deep write cannot dodge them:

1. **Shape**: the required children are present; exactly players `0` and `1`
   (no `2`); `version` 1..1,000,000.
2. **Turn consistency** in the new state: `turnUid === '*'` with no `toAct`,
   or `toAct` 0|1 and `turnUid === players[toAct].uid`.
3. **Fixed for the room**: the two player uids and `config/seeds` never
   change once there is a state.
4. **Membership**: the writer is seated or is the host.
5. **Authority**, read from the PRE-write state:
   - no state yet → the **host**, stamping `start`;
   - otherwise the writer must be one of the two players, and either
     - is on turn (`data.turnUid`) and stamps `sow`;
     - nobody is on turn (`'*'`, game over) and stamps `rematch`;
     - somebody else is on turn, **their presence node is absent**, and the
       writer stamps `away`.
6. **`gameNo`** changes only with a `rematch`.
7. **`lastMove.by === auth.uid`**.
8. **`version` strictly increases** — no replay, and a partial deep write
   always fails.

Every child is typed and bounded (`pit` 0–12 but never 6, `count` and `took`
0–72), and unknown keys are refused.

## What these rules do NOT enforce

| Not enforced | What it means |
|---|---|
| **Kalah.** | The player on turn can write any well-formed board. The defence is `normalize()` on every other client, which rejects a board whose kibble does not add up to 12 × seeds, or whose phase does not match its bowls. Moving kibble between your own bowls is not detected. Casual play between friends. |
| **What an `away` or `rematch` write changes.** | Rule 5 checks the label, not the diff. |
| **The 30-second grace before `away`.** | The rules see that presence is absent, not for how long. The grace is the honest client's manners. |
| **The 2-player cap on seats.** | Rules cannot count children; `joinRoom()` checks it and `seatOrder` truncates. A third seat that slipped in is never dealt in, and rule 5 gives it no moves. |
