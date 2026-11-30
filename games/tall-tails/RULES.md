# `database.rules.json` — what it enforces and why

Evaluated by the mouro.ai realtime server (`../../server`) on every read and
write; it ships with the server. Rules files cannot hold comments, so the
reasoning lives here. `npm test --prefix ../../server` ("tall-tails rules")
exercises this file against a live server.

The room, seat, meta and presence rules are **Tabby Eights' (Pawprints',
Dots', Hold'em's), unchanged**, which are yahtzee's — `../yahtzee/RULES.md`
explains them at length, in particular: **`.write` cascades downward and
`.validate` does not run on ancestors or on deletes**, so every grant restates
its node's complete shape, and every node a non-host can write is a scalar.
Only `state` differs.

## Schema

```
rooms/<CODE>/                 CODE = ^[A-HJKMNP-Z2-9]{5}$
  meta/      { host, status: 'waiting'|'playing', createdAt, updatedAt }
  seats/<uid>     "<joinedAt>|<name>"
  presence/<uid>  <last-seen ms>          exists = connected
  state/
    version, phase ('roll'|'claim'|'respond'|'gameover'), starter, round, gameNo
    config/   { lives }                   1..9
    players/<0..3>/ { uid, name, isHuman, sitOut, lives (0..9) }
    cup?      a roll — the dice under the cup (claim, respond)
    claim?    a roll — the claim to beat / to judge
    claimBy?  seat 0..3 that made `claim`
    said?     this round's claims: (seat digit + roll)*, ≤ 63 chars
    toAct     seat on turn — ABSENT when the game is over
    turnUid   players[toAct].uid, or '*'
    reveal?/  { kind: doubt|yield, cup?, claim, claimer, by, loser, lost (1..2) }
    lastMove/ { by, kind: start|roll|claim|believe|doubt|yield|away|rematch, seat, value? }
```

A roll is two digits, the higher first, and matches
`^(21|11|22|33|44|55|66|3[12]|4[1-3]|5[1-4]|6[1-5])$` — exactly the 21 rolls
of two dice. The optional fields are optional because the database drops
empty strings and nulls.

## `state` — who may write

All in the `.write`, so a deep write cannot dodge them:

1. **Shape**: the required children are present; `version` 1..1,000,000.
2. **Turn consistency** in the new state: `turnUid === '*'` with no `toAct`,
   or `toAct` 0..3 and `turnUid === players[toAct].uid`.
3. **Fixed table**: once the state exists, the four seat uids and the lives
   setting never change.
4. **Membership**: the writer is seated or is the host.
5. **Authority**, read from the PRE-write state:
   - no state yet → the **host**, stamping `start`;
   - the writer is on turn (`data.turnUid`) and stamps `roll`, `claim`,
     `believe`, `doubt` or `yield`;
   - nobody is on turn (`'*'`, the game is over) and any seated player
     stamps `rematch`;
   - somebody else is on turn, **their presence node is absent**, and a
     seated player stamps `away`.
6. **Lives never go up** except in a `rematch`.
7. **A `roll` or `believe` keeps the turn** and moves to `claim`: you shake,
   then you say.
8. **`lastMove.by === auth.uid`**.
9. **`version` strictly increases** — no replay, and a partial deep write
   always fails.

Every child is typed and bounded, and unknown keys are refused.

## What these rules do NOT enforce

| Not enforced | What it means |
|---|---|
| **The hidden cup.** | Every seated player can read `cup`. Each client only shows its own until the cup is lifted. A modified client could peek. Same trade as Hold'em: casual play between friends, no money, and hiding the cup properly needs server-side dice. |
| **Fair dice.** | The seed comes from the player who shakes, so a modified client could pick its dice. Same trade. |
| **The game itself.** | The player on turn can write any well-formed state. The defence is `normalize()` on every other client, which refuses a state whose claims do not climb, whose claim on the table is not the last one said, whose phase does not match the cup and claim, or whose lives are out of range. Taking a life from the wrong cat, or making a claim lower than the last by rewriting `said`, is not detected beyond that. |
| **What an `away` or `rematch` write changes.** | Rules check the label, not the diff (beyond the lives rule above). |
| **The 30-second grace before `away`.** | The rules see that presence is absent, not for how long. The grace is the honest client's manners. |
| **The 4-player cap.** | Rules cannot count children; `joinRoom()` checks it and `seatOrder` truncates. |
