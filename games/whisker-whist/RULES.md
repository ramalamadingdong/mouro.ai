# `database.rules.json` — what it enforces and why

Evaluated by the mouro.ai realtime server (`../../server`) on every read and
write; it ships with the server. Rules files cannot hold comments, so the
reasoning lives here. `npm test --prefix ../../server` ("whisker-whist rules")
exercises this file against a live server.

The room, seat, meta and presence rules are **Tabby Eights'** (and Kibble
Bowls'), unchanged, which are Hold'em's and yahtzee's — `../yahtzee/RULES.md`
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
    version, phase ('playing'|'handover'|'gameover'), starter (0|1), round, gameNo
    config/   { target }                  1..50 points
    players/<0|1>/ { uid, name, isHuman, sitOut, hand?, shown?, tricks, score }
                hand, shown: cards run together, ≤ 26 chars; tricks 0..13; score 0..1000
    stock?    cards run together, ≤ 52 chars (the first is face up)
    played?   cards of finished tricks, ≤ 104 chars
    trick?    the card led, ≤ 2 chars
    trump     ^[fymb]$
    leader    0|1 — who leads (or led) the trick on the table
    toAct     0|1 — ABSENT between hands and when the game is over
    turnUid   players[toAct].uid, or '*'
    lastMove/ { by, kind: start|play|away|deal|rematch, seat, card?, took? }
```

A card is a suit letter (`f` fish, `y` yarn, `m` mice, `b` bells) and a rank
letter (`2-9 T J Q K A`); every card string matches `^([fymb][2-9TJQKA])*$`.
The card strings are optional because they are often empty, and the realtime
database drops an empty string.

## `state` — who may write

All in the `.write`, so a deep write cannot dodge them:

1. **Shape**: the required children are present; exactly players `0` and `1`
   (a `2` is refused by the `$seat` pattern); `version` 1..1,000,000.
2. **Turn consistency** in the new state: `turnUid === '*'` with no `toAct`,
   or `toAct` 0|1 and `turnUid === players[toAct].uid`.
3. **Fixed for the room**: the two player uids and `config/target` never
   change once there is a state.
4. **Membership**: the writer is seated or is the host.
5. **Authority**, read from the PRE-write state:
   - no state yet → the **host**, stamping `start`;
   - otherwise the writer must be one of the two players, and either
     - is on turn (`data.turnUid`) and stamps `play`;
     - nobody is on turn (`'*'`): in `handover` stamps `deal`, in
       `gameover` stamps `rematch`;
     - somebody else is on turn, **their presence node is absent**, and the
       writer stamps `away`.
6. **`gameNo`** changes only with a `rematch`; **`round`** only with a
   `deal` or `rematch`.
7. **`lastMove.by === auth.uid`**.
8. **`version` strictly increases** — no replay, and a partial deep write
   always fails.

Every child is typed and bounded, and unknown keys are refused.

## What these rules do NOT enforce

| Not enforced | What it means |
|---|---|
| **Hidden cards.** | Every seated player can read both hands and the stock. Each client only draws its own hand face up (and the cards the other player took face up, which everyone saw). A modified client could peek. Same trade as Hold'em and Tabby Eights: casual play between friends, no money, and hiding cards properly needs server-side dealing. |
| **Whist.** | The player on turn can write any well-formed state. The defence is `normalize()` on every other client, which refuses a state where any of the 52 cards is missing or doubled, a hand or the stock holds the wrong number of cards for the tricks played, the wrong player is on turn, the counted tricks do not add up, or the scores disagree with the phase. Failing to follow suit is not detected. |
| **What an `away`, `deal` or `rematch` write changes.** | Rule 5 checks the label, not the diff. |
| **The 30-second grace before `away`.** | The rules see that presence is absent, not for how long. The grace is the honest client's manners. |
| **The 2-player cap on seats.** | Rules cannot count children; `joinRoom()` checks it and `seatOrder` truncates. A third seat that slipped in is never dealt in, and rule 5 gives it no moves. |
