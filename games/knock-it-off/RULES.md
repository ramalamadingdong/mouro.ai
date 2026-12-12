# `database.rules.json` — what it enforces and why

Evaluated by the mouro.ai realtime server (`../../server`) on every read and
write; it ships with the server. Rules files cannot hold comments, so the
reasoning lives here. `npm test --prefix ../../server` ("knock-it-off rules")
exercises this file against a live server.

The room, seat, meta and presence rules are **Purr Pairs' (Tall Tails', Tabby Eights',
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
    version, phase ('playing'|'roundover'|'gameover'), starter, gameNo
    config/   { laps }                    1 or 2 (rounds = laps × players)
    players/<0..3>/ { uid, name, isHuman, sitOut, score }
    things    string, ten characters per thing, 6–9 things:
              kind a–e, owner ('.', 0–3, or x = fallen), x and y as 4 digits
    before    the same, as the table was before the last paw — '' or ABSENT otherwise
    round     1..8
    toAct     seat on turn — ABSENT between rounds and when the game is over
    turnUid   players[toAct].uid, or '*'
    lastMove/ { by, kind: start|paw|away|next|rematch, seat, thing?, vx, vy, fell }
```

## `state` — who may write

All in the `.write`, so a deep write cannot dodge them:

1. **Shape**: the required children are present; `version` 1..1,000,000.
2. **Turn consistency** in the new state: `turnUid === '*'` with no `toAct`,
   or `toAct` 0..3 and `turnUid === players[toAct].uid`.
3. **The table is fixed**: the players' uids and `config.laps` never change
   once there is a state.
4. **Membership**: the writer is seated or is the host.
5. **Authority**, read from the PRE-write state:
   - no state yet → the **host**, stamping `start`;
   - the writer is on turn (`data.turnUid`) and stamps `paw`;
   - nobody is on turn (`'*'`) and any seated player stamps `next` (phase
     `roundover`) or `rematch` (phase `gameover`);
   - somebody else is on turn, **their presence node is absent**, and a
     seated player stamps `away`.
6. **Rounds only move forward**: `gameNo` stays the same except in a
   `rematch`; `round` stays the same except that `next` adds exactly one.
7. **`lastMove.by === auth.uid`**.
8. **`version` strictly increases** — no replay, and a partial deep write
   always fails.

Every child is typed and bounded (`things` and `before` by one regex, the
paw's velocity to ±1700), and unknown keys are refused, so nothing in `state`
can grow without bound.

## What these rules do NOT enforce

| Not enforced | What it means |
|---|---|
| **Where things land, and the points.** | The player on turn writes `things` and every `score`. The rules do not run the physics. `normalize()` on the other clients checks shape and consistency only (see AGENTS.md on the trust model for why it does not replay the paw). A modified client could land a thing where its paw would not have put it, skip the wobble, or pad a score. Casual play between friends. |
| **What an `away`, `next` or `rematch` write changes.** | Rule 5 checks the label, not the diff. |
| **The 30-second grace before `away`.** | The rules see that presence is absent, not for how long. The grace is the honest client's manners. |
| **The 4-player cap.** | Rules cannot count children; `joinRoom()` checks it and `seatOrder` truncates. |
