// End-to-end tests: the real server, the real client package, and the games'
// real rules files. Run with `npm test` in server/.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Store } from '../src/db.js';
import { Rules } from '../src/rules.js';
import { createRealtimeServer } from '../src/server.js';
import {
  get,
  initializeRealtime,
  onDisconnect,
  onValue,
  ref,
  remove,
  runTransaction,
  serverTimestamp,
  set,
  signInAnonymously,
  update,
  announceNearbyRoom,
  listNearbyRooms,
} from '../../packages/realtime/src/index.ts';
import { networkKey } from '../src/server.js';
import { linkId } from '../src/kickoff.js';

const repo = resolve(import.meta.dirname, '../..');
const rules = (p) => new Rules(JSON.parse(readFileSync(join(repo, p), 'utf8')));

let server;
const clients = [];
let url;
let dir;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'rt-'));
  server = createRealtimeServer({
    store: new Store(join(dir, 'db.sqlite')),
    secret: 'test-secret',
    games: [
      { name: 'gin-rummy', rules: rules('games/gin-rummy/database.rules.json'), reap: ['rooms'] },
      { name: 'backgammon', rules: rules('games/backgammon/database.rules.json'), reap: ['bgRooms'] },
      { name: 'yahtzee', rules: rules('games/yahtzee/database.rules.json'), reap: ['rooms'] },
      { name: 'holdem', rules: rules('games/holdem/database.rules.json'), reap: ['rooms'] },
      { name: 'blackjack', rules: rules('games/blackjack/database.rules.json'), reap: ['rooms'] },
      { name: 'dots', rules: rules('games/dots/database.rules.json'), reap: ['rooms'] },
      { name: 'pawprints', rules: rules('games/pawprints/database.rules.json'), reap: ['rooms'] },
      { name: 'tabby-eights', rules: rules('games/tabby-eights/database.rules.json'), reap: ['rooms'] },
      { name: 'tall-tails', rules: rules('games/tall-tails/database.rules.json'), reap: ['rooms'] },
      { name: 'purr-pairs', rules: rules('games/purr-pairs/database.rules.json'), reap: ['rooms'] },
      { name: 'kibble-bowls', rules: rules('games/kibble-bowls/database.rules.json'), reap: ['rooms'] },
      { name: 'whisker-whist', rules: rules('games/whisker-whist/database.rules.json'), reap: ['rooms'] },
      { name: 'kitten-hop', rules: rules('games/kitten-hop/database.rules.json'), reap: ['rooms'] },
      { name: 'knock-it-off', rules: rules('games/knock-it-off/database.rules.json'), reap: ['rooms'] },
      { name: 'mahjong', rules: rules('games/mahjong/database.rules.json'), reap: ['rooms'] },
      { name: 'road-trip', rules: rules('games/road-trip/database.rules.json'), reap: ['rooms'] },
      { name: 'kickoff', rules: rules('games/kickoff/database.rules.json'), reap: ['rooms', 'links'] },
    ],
  });
  await new Promise((r) => server.http.listen(0, '127.0.0.1', r));
  url = `ws://127.0.0.1:${server.http.address().port}/rt`;
});

after(() => {
  for (const c of clients) c.close();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};

async function player(database, storage = memStorage()) {
  const rt = initializeRealtime({ database, url, storage });
  clients.push(rt.client);
  const { user } = await signInAnonymously(rt.auth);
  return { ...rt, uid: user.uid, storage };
}

const waitFor = async (fn, ms = 2000) => {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};

const denied = (p) => assert.rejects(p, (e) => e.code === 'PERMISSION_DENIED');

describe('auth', () => {
  test('a stored token restores the same uid', async () => {
    const storage = memStorage();
    const a = await player('gin-rummy', storage);
    const b = await player('gin-rummy', storage);
    assert.equal(a.uid, b.uid);
    const c = await player('gin-rummy');
    assert.notEqual(a.uid, c.uid);
  });
});

describe('gin rummy rules', () => {
  test('create, join, play, and the rules hold', async () => {
    const host = await player('gin-rummy');
    const guest = await player('gin-rummy');
    const stranger = await player('gin-rummy');
    const code = 'ABCDE';
    const now = Date.now();

    // create-if-null transaction, as rooms.ts does
    const created = await runTransaction(ref(host.db, `rooms/${code}`), (cur) =>
      cur !== null ? undefined : { meta: { host: host.uid, hostName: 'H', status: 'waiting', createdAt: now, updatedAt: now } },
    );
    assert.equal(created.committed, true);
    const again = await runTransaction(ref(stranger.db, `rooms/${code}`), (cur) => (cur !== null ? undefined : { meta: {} }));
    assert.equal(again.committed, false);

    // guest claims the seat
    await update(ref(guest.db, `rooms/${code}/meta`), { guest: guest.uid, guestName: 'G', updatedAt: Date.now() });
    // a third player cannot steal it
    await denied(update(ref(stranger.db, `rooms/${code}/meta`), { guest: stranger.uid }));

    // live subscription sees the guest
    const seen = [];
    const unsub = onValue(ref(host.db, `rooms/${code}`), (s) => seen.push(s.val()));
    await waitFor(() => seen.length && seen.at(-1)?.meta?.guest === guest.uid);

    // host writes the opening state; guest may not (turn rules)
    const state = { version: 0, turnUid: host.uid, phase: 'draw', lastMove: { by: host.uid } };
    assert.equal((await runTransaction(ref(host.db, `rooms/${code}/state`), (c) => (c === null ? state : undefined))).committed, true);
    await denied(set(ref(guest.db, `rooms/${code}/state`), { ...state, version: 1, lastMove: { by: guest.uid } }));
    // version must increase
    await denied(set(ref(host.db, `rooms/${code}/state`), { ...state, version: 0 }));
    const moved = await runTransaction(ref(host.db, `rooms/${code}/state`), (c) => ({ ...c, version: c.version + 1, turnUid: guest.uid }));
    assert.equal(moved.committed, true);
    assert.equal(moved.snapshot.val().turnUid, guest.uid);

    // presence: only for yourself
    await set(ref(guest.db, `rooms/${code}/presence/${guest.uid}`), { online: true, lastSeen: serverTimestamp() });
    await denied(set(ref(guest.db, `rooms/${code}/presence/${host.uid}`), { online: true, lastSeen: 1 }));
    const pres = (await get(ref(host.db, `rooms/${code}/presence/${guest.uid}`))).val();
    assert.equal(typeof pres.lastSeen, 'number');

    // emotes reject unknown fields
    await set(ref(host.db, `rooms/${code}/emotes/${host.uid}`), { emoji: '🎉', n: 1 });
    await denied(set(ref(host.db, `rooms/${code}/emotes/${host.uid}`), { emoji: '🎉', n: 1, x: 1 }));

    // once playing, a stranger's read is cancelled / denied
    await update(ref(host.db, `rooms/${code}/meta`), { status: 'playing' });
    await denied(get(ref(stranger.db, `rooms/${code}`)));
    let cancelled = false;
    onValue(ref(stranger.db, `rooms/${code}`), () => {}, () => (cancelled = true));
    await waitFor(() => cancelled);

    unsub();
    await remove(ref(host.db, `rooms/${code}`));
    assert.equal((await get(ref(host.db, `rooms/${code}`))).exists(), false);
  });

  test('concurrent transactions both land (compare-and-set retries)', async () => {
    const host = await player('gin-rummy');
    const guest = await player('gin-rummy');
    const code = 'FGHJK';
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), { meta: { host: host.uid, hostName: 'H', status: 'waiting', createdAt: now, updatedAt: now } });
    await update(ref(guest.db, `rooms/${code}/meta`), { guest: guest.uid, guestName: 'G' });
    await set(ref(host.db, `rooms/${code}/state`), { version: 0, turnUid: host.uid, phase: 'roundOver', lastMove: { by: host.uid } });
    const bump = (p) => runTransaction(ref(p.db, `rooms/${code}/state`), (c) => ({ ...c, version: c.version + 1, lastMove: { by: p.uid } }));
    const [a, b] = await Promise.all([bump(host), bump(guest)]);
    assert.ok(a.committed && b.committed);
    assert.equal((await get(ref(host.db, `rooms/${code}/state/version`))).val(), 2);
  });
});

describe('backgammon rules', () => {
  test('match target bounds and archive are enforced', async () => {
    const host = await player('backgammon');
    const code = 'MNPQR';
    const now = Date.now();
    await set(ref(host.db, `bgRooms/${code}`), { meta: { host: host.uid, hostName: 'H', status: 'waiting', createdAt: now, updatedAt: now } });
    await update(ref(host.db, `bgRooms/${code}/meta`), { target: 7 });
    await denied(update(ref(host.db, `bgRooms/${code}/meta`), { target: 99 }));
    // gin's namespace does not exist in backgammon's database
    await denied(get(ref(host.db, `rooms/${code}`)));
  });

  test('a live draft is writable only by its own player, and only in shape', async () => {
    const host = await player('backgammon');
    const guest = await player('backgammon');
    const stranger = await player('backgammon');
    const code = 'DRAF7';
    const now = Date.now();
    await set(ref(host.db, `bgRooms/${code}`), { meta: { host: host.uid, hostName: 'H', status: 'waiting', createdAt: now, updatedAt: now } });
    await update(ref(guest.db, `bgRooms/${code}/meta`), { guest: guest.uid, guestName: 'G' });

    await set(ref(host.db, `bgRooms/${code}/draft/${host.uid}`), { v: 3, s: '23:20,12:9' });
    await set(ref(guest.db, `bgRooms/${code}/draft/${guest.uid}`), { v: 4, s: '' });
    // not someone else's, not a non-member's, not oversized, not extra fields
    await denied(set(ref(guest.db, `bgRooms/${code}/draft/${host.uid}`), { v: 3, s: '' }));
    await denied(set(ref(stranger.db, `bgRooms/${code}/draft/${stranger.uid}`), { v: 3, s: '' }));
    await denied(set(ref(host.db, `bgRooms/${code}/draft/${host.uid}`), { v: 3, s: 'x'.repeat(41) }));
    await denied(set(ref(host.db, `bgRooms/${code}/draft/${host.uid}`), { v: 3, s: '', extra: 1 }));
    // the picked-up point rides along: -1 (nothing), a point, or the bar
    await set(ref(host.db, `bgRooms/${code}/draft/${host.uid}`), { v: 3, s: '', p: 24 });
    await set(ref(host.db, `bgRooms/${code}/draft/${host.uid}`), { v: 3, s: '23:20', p: -1 });
    await denied(set(ref(host.db, `bgRooms/${code}/draft/${host.uid}`), { v: 3, s: '', p: 25 }));
    await denied(set(ref(host.db, `bgRooms/${code}/draft/${host.uid}`), { v: 3, s: '', p: 'x' }));
  });
});

describe('yahtzee rules', () => {
  test('multi-path seat claim', async () => {
    const host = await player('yahtzee');
    const guest = await player('yahtzee');
    const code = 'STUVW';
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    await update(ref(guest.db, `rooms/${code}`), { [`seats/${guest.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    const seats = (await get(ref(host.db, `rooms/${code}/seats`))).val();
    assert.deepEqual(Object.keys(seats).sort(), [host.uid, guest.uid].sort());
    // you cannot seat someone else
    const other = await player('yahtzee');
    await denied(update(ref(other.db, `rooms/${code}`), { [`seats/${guest.uid}`]: `${now}|Imposter` }));
  });
});

describe('holdem rules', () => {
  // A structurally valid GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not poker, so the cards are arbitrary.
  const holdemState = (uids, { version, toAct = null, by, kind }) => ({
    version,
    config: { startingStack: 2000, baseBigBlind: 20, blindUpEvery: 6 },
    players: uids.map((uid, i) => ({
      uid, name: `P${i}`, isHuman: true, stack: 1980, bet: 20, committed: 20, hole: [i * 2, i * 2 + 1],
      inHand: true, folded: false, allIn: false, acted: false, sitOut: false,
    })),
    phase: 'preflop',
    handNo: 1,
    button: 0,
    smallBlind: 10,
    bigBlind: 20,
    deck: [40, 41, 42, 43, 44],
    currentBet: 20,
    minRaise: 20,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0 },
  });

  async function table(code, seats = 3) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('holdem'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('only the host deals the first hand; a room cannot be created with a state in it', async () => {
    const { players: [host, guest], uids, state } = await table('HMD22');
    await denied(set(state(guest), holdemState(uids, { version: 1, toAct: 1, by: guest.uid, kind: 'deal' })));
    // the first write must be a deal stamped by the host
    await denied(set(state(host), holdemState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'fold' })));
    await denied(set(state(host), holdemState(uids, { version: 1, toAct: 1, by: guest.uid, kind: 'deal' })));
    await set(state(host), holdemState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'deal' }));

    const now = Date.now();
    await denied(set(ref(host.db, 'rooms/HMD33'), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      state: holdemState([host.uid, guest.uid], { version: 1, toAct: 0, by: host.uid, kind: 'deal' }),
    }));
  });

  test('only the player on turn may move; version must rise; lastMove.by must be the writer', async () => {
    const { players: [host, a, b], uids, state } = await table('HMD44');
    await set(state(host), holdemState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'deal' }));
    // seat 2 and the host are seated but it is seat 1's turn
    await denied(set(state(b), holdemState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'call' })));
    await denied(set(state(host), holdemState(uids, { version: 2, toAct: 2, by: host.uid, kind: 'call' })));
    // seat 1: no replaying a version, no claiming someone else moved,
    // no turnUid that disagrees with players[toAct]
    await denied(set(state(a), holdemState(uids, { version: 1, toAct: 2, by: a.uid, kind: 'call' })));
    await denied(set(state(a), holdemState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'call' })));
    await denied(set(state(a), { ...holdemState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'call' }), turnUid: a.uid }));
    await denied(set(state(a), { ...holdemState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'call' }), junk: 1 }));
    await set(state(a), holdemState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'call' }));
    // a deep write cannot slip past: version does not move
    await denied(set(ref(b.db, 'rooms/HMD44/state/players/2/stack'), 999999));
    // an outsider cannot read the hole cards of a game in progress, or write
    const outsider = await player('holdem');
    await denied(set(state(outsider), holdemState(uids, { version: 3, toAct: 0, by: outsider.uid, kind: 'call' })));
    await update(ref(host.db, 'rooms/HMD44/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(state(outsider)));
  });

  test('between rounds (turnUid "*") any seated player may deal, but only deal', async () => {
    const { players: [host, a, b], uids, state } = await table('HMD55');
    await set(state(host), holdemState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'deal' }));
    await set(state(host), holdemState(uids, { version: 2, by: host.uid, kind: 'check' })); // round closed
    // the open window is for dealer moves, not for betting on someone's behalf
    await denied(set(state(b), holdemState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'raise' })));
    await set(state(b), holdemState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'next' }));
    // someone who gave up their seat has no say
    await set(state(a), holdemState(uids, { version: 4, by: a.uid, kind: 'check' }));
    await remove(ref(b.db, `rooms/HMD55/seats/${b.uid}`));
    await denied(set(state(b), holdemState(uids, { version: 5, toAct: 0, by: b.uid, kind: 'next' })));
    await set(state(a), holdemState(uids, { version: 5, toAct: 0, by: a.uid, kind: 'next' }));
  });

  test('away: another player may act for the one on turn only while their presence is gone', async () => {
    const { players: [host, a, b], uids, state } = await table('HMD66');
    await set(state(host), holdemState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'deal' }));
    const presence = ref(a.db, `rooms/HMD66/presence/${a.uid}`);
    await set(presence, serverTimestamp());
    // seat 1 is connected: nobody may act for them
    await denied(set(state(b), holdemState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away' })));
    await remove(presence);
    // gone: allowed, but only as an `away` move, and only by a player at the table
    await denied(set(state(b), holdemState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'fold' })));
    const outsider = await player('holdem');
    await denied(set(state(outsider), holdemState(uids, { version: 2, toAct: 2, by: outsider.uid, kind: 'away' })));
    await set(state(b), holdemState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away' }));
  });
});

describe('blackjack rules', () => {
  // A structurally valid GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not blackjack, so the cards are arbitrary.
  const bjState = (uids, { version, toAct = null, by, kind, house = -150 }) => ({
    version,
    config: { startingStack: 1000, minBet: 10, maxBet: 500, rounds: 20 },
    players: uids.map((uid, i) => ({
      uid, name: `P${i}`, isHuman: true, stack: 950, active: 0, sitOut: false,
      hands: [{ cards: [i * 2, i * 2 + 1], bet: 50, done: false, doubled: false, split: false, paid: 0 }],
      lastAction: { kind: 'bet', amount: 50 },
    })),
    phase: 'playing',
    handNo: 1,
    house,
    shoe: [300, 301, 302, 311],
    dealer: [40, 41],
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0 },
  });

  async function table(code, seats = 3) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('blackjack'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('only the host deals the first round', async () => {
    const { players: [host, guest], uids, state } = await table('BJA22');
    await denied(set(state(guest), bjState(uids, { version: 1, toAct: 1, by: guest.uid, kind: 'deal' })));
    await denied(set(state(host), bjState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'bet' })));
    await set(state(host), bjState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'deal' }));
  });

  test('only the player on turn may move, and the shape is closed', async () => {
    const { players: [host, a, b], uids, state } = await table('BJB33');
    await set(state(host), bjState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'deal' }));
    await denied(set(state(b), bjState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'hit' })));
    await denied(set(state(a), bjState(uids, { version: 1, toAct: 2, by: a.uid, kind: 'hit' })));
    await denied(set(state(a), bjState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'hit' })));
    await denied(set(state(a), { ...bjState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hit' }), junk: 1 }));
    await denied(set(state(a), { ...bjState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hit' }), dealer: [312] }));
    await denied(set(state(a), bjState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'fold' })));
    // the house's bank may be negative (the table is ahead)
    await set(state(a), bjState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hit', house: -500 }));
    await denied(set(ref(b.db, 'rooms/BJB33/state/players/2/stack'), 999999));
    const outsider = await player('blackjack');
    await update(ref(host.db, 'rooms/BJB33/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(state(outsider)));
  });

  test('eight seats: the eighth player can take their turn', async () => {
    const { players, uids, state } = await table('BJC44', 8);
    await set(state(players[0]), bjState(uids, { version: 1, toAct: 7, by: players[0].uid, kind: 'deal' }));
    await denied(set(state(players[6]), bjState(uids, { version: 2, by: players[6].uid, kind: 'stand' })));
    await set(state(players[7]), bjState(uids, { version: 2, by: players[7].uid, kind: 'stand' }));
    // nobody on turn: any seated player may be the dealer, but only as a dealer move
    await denied(set(state(players[5]), bjState(uids, { version: 3, toAct: 0, by: players[5].uid, kind: 'bet' })));
    await set(state(players[5]), bjState(uids, { version: 3, by: players[5].uid, kind: 'next' }));
  });

  test('Vegas rules: surrender is accepted, insurance is not part of this table', async () => {
    const { players: [host, a], uids, state } = await table('BJE66', 2);
    await set(state(host), bjState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'deal' }));
    await denied(set(state(host), { ...bjState(uids, { version: 2, toAct: 1, by: host.uid, kind: 'stand' }), phase: 'insurance' }));
    const surrendered = bjState(uids, { version: 2, toAct: 1, by: host.uid, kind: 'surrender' });
    surrendered.players[0].hands[0] = { ...surrendered.players[0].hands[0], done: true, outcome: 'surrender' };
    surrendered.players[0].lastAction = { kind: 'surrender', amount: 25 };
    await set(state(host), surrendered);
    await denied(set(state(a), { ...bjState(uids, { version: 3, by: a.uid, kind: 'stand' }), players: surrendered.players.map((p) => ({ ...p, insurance: 25 })) }));
  });

  test('tipping: the player on turn may tip (tipped total, tip action); others may not', async () => {
    const { players: [host, a], uids, state } = await table('BJF77', 2);
    await set(state(host), { ...bjState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'deal' }), phase: 'betting' });
    const tipped = { ...bjState(uids, { version: 2, toAct: 0, by: host.uid, kind: 'tip' }), phase: 'betting' };
    tipped.players[0] = { ...tipped.players[0], tipped: 25, lastAction: { kind: 'tip', amount: 25 } };
    await denied(set(state(a), { ...tipped, lastMove: { by: a.uid, kind: 'tip', seat: 0 } }));
    await set(state(host), tipped);
  });

  test('loans: any seated player may lend or repay at any time, as themselves', async () => {
    const { players: [host, a, b], uids, state } = await table('BJH99');
    await set(state(host), bjState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'deal' }));
    // Seat 2 is not on turn, but may lend — stamped as themselves.
    const lent = { ...bjState(uids, { version: 2, toAct: 0, by: b.uid, kind: 'loan' }), debts: [{ lender: 2, borrower: 1, amount: 100 }] };
    await denied(set(state(b), { ...lent, lastMove: { by: a.uid, kind: 'loan', seat: 2 } }));
    await denied(set(state(b), { ...lent, debts: [{ lender: 2, borrower: 1, amount: 0 }] }));
    await denied(set(state(b), { ...lent, debts: [{ lender: 2, borrower: 1, amount: 100, junk: 1 }] }));
    await set(state(b), lent);
    await set(state(a), { ...bjState(uids, { version: 3, toAct: 0, by: a.uid, kind: 'repay' }), debts: [] });
    // ...but not a game move out of turn.
    await denied(set(state(b), bjState(uids, { version: 4, toAct: 1, by: b.uid, kind: 'hit' })));
    const outsider = await player('blackjack');
    await denied(set(state(outsider), { ...bjState(uids, { version: 4, toAct: 0, by: outsider.uid, kind: 'loan' }) }));
  });

  test('dealer votes: each seated player writes only their own vote, a dealer id, while waiting', async () => {
    const { players: [host, a], uids, state } = await table('BJG88', 2);
    const vote = (p, uid = p.uid) => ref(p.db, `rooms/BJG88/votes/${uid}`);
    await set(vote(a), 'nana');
    await set(vote(host), 'lou');
    await set(vote(a), 'unit9'); // change of mind
    await denied(set(vote(a, host.uid), 'nana')); // not someone else's vote
    await denied(set(vote(a), 'Not A Dealer!'));
    await denied(set(vote(a), { junk: 1 }));
    const outsider = await player('blackjack');
    await denied(set(vote(outsider), 'nana'));
    // The chosen dealer rides in the game's config.
    const s = bjState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'deal' });
    await denied(set(state(host), { ...s, config: { ...s.config, dealer: 'NOPE NOPE' } }));
    await set(state(host), { ...s, config: { ...s.config, dealer: 'unit9' } });
    await update(ref(host.db, 'rooms/BJG88/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(set(vote(a), 'nana')); // voting closes when the game starts
  });

  test('away: another player may act for the one on turn only while their presence is gone', async () => {
    const { players: [host, a, b], uids, state } = await table('BJD55');
    await set(state(host), bjState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'deal' }));
    const presence = ref(a.db, `rooms/BJD55/presence/${a.uid}`);
    await set(presence, serverTimestamp());
    await denied(set(state(b), bjState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away' })));
    await remove(presence);
    await denied(set(state(b), bjState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'stand' })));
    await set(state(b), bjState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away' }));
  });
});

describe('dots rules', () => {
  // A structurally valid 2x2 GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the lines are arbitrary.
  const dotsState = (uids, { version, toAct = null, by, kind, edges = '............', boxes = '....' }) => ({
    version,
    config: { cols: 2, rows: 2 },
    players: uids.map((uid, i) => ({ uid, name: `P${i}`, isHuman: true, sitOut: false })),
    edges,
    boxes,
    phase: toAct === null ? 'gameover' : 'playing',
    starter: 0,
    gameNo: 1,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0, edge: 3, closed: 0 },
  });

  async function room(code, seats = 3) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('dots'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('only the host writes the first state, and it must be a start', async () => {
    const { players: [host, guest], uids, state } = await room('DTS22', 2);
    await denied(set(state(guest), dotsState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), dotsState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'line' })));
    await denied(set(state(host), dotsState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await set(state(host), dotsState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
  });

  test('only the player on turn draws; version rises; the shape is closed', async () => {
    const { players: [host, a, b], uids, state } = await room('DTS44');
    await set(state(host), dotsState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    await denied(set(state(b), dotsState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'line' })));
    await denied(set(state(host), dotsState(uids, { version: 2, toAct: 2, by: host.uid, kind: 'line' })));
    await denied(set(state(a), dotsState(uids, { version: 1, toAct: 2, by: a.uid, kind: 'line' })));
    await denied(set(state(a), dotsState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'line' })));
    await denied(set(state(a), { ...dotsState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'line' }), turnUid: a.uid }));
    await denied(set(state(a), { ...dotsState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'line' }), junk: 1 }));
    await denied(set(state(a), dotsState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'line', edges: '...x........' })));
    await denied(set(state(a), dotsState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'rematch' })));
    await set(state(a), dotsState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'line', edges: '...1........' }));
    await denied(set(ref(b.db, 'rooms/DTS44/state/edges'), '222222222222'));
    const outsider = await player('dots');
    await denied(set(state(outsider), dotsState(uids, { version: 3, toAct: 0, by: outsider.uid, kind: 'line' })));
  });

  test('after the game any seated player may start a rematch, and only a rematch', async () => {
    const { players: [host, a, b], uids, state } = await room('DTS55');
    await set(state(host), dotsState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await set(state(host), dotsState(uids, { version: 2, by: host.uid, kind: 'line' })); // game over
    await denied(set(state(b), dotsState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'line' })));
    await remove(ref(a.db, `rooms/DTS55/seats/${a.uid}`));
    await denied(set(state(a), dotsState(uids, { version: 3, toAct: 1, by: a.uid, kind: 'rematch' })));
    await set(state(b), dotsState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'rematch' }));
  });

  test('away: another player may draw for the one on turn only while their presence is gone', async () => {
    const { players: [host, a, b], uids, state } = await room('DTS66');
    await set(state(host), dotsState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const presence = ref(a.db, `rooms/DTS66/presence/${a.uid}`);
    await set(presence, serverTimestamp());
    await denied(set(state(b), dotsState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away' })));
    await remove(presence);
    await denied(set(state(b), dotsState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'line' })));
    const outsider = await player('dots');
    await denied(set(state(outsider), dotsState(uids, { version: 2, toAct: 2, by: outsider.uid, kind: 'away' })));
    await set(state(b), dotsState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away' }));
  });
});

describe('mahjong rules', () => {
  // A structurally valid GameState for four seats, as the engine would write
  // it. The rules bound shape and authority, not mahjong, so the tiles are
  // arbitrary. `seatUids` has four entries: cats carry the host's uid.
  const mjState = (seatUids, { version, toAct = null, by, kind, phase, hand = 'abcdefghijklm' }) => ({
    version,
    config: { ruleset: 'riichi', minFaan: 0, rounds: 1 },
    players: seatUids.map((uid, i) => ({
      uid,
      name: `P${i}`,
      isHuman: i < 2,
      sitOut: false,
      score: 25000,
      hand,
      melds: i === 1 ? 'pFFF,cjkl' : '',
      flowers: '',
      discards: 'BC',
      riichi: false,
      riichiAt: -1,
      ippatsu: false,
      furiten: false,
    })),
    wall: 'nopqrs',
    rinshan: 'abcd',
    dora: 'efghi',
    ura: 'jklmn',
    doraShown: 1,
    honba: 0,
    sticks: 0,
    phase: phase ?? (toAct === null ? 'claim' : 'turn'),
    drawn: '',
    via: 'draw',
    dealer: 0,
    wind: 0,
    handNo: 1,
    gameNo: 1,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: seatUids[toAct] }),
    ...((phase ?? (toAct === null ? 'claim' : 'turn')) === 'claim'
      ? { claim: { tile: 'C', from: 0, rob: false, asks: seatUids.length === 2 ? '.?' : '.??.' } }
      : {}),
    lastMove: { by, kind, seat: 0, event: '', eventSeat: 0, tile: '' },
  });

  async function room(code) {
    const host = await player('mahjong');
    const guest = await player('mahjong');
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    await update(ref(guest.db, `rooms/${code}`), { [`seats/${guest.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    // Two humans, two cats played by the host.
    const seatUids = [host.uid, guest.uid, host.uid, host.uid];
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { host, guest, seatUids, state };
  }

  test('only the host deals the first hand', async () => {
    const { host, guest, seatUids, state } = await room('MJA22');
    await denied(set(state(guest), mjState(seatUids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), mjState(seatUids, { version: 1, toAct: 0, by: host.uid, kind: 'discard' })));
    await set(state(host), mjState(seatUids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
  });

  test('turn moves come from the seat on turn — the host for a cat — and the shape is closed', async () => {
    const { host, guest, seatUids, state } = await room('MJB33');
    await set(state(host), mjState(seatUids, { version: 1, toAct: 2, by: host.uid, kind: 'start' }));
    // Seat 2 is a cat: its uid is the host's, so only the host may move.
    await denied(set(state(guest), mjState(seatUids, { version: 2, toAct: 1, by: guest.uid, kind: 'discard' })));
    await denied(set(state(host), mjState(seatUids, { version: 2, toAct: 1, by: host.uid, kind: 'claim' })));
    await denied(set(state(host), { ...mjState(seatUids, { version: 2, toAct: 1, by: host.uid, kind: 'discard' }), junk: 1 }));
    await denied(set(state(host), mjState(seatUids, { version: 2, toAct: 1, by: host.uid, kind: 'discard', hand: 'abc!' })));
    await denied(set(state(host), mjState(seatUids, { version: 1, toAct: 1, by: host.uid, kind: 'discard' })));
    await set(state(host), mjState(seatUids, { version: 2, toAct: 1, by: host.uid, kind: 'discard' }));
    await denied(set(state(host), mjState(seatUids, { version: 3, toAct: 2, by: host.uid, kind: 'discard' })));
    await set(state(guest), mjState(seatUids, { version: 3, by: guest.uid, kind: 'discard' }));
    const outsider = await player('mahjong');
    await denied(set(state(outsider), mjState(seatUids, { version: 4, by: outsider.uid, kind: 'claim' })));
  });

  test('while a tile is on offer any seated player answers, but nobody takes a turn move', async () => {
    const { host, guest, seatUids, state } = await room('MJC44');
    await set(state(host), mjState(seatUids, { version: 1, by: host.uid, kind: 'start' }));
    await denied(set(state(guest), mjState(seatUids, { version: 2, toAct: 1, by: guest.uid, kind: 'discard' })));
    await denied(set(state(guest), { ...mjState(seatUids, { version: 2, by: guest.uid, kind: 'claim' }), claim: { tile: 'C', from: 0, rob: false, asks: 'bad!' } }));
    await set(state(guest), mjState(seatUids, { version: 2, by: guest.uid, kind: 'claim' }));
    await set(state(host), mjState(seatUids, { version: 3, toAct: 1, by: host.uid, kind: 'claim' }));
  });

  test('a heads-up table has exactly two seats', async () => {
    const { host, guest, seatUids, state } = await room('MJE66');
    const two = seatUids.slice(0, 2);
    await denied(set(state(host), mjState(seatUids.slice(0, 3), { version: 1, toAct: 0, by: host.uid, kind: 'start' })));
    await set(state(host), mjState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await set(state(host), mjState(two, { version: 2, by: host.uid, kind: 'discard' }));
    await set(state(guest), mjState(two, { version: 3, toAct: 1, by: guest.uid, kind: 'claim' }));
    // Heads-up, one player can throw 50–60 tiles in a hand.
    const long = mjState(two, { version: 4, toAct: 0, by: guest.uid, kind: 'discard' });
    long.players[1].discards = 'a'.repeat(60);
    await set(state(guest), long);
    await denied(set(state(host), { ...mjState(two, { version: 5, by: host.uid, kind: 'discard' }), claim: { tile: 'C', from: 0, rob: false, asks: '.??' } }));
  });

  test('away: another player moves for the one on turn only while their presence is gone', async () => {
    const { host, guest, seatUids, state } = await room('MJD55');
    await set(state(host), mjState(seatUids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const presence = ref(guest.db, `rooms/MJD55/presence/${guest.uid}`);
    await set(presence, serverTimestamp());
    await denied(set(state(host), mjState(seatUids, { version: 2, toAct: 2, by: host.uid, kind: 'away' })));
    await remove(presence);
    await set(state(host), mjState(seatUids, { version: 2, toAct: 2, by: host.uid, kind: 'away' }));
  });
});

describe('pawprints rules', () => {
  // A structurally valid 7x7 GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the paws are arbitrary.
  const empty = '.'.repeat(49);
  const pawState = (uids, { version, toAct = null, by, kind, cells = empty, size = 7 }) => ({
    version,
    config: { size },
    players: uids.map((uid, i) => ({ uid, name: `P${i}`, isHuman: true, sitOut: false })),
    cells,
    phase: toAct === null ? 'gameover' : 'playing',
    starter: 0,
    gameNo: 1,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0, ...(kind === 'paw' || kind === 'away' ? { cell: 24 } : {}) },
  });

  async function room(code, seats = 3) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('pawprints'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('create and join: a waiting room is readable, a playing one only by its members', async () => {
    const { players: [host, guest], uids, state } = await room('PAW22', 2);
    const stranger = await player('pawprints');
    assert.equal((await get(ref(stranger.db, 'rooms/PAW22/meta/status'))).val(), 'waiting');
    await set(state(host), pawState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await update(ref(host.db, 'rooms/PAW22/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(ref(stranger.db, 'rooms/PAW22')));
    await denied(set(ref(stranger.db, `rooms/PAW22/seats/${stranger.uid}`), `${Date.now()}|Late`));
    assert.equal((await get(ref(guest.db, 'rooms/PAW22/state/turnUid'))).val(), host.uid);
  });

  test('only the host writes the first state, and it must be a start', async () => {
    const { players: [host, guest], uids, state } = await room('PAW33', 2);
    await denied(set(state(guest), pawState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), pawState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'paw' })));
    await denied(set(state(host), pawState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    // The board must be size x size.
    await denied(set(state(host), pawState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', cells: '.'.repeat(48) })));
    await denied(set(state(host), pawState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', size: 16, cells: '.'.repeat(256) })));
    await set(state(host), pawState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
  });

  test('only the player on turn plays; version rises; the shape is closed', async () => {
    const { players: [host, a, b], uids, state } = await room('PAW44');
    await set(state(host), pawState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const played = '.'.repeat(24) + '1' + '.'.repeat(24);
    await denied(set(state(b), pawState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'paw', cells: played })));
    await denied(set(state(host), pawState(uids, { version: 2, toAct: 2, by: host.uid, kind: 'paw', cells: played })));
    await denied(set(state(a), pawState(uids, { version: 1, toAct: 2, by: a.uid, kind: 'paw', cells: played })));
    await denied(set(state(a), pawState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'paw', cells: played })));
    await denied(set(state(a), { ...pawState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'paw', cells: played }), turnUid: a.uid }));
    await denied(set(state(a), { ...pawState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'paw', cells: played }), junk: 1 }));
    await denied(set(state(a), pawState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'paw', cells: played.replace('1', 'x') })));
    await denied(set(state(a), pawState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'paw', cells: played.replace('1', '4') })));
    await denied(set(state(a), pawState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'rematch', cells: played })));
    // The quilt cannot change size mid-game.
    await denied(set(state(a), pawState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'paw', size: 9, cells: '1' + '.'.repeat(80) })));
    await set(state(a), pawState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'paw', cells: played }));
    await denied(set(ref(b.db, 'rooms/PAW44/state/cells'), '2'.repeat(49)));
    await denied(set(ref(b.db, 'rooms/PAW44/state/version'), 99));
    const outsider = await player('pawprints');
    await denied(set(state(outsider), pawState(uids, { version: 3, toAct: 0, by: outsider.uid, kind: 'paw', cells: played })));
  });

  test('after the game any seated player may start a rematch, and only a rematch', async () => {
    const { players: [host, a, b], uids, state } = await room('PAW55');
    await set(state(host), pawState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await set(state(host), pawState(uids, { version: 2, by: host.uid, kind: 'paw', cells: '0' + '.'.repeat(48) })); // game over
    await denied(set(state(b), pawState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'paw' })));
    await remove(ref(a.db, `rooms/PAW55/seats/${a.uid}`));
    await denied(set(state(a), pawState(uids, { version: 3, toAct: 1, by: a.uid, kind: 'rematch' })));
    await denied(set(state(b), pawState(uids, { version: 2, toAct: 1, by: b.uid, kind: 'rematch' })));
    await set(state(b), pawState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'rematch' }));
  });

  test('away: another player may play for the one on turn only while their presence is gone', async () => {
    const { players: [host, a, b], uids, state } = await room('PAW66');
    await set(state(host), pawState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const presence = ref(a.db, `rooms/PAW66/presence/${a.uid}`);
    await set(presence, serverTimestamp());
    const cells = '.'.repeat(24) + '1' + '.'.repeat(24);
    await denied(set(state(b), pawState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away', cells })));
    await remove(presence);
    await denied(set(state(b), pawState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'paw', cells })));
    await denied(set(state(a), pawState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'away', cells })));
    const outsider = await player('pawprints');
    await denied(set(state(outsider), pawState(uids, { version: 2, toAct: 2, by: outsider.uid, kind: 'away', cells })));
    await set(state(b), pawState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away', cells }));
  });
});

describe('tabby-eights rules', () => {
  // A structurally valid GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the cards are arbitrary.
  const eightState = (uids, { version, toAct = null, by, kind, phase, target = 100, hand = 'fAf2f3', extra = {} }) => ({
    version,
    config: { target },
    players: uids.map((uid, i) => ({ uid, name: `P${i}`, isHuman: true, sitOut: false, hand: i === 0 ? hand : 'yAy2', score: 0 })),
    stock: 'mAm2m3',
    pile: 'b4',
    suit: 'b',
    phase: phase ?? (toAct === null ? 'roundover' : 'playing'),
    drew: false,
    passes: 0,
    starter: 0,
    round: 1,
    gameNo: 1,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0, ...(kind === 'play' ? { card: 'b4' } : {}) },
    ...extra,
  });

  async function room(code, seats = 3) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('tabby-eights'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('create and join: a waiting room is readable, a playing one only by its members', async () => {
    const { players: [host, guest], uids, state } = await room('TAB22', 2);
    const stranger = await player('tabby-eights');
    assert.equal((await get(ref(stranger.db, 'rooms/TAB22/meta/status'))).val(), 'waiting');
    await set(state(host), eightState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await update(ref(host.db, 'rooms/TAB22/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(ref(stranger.db, 'rooms/TAB22')));
    await denied(set(ref(stranger.db, `rooms/TAB22/seats/${stranger.uid}`), `${Date.now()}|Late`));
    assert.equal((await get(ref(guest.db, 'rooms/TAB22/state/turnUid'))).val(), host.uid);
    assert.equal((await get(ref(guest.db, 'rooms/TAB22/state/players/0/hand'))).val(), 'fAf2f3');
  });

  test('only the host writes the first state, and it must be a start', async () => {
    const { players: [host, guest], uids, state } = await room('TAB33', 2);
    await denied(set(state(guest), eightState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), eightState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'play' })));
    await denied(set(state(host), eightState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), eightState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', target: 501 })));
    await set(state(host), eightState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
  });

  test('only the player on turn plays, draws or passes; version rises; every field is bounded', async () => {
    const { players: [host, a, b], uids, state } = await room('TAB44');
    await set(state(host), eightState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const next = (over) => eightState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'play', ...over });
    await denied(set(state(b), { ...next(), lastMove: { by: b.uid, kind: 'play', seat: 1 } }));
    await denied(set(state(host), { ...next(), lastMove: { by: host.uid, kind: 'play', seat: 1 } }));
    await denied(set(state(a), next({ version: 1 })));
    await denied(set(state(a), next({ by: b.uid })));
    await denied(set(state(a), { ...next(), turnUid: a.uid }));
    await denied(set(state(a), { ...next(), junk: 1 }));
    await denied(set(state(a), next({ hand: 'fAzz' })));
    await denied(set(state(a), next({ hand: 'fA'.repeat(53) })));
    await denied(set(state(a), next({ extra: { pile: '' } })));
    await denied(set(state(a), next({ extra: { suit: 'h' } })));
    await denied(set(state(a), next({ extra: { passes: 5 } })));
    await denied(set(state(a), eightState(uids, { version: 2, by: a.uid, kind: 'deal' })));
    // The target and the seats cannot change mid-game.
    await denied(set(state(a), next({ target: 50 })));
    await denied(set(state(a), { ...next(), players: next().players.map((p, i) => (i === 2 ? { ...p, uid: a.uid } : p)) }));
    // A draw keeps the turn.
    await denied(set(state(a), eightState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'draw' })));
    await set(state(a), eightState(uids, { version: 2, toAct: 1, by: a.uid, kind: 'draw', extra: { drew: true } }));
    await set(state(a), next({ version: 3 }));
    await denied(set(ref(b.db, 'rooms/TAB44/state/players/2/hand'), 'fK'));
    await denied(set(ref(b.db, 'rooms/TAB44/state/version'), 99));
    const outsider = await player('tabby-eights');
    await denied(set(state(outsider), eightState(uids, { version: 4, toAct: 0, by: outsider.uid, kind: 'play' })));
  });

  test('between rounds any seated player deals; after the game, only a rematch', async () => {
    const { players: [host, a, b], uids, state } = await room('TAB55');
    await set(state(host), eightState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await set(state(host), eightState(uids, { version: 2, by: host.uid, kind: 'play', hand: '' })); // round over
    await denied(set(state(b), eightState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'play' })));
    await denied(set(state(b), eightState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'rematch' })));
    await set(state(b), eightState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'deal' }));
    await set(state(a), eightState(uids, { version: 4, by: a.uid, kind: 'play', phase: 'gameover', hand: '' }));
    await remove(ref(a.db, `rooms/TAB55/seats/${a.uid}`));
    await denied(set(state(a), eightState(uids, { version: 5, toAct: 1, by: a.uid, kind: 'rematch' })));
    await denied(set(state(b), eightState(uids, { version: 5, toAct: 1, by: b.uid, kind: 'deal' })));
    await denied(set(state(b), eightState(uids, { version: 4, toAct: 1, by: b.uid, kind: 'rematch' })));
    await set(state(b), eightState(uids, { version: 5, toAct: 1, by: b.uid, kind: 'rematch' }));
  });

  test('away: another player may take the turn of the one on turn only while their presence is gone', async () => {
    const { players: [host, a, b], uids, state } = await room('TAB66');
    await set(state(host), eightState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const presence = ref(a.db, `rooms/TAB66/presence/${a.uid}`);
    await set(presence, serverTimestamp());
    await denied(set(state(b), eightState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away' })));
    await remove(presence);
    await denied(set(state(b), eightState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'play' })));
    await denied(set(state(a), eightState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'away' })));
    const outsider = await player('tabby-eights');
    await denied(set(state(outsider), eightState(uids, { version: 2, toAct: 2, by: outsider.uid, kind: 'away' })));
    await set(state(b), eightState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away' }));
  });
});

describe('tall-tails rules', () => {
  // A structurally valid GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the dice are arbitrary.
  const tailState = (uids, { version, toAct = null, by, kind, phase, lives = 3, left = [], extra = {} }) => ({
    version,
    config: { lives },
    players: uids.map((uid, i) => ({ uid, name: `P${i}`, isHuman: true, sitOut: false, lives: left[i] ?? lives })),
    phase: phase ?? (toAct === null ? 'gameover' : 'roll'),
    starter: 0,
    round: 1,
    gameNo: 1,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0, ...(kind === 'claim' ? { value: '43' } : {}) },
    ...extra,
  });

  async function room(code, seats = 3) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('tall-tails'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('create and join: a waiting room is readable, a playing one only by its members', async () => {
    const { players: [host, guest], uids, state } = await room('TTZ22', 2);
    const stranger = await player('tall-tails');
    assert.equal((await get(ref(stranger.db, 'rooms/TTZ22/meta/status'))).val(), 'waiting');
    await set(state(host), tailState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await update(ref(host.db, 'rooms/TTZ22/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(ref(stranger.db, 'rooms/TTZ22')));
    await denied(set(ref(stranger.db, `rooms/TTZ22/seats/${stranger.uid}`), `${Date.now()}|Late`));
    assert.equal((await get(ref(guest.db, 'rooms/TTZ22/state/turnUid'))).val(), host.uid);
  });

  test('only the host writes the first state, and it must be a start', async () => {
    const { players: [host, guest], uids, state } = await room('TTZ33', 2);
    await denied(set(state(guest), tailState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), tailState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'roll' })));
    await denied(set(state(host), tailState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), tailState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', lives: 10 })));
    await set(state(host), tailState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
  });

  test('a round: only the player on turn shakes, claims, believes or lifts; every field is bounded', async () => {
    const { players: [host, a, b], uids, state } = await room('TTZ44');
    await set(state(host), tailState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    // a shakes: the turn stays with a, the phase becomes claim.
    const shaken = (over = {}) =>
      tailState(uids, { version: 2, toAct: 1, by: a.uid, kind: 'roll', phase: 'claim', extra: { cup: '31' }, ...over });
    await denied(set(state(b), shaken({ by: b.uid })));
    await denied(set(state(host), shaken({ by: host.uid })));
    await denied(set(state(a), shaken({ toAct: 2 })));
    await denied(set(state(a), shaken({ phase: 'respond' })));
    await denied(set(state(a), shaken({ extra: { cup: '12' } })));
    await denied(set(state(a), shaken({ extra: { cup: '77' } })));
    await denied(set(state(a), { ...shaken(), junk: 1 }));
    await denied(set(state(a), shaken({ version: 1 })));
    await denied(set(state(a), { ...shaken(), turnUid: b.uid }));
    await set(state(a), shaken());
    // a claims: the turn passes to b.
    const said = (over = {}) =>
      tailState(uids, {
        version: 3, toAct: 2, by: a.uid, kind: 'claim', phase: 'respond',
        extra: { cup: '31', claim: '43', claimBy: 1, said: '143' }, ...over,
      });
    await denied(set(state(a), said({ extra: { cup: '31', claim: '43', claimBy: 1, said: '1431'.repeat(20) } })));
    await denied(set(state(a), said({ extra: { cup: '31', claim: '43', claimBy: 4, said: '143' } })));
    await denied(set(state(a), said({ phase: 'peek' })));
    // Lives never go up mid-game, and the table and the lives setting are fixed.
    await denied(set(state(a), said({ left: [3, 4, 3] })));
    await denied(set(state(a), said({ lives: 6 })));
    await denied(set(state(a), { ...said(), players: said().players.map((p, i) => (i === 2 ? { ...p, uid: a.uid } : p)) }));
    await set(state(a), said());
    await denied(set(ref(b.db, 'rooms/TTZ44/state/claim'), '21'));
    await denied(set(ref(b.db, 'rooms/TTZ44/state/version'), 99));
    // b lifts the cup: a fibbed, a loses a life and starts the next round.
    const lifted = tailState(uids, {
      version: 4, toAct: 1, by: b.uid, kind: 'doubt', left: [3, 2, 3],
      extra: { reveal: { kind: 'doubt', cup: '31', claim: '43', claimer: 1, by: 2, loser: 1, lost: 1 } },
    });
    await denied(set(state(a), { ...lifted, lastMove: { by: a.uid, kind: 'doubt', seat: 2 } }));
    await denied(set(state(b), { ...lifted, reveal: { ...lifted.reveal, lost: 3 } }));
    await denied(set(state(b), { ...lifted, reveal: { ...lifted.reveal, kind: 'peek' } }));
    await set(state(b), lifted);
    const outsider = await player('tall-tails');
    await denied(set(state(outsider), tailState(uids, { version: 5, toAct: 1, by: outsider.uid, kind: 'roll', phase: 'claim' })));
  });

  test('after the game, only a rematch, by a seated player, puts lives back', async () => {
    const { players: [host, a, b], uids, state } = await room('TTZ55');
    await set(state(host), tailState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', lives: 1 }));
    await set(state(host), tailState(uids, { version: 2, toAct: 0, by: host.uid, kind: 'roll', phase: 'claim', lives: 1, extra: { cup: '65' } }));
    await set(
      state(host),
      tailState(uids, { version: 3, toAct: 1, by: host.uid, kind: 'claim', phase: 'respond', lives: 1, extra: { cup: '65', claim: '65', claimBy: 0, said: '065' } }),
    );
    await set(state(a), tailState(uids, { version: 4, by: a.uid, kind: 'doubt', lives: 1, left: [1, 0, 0] }));
    await denied(set(state(b), tailState(uids, { version: 5, toAct: 1, by: b.uid, kind: 'roll', lives: 1 })));
    await denied(set(state(b), tailState(uids, { version: 5, toAct: 1, by: b.uid, kind: 'start', lives: 1 })));
    await remove(ref(a.db, `rooms/TTZ55/seats/${a.uid}`));
    await denied(set(state(a), tailState(uids, { version: 5, toAct: 1, by: a.uid, kind: 'rematch', lives: 1 })));
    await denied(set(state(b), tailState(uids, { version: 4, toAct: 1, by: b.uid, kind: 'rematch', lives: 1 })));
    await set(state(b), tailState(uids, { version: 5, toAct: 1, by: b.uid, kind: 'rematch', lives: 1 }));
  });

  test('away: another player may take the turn of the one on turn only while their presence is gone', async () => {
    const { players: [host, a, b], uids, state } = await room('TTZ66');
    await set(state(host), tailState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const presence = ref(a.db, `rooms/TTZ66/presence/${a.uid}`);
    const away = (by) =>
      tailState(uids, { version: 2, toAct: 2, by, kind: 'away', phase: 'respond', extra: { cup: '52', claim: '52', claimBy: 1, said: '152' } });
    await set(presence, serverTimestamp());
    await denied(set(state(b), away(b.uid)));
    await remove(presence);
    await denied(set(state(b), { ...away(b.uid), lastMove: { by: b.uid, kind: 'claim', seat: 1, value: '52' } }));
    await denied(set(state(a), away(a.uid)));
    const outsider = await player('tall-tails');
    await denied(set(state(outsider), away(outsider.uid)));
    await set(state(b), away(b.uid));
  });
});

describe('knock-it-off rules', () => {
  // A structurally valid GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the table is arbitrary.
  const TABLE = 'a.05000700b.03000400c.07001000d.05001000e.03000900a.07000500';
  const DONE = 'a005000030b103000400c007001000d105001000e003000900ax00000000';
  const kioState = (uids, { version, toAct = null, phase, by, kind, round = 1, things, extra = {}, move = {} }) => ({
    version,
    config: { laps: 1 },
    players: uids.map((uid, i) => ({ uid, name: `P${i}`, isHuman: true, sitOut: false, score: 0 })),
    phase: phase ?? (toAct === null ? 'roundover' : 'playing'),
    things: things ?? (toAct === null ? DONE : TABLE),
    round,
    starter: 0,
    gameNo: 1,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0, vx: 0, vy: 0, fell: 0, ...move },
    ...extra,
  });

  async function room(code) {
    const players = [];
    for (let i = 0; i < 2; i++) players.push(await player('knock-it-off'));
    const [host, guest] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    await update(ref(guest.db, `rooms/${code}`), { [`seats/${guest.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { host, guest, uids, state };
  }

  test('only the host writes the first state, a start with a real table', async () => {
    const { host, guest, uids, state } = await room('KNA22');
    await denied(set(state(guest), kioState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), kioState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'paw' })));
    await denied(set(state(host), kioState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', things: 'a.05000700' })));
    await denied(set(state(host), kioState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', things: TABLE.replace('a.', 'z.') })));
    await denied(set(state(host), { ...kioState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }), config: { laps: 3 } }));
    // Exactly what the engine writes: an empty `before`, as the client sends it.
    await set(state(host), kioState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', extra: { before: '' } }));
  });

  test('a paw comes from the player on turn, and every field is bounded', async () => {
    const { host, guest, uids, state } = await room('KNB33');
    await set(state(host), kioState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const paw = (over = {}) =>
      kioState(uids, {
        version: 2,
        toAct: 0,
        by: guest.uid,
        kind: 'paw',
        things: TABLE.replace('a.05000700', 'a105000040'),
        extra: { before: TABLE },
        move: { seat: 1, thing: 0, vx: 0, vy: -1100 },
        ...over,
      });
    await denied(set(state(host), paw({ by: host.uid })));
    await denied(set(state(guest), paw({ move: { seat: 1, thing: 0, vx: 0, vy: -1701 } })));
    await denied(set(state(guest), paw({ move: { seat: 1, thing: 9, vx: 0, vy: -1100 } })));
    await denied(set(state(guest), paw({ extra: { before: 'nonsense' } })));
    await denied(set(state(guest), paw({ round: 2 })));
    await denied(set(state(guest), paw({ version: 1 })));
    await denied(set(state(guest), { ...paw(), junk: 1 }));
    await denied(set(state(guest), { ...paw(), players: paw().players.map((p) => ({ ...p, score: -3 })) }));
    await set(state(guest), paw());
    // Now it is the host's turn; the guest may not paw again.
    await denied(set(state(guest), paw({ version: 3, toAct: 1 })));
  });

  test('between rounds anyone seated lays the next table, and only the next one', async () => {
    const { host, guest, uids, state } = await room('KNC44');
    await set(state(host), kioState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await set(state(host), kioState(uids, { version: 2, by: host.uid, kind: 'paw', move: { thing: 5, vx: 0, vy: -1700, fell: 1 } }));
    const stranger = await player('knock-it-off');
    await denied(set(state(stranger), kioState(uids, { version: 3, toAct: 1, round: 2, by: stranger.uid, kind: 'next' })));
    await denied(set(state(guest), kioState(uids, { version: 3, toAct: 1, round: 2, by: guest.uid, kind: 'rematch' })));
    await denied(set(state(guest), kioState(uids, { version: 3, toAct: 1, round: 3, by: guest.uid, kind: 'next' })));
    await denied(set(state(guest), kioState(uids, { version: 3, toAct: 1, round: 1, by: guest.uid, kind: 'paw' })));
    await set(state(guest), kioState(uids, { version: 3, toAct: 1, round: 2, by: guest.uid, kind: 'next' }));
    // After the last round: a rematch, not another round.
    await set(state(guest), kioState(uids, { version: 4, phase: 'gameover', round: 2, by: guest.uid, kind: 'paw', move: { seat: 1, thing: 0, vx: 200, vy: 0 } }));
    await denied(set(state(host), kioState(uids, { version: 5, toAct: 0, round: 3, by: host.uid, kind: 'next' })));
    await set(state(host), { ...kioState(uids, { version: 5, toAct: 1, round: 1, by: host.uid, kind: 'rematch' }), gameNo: 2, starter: 1 });
  });

  test('away: another player paws for the one on turn only while their presence is gone', async () => {
    const { host, guest, uids, state } = await room('KND55');
    await set(state(host), kioState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const presence = ref(guest.db, `rooms/KND55/presence/${guest.uid}`);
    await set(presence, serverTimestamp());
    const away = kioState(uids, { version: 2, toAct: 0, by: host.uid, kind: 'away', extra: { before: TABLE }, move: { seat: 1, thing: 0, vx: 300, vy: 0 } });
    await denied(set(state(host), away));
    await remove(presence);
    await set(state(host), away);
  });
});

describe('purr-pairs rules', () => {
  // A structurally valid GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the deal is arbitrary.
  const DECK = 'abcdefghabcdefgh';
  const pairState = (uids, { version, toAct = null, by, kind, card, match = false, pairs = 8, deck = DECK, taken, seen, extra = {} }) => ({
    version,
    config: { pairs },
    players: uids.map((uid, i) => ({ uid, name: `P${i}`, isHuman: true, sitOut: false })),
    phase: toAct === null ? 'gameover' : 'playing',
    deck,
    taken: taken ?? (toAct === null ? '0'.repeat(pairs * 2) : '.'.repeat(pairs * 2)),
    seen: seen ?? (toAct === null ? '1' : '0').repeat(pairs * 2),
    starter: 0,
    gameNo: 1,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0, match, ...(card === undefined ? {} : { card }) },
    ...extra,
  });

  async function room(code, seats = 3) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('purr-pairs'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('create and join: a waiting room is readable, a playing one only by its members', async () => {
    const { players: [host, guest], uids, state } = await room('PPZ22', 2);
    const stranger = await player('purr-pairs');
    assert.equal((await get(ref(stranger.db, 'rooms/PPZ22/meta/status'))).val(), 'waiting');
    await set(state(host), pairState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await update(ref(host.db, 'rooms/PPZ22/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(ref(stranger.db, 'rooms/PPZ22')));
    await denied(set(ref(stranger.db, `rooms/PPZ22/seats/${stranger.uid}`), `${Date.now()}|Late`));
    assert.equal((await get(ref(guest.db, 'rooms/PPZ22/state/turnUid'))).val(), host.uid);
  });

  test('only the host writes the first state, a start with a real board size', async () => {
    const { players: [host, guest], uids, state } = await room('PPZ33', 2);
    await denied(set(state(guest), pairState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), pairState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'flip' })));
    await denied(set(state(host), pairState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), pairState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', pairs: 10, deck: 'abcdeabcdeabcdeabcde' })));
    await denied(set(state(host), pairState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', pairs: 12 })));
    await denied(set(state(host), pairState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', deck: 'abcdefghabcdefgz' })));
    await set(state(host), pairState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
  });

  test('turning cards: only the player on turn; every field is bounded; the deal is fixed', async () => {
    const { players: [host, a, b], uids, state } = await room('PPZ44');
    await set(state(host), pairState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    // a turns card 0: the turn stays with a.
    const first = (over = {}) =>
      pairState(uids, { version: 2, toAct: 1, by: a.uid, kind: 'flip', card: 0, seen: '1' + '0'.repeat(15), extra: { up: 0 }, ...over });
    await denied(set(state(b), first({ by: b.uid })));
    await denied(set(state(host), first({ by: host.uid })));
    await denied(set(state(a), first({ extra: { up: 36 } })));
    await denied(set(state(a), first({ card: 40 })));
    await denied(set(state(a), first({ seen: '2' + '0'.repeat(15) })));
    await denied(set(state(a), first({ taken: '.'.repeat(15) })));
    await denied(set(state(a), first({ deck: 'bacdefghabcdefgh' })));
    await denied(set(state(a), { ...first(), junk: 1 }));
    await denied(set(state(a), first({ version: 1 })));
    await denied(set(state(a), { ...first(), turnUid: b.uid }));
    await denied(set(state(a), { ...first(), config: { pairs: 8, extra: 1 } }));
    await set(state(a), first());
    // a turns card 1: a miss, left face up; the turn passes to b.
    const miss = (over = {}) =>
      pairState(uids, { version: 3, toAct: 2, by: a.uid, kind: 'flip', card: 1, seen: '11' + '0'.repeat(14), extra: { miss: '0001' }, ...over });
    await denied(set(state(a), miss({ extra: { miss: '0001'.repeat(10) } })));
    await denied(set(state(a), miss({ extra: { miss: '9901' } })));
    await denied(set(state(a), { ...miss(), players: miss().players.map((p, i) => (i === 2 ? { ...p, uid: a.uid } : p)) }));
    await set(state(a), miss());
    await denied(set(ref(b.db, 'rooms/PPZ44/state/taken'), '2'.repeat(16)));
    await denied(set(ref(b.db, 'rooms/PPZ44/state/version'), 99));
    // b turns 0 and 8: a pair, and b goes again.
    await set(state(b), pairState(uids, { version: 4, toAct: 2, by: b.uid, kind: 'flip', card: 0, seen: '11' + '0'.repeat(14), extra: { up: 0 } }));
    const pair = pairState(uids, {
      version: 5, toAct: 2, by: b.uid, kind: 'flip', card: 8, match: true,
      taken: '2.......2.......', seen: '11......1.......'.replace(/\./g, '0'),
    });
    await denied(set(state(a), { ...pair, lastMove: { ...pair.lastMove, by: a.uid } }));
    await denied(set(state(b), { ...pair, lastMove: { ...pair.lastMove, kind: 'peek' } }));
    await set(state(b), pair);
    const outsider = await player('purr-pairs');
    await denied(set(state(outsider), pairState(uids, { version: 6, toAct: 2, by: outsider.uid, kind: 'flip', card: 3 })));
  });

  test('after the game, only a rematch, by a seated player, deals again', async () => {
    const { players: [host, a, b], uids, state } = await room('PPZ55');
    await set(state(host), pairState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await set(state(host), pairState(uids, { version: 2, by: host.uid, kind: 'flip', card: 8, match: true }));
    const again = (by, over = {}) =>
      pairState(uids, { version: 3, toAct: 1, by, kind: 'rematch', deck: 'hgfedcbahgfedcba', ...over });
    await denied(set(state(b), { ...again(b.uid), lastMove: { by: b.uid, kind: 'flip', seat: 1, card: 0, match: false } }));
    await denied(set(state(b), again(b.uid, { kind: 'start' })));
    await remove(ref(a.db, `rooms/PPZ55/seats/${a.uid}`));
    await denied(set(state(a), again(a.uid)));
    await denied(set(state(b), again(b.uid, { version: 2 })));
    await denied(set(state(b), again(b.uid, { pairs: 12, deck: 'abcdefghijklabcdefghijkl' })));
    await set(state(b), again(b.uid));
  });

  test('away: another player may turn a card for the one on turn only while their presence is gone', async () => {
    const { players: [host, a, b], uids, state } = await room('PPZ66');
    await set(state(host), pairState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const presence = ref(a.db, `rooms/PPZ66/presence/${a.uid}`);
    const away = (by) =>
      pairState(uids, { version: 2, toAct: 1, by, kind: 'away', card: 0, seen: '1' + '0'.repeat(15), extra: { up: 0 } });
    await set(presence, serverTimestamp());
    await denied(set(state(b), away(b.uid)));
    await remove(presence);
    await denied(set(state(b), { ...away(b.uid), lastMove: { by: b.uid, kind: 'flip', seat: 1, card: 0, match: false } }));
    await denied(set(state(a), away(a.uid)));
    const outsider = await player('purr-pairs');
    await denied(set(state(outsider), away(outsider.uid)));
    await set(state(b), away(b.uid));
  });
});

describe('kibble-bowls rules', () => {
  // A structurally valid GameState for two `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the board is arbitrary.
  const FRESH = '0404040404040004040404040400';
  const OVER = '0000000000002400000000000024';
  const bowlState = (uids, { version, toAct = null, by, kind, seat = 0, pit, count = 0, again = false, took = 0, seeds = 4, board, gameNo = 1, extra = {} }) => ({
    version,
    config: { seeds },
    players: uids.map((uid, i) => ({ uid, name: `P${i}`, isHuman: true, sitOut: false })),
    phase: toAct === null ? 'gameover' : 'playing',
    board: board ?? (toAct === null ? OVER : FRESH),
    starter: 0,
    gameNo,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat, count, again, took, ...(pit === undefined ? {} : { pit }) },
    ...extra,
  });

  async function room(code, seats = 2) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('kibble-bowls'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('create and join: a waiting room is readable, a playing one only by its members', async () => {
    const { players: [host, guest], uids, state } = await room('KBZ22');
    const stranger = await player('kibble-bowls');
    assert.equal((await get(ref(stranger.db, 'rooms/KBZ22/meta/status'))).val(), 'waiting');
    await set(state(host), bowlState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await update(ref(host.db, 'rooms/KBZ22/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(ref(stranger.db, 'rooms/KBZ22')));
    await denied(set(ref(stranger.db, `rooms/KBZ22/seats/${stranger.uid}`), `${Date.now()}|Late`));
    assert.equal((await get(ref(guest.db, 'rooms/KBZ22/state/turnUid'))).val(), host.uid);
  });

  test('only the host writes the first state: a start, two players, a real kibble count', async () => {
    const { players: [host, guest, third], uids, state } = await room('KBZ33', 3);
    const two = uids.slice(0, 2);
    await denied(set(state(guest), bowlState(two, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), bowlState(two, { version: 1, toAct: 0, by: host.uid, kind: 'sow' })));
    await denied(set(state(host), bowlState(two, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), bowlState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start', seeds: 5 })));
    await denied(set(state(host), bowlState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' })));
    await denied(set(state(host), bowlState([host.uid], { version: 1, toAct: 0, by: host.uid, kind: 'start' })));
    await denied(set(state(host), bowlState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start', board: FRESH + '00' })));
    await denied(set(state(host), bowlState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start', board: 'x' + FRESH.slice(1) })));
    await set(state(host), bowlState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    // Seated but not dealt in: no moves at all.
    await denied(set(state(third), bowlState(two, { version: 2, by: third.uid, kind: 'away', pit: 2, count: 4, toAct: 0, again: true })));
  });

  test('scooping: only the player on turn; every field is bounded', async () => {
    const { players: [host, guest], uids, state } = await room('KBZ44');
    await set(state(host), bowlState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    // Host scoops bowl 2: four kibble, the last in the dish — host goes again.
    const free = (over = {}) =>
      bowlState(uids, { version: 2, toAct: 0, by: host.uid, kind: 'sow', pit: 2, count: 4, again: true, board: '0404000505050104040404040400', ...over });
    await denied(set(state(guest), free({ by: guest.uid })));
    await denied(set(state(host), free({ pit: 6 })));
    await denied(set(state(host), free({ pit: 13 })));
    await denied(set(state(host), free({ count: 73 })));
    await denied(set(state(host), free({ took: -1 })));
    await denied(set(state(host), free({ seeds: 6 })));
    await denied(set(state(host), free({ version: 1 })));
    await denied(set(state(host), free({ kind: 'peek' })));
    await denied(set(state(host), { ...free(), junk: 1 }));
    await denied(set(state(host), { ...free(), turnUid: guest.uid }));
    await denied(set(state(host), { ...free(), config: { seeds: 4, extra: 1 } }));
    await denied(set(state(host), { ...free(), lastMove: { ...free().lastMove, extra: 1 } }));
    await denied(set(state(host), { ...free(), players: free().players.map((p, i) => (i === 1 ? { ...p, uid: host.uid } : p)) }));
    await set(state(host), free());
    // Host scoops again; the turn passes to the guest.
    await set(state(host), bowlState(uids, { version: 3, toAct: 1, by: host.uid, kind: 'sow', pit: 5, count: 5, board: '0404000505000206050505040400' }));
    await denied(set(state(host), bowlState(uids, { version: 4, toAct: 0, by: host.uid, kind: 'sow', pit: 0, count: 4 })));
    await denied(set(ref(guest.db, 'rooms/KBZ44/state/version'), 99));
    await denied(set(ref(guest.db, 'rooms/KBZ44/state/board'), FRESH));
    await set(state(guest), bowlState(uids, { version: 4, toAct: 0, by: guest.uid, kind: 'sow', seat: 1, pit: 7, count: 5, board: '0404000505000206000606060601' }));
    const outsider = await player('kibble-bowls');
    await denied(set(state(outsider), bowlState(uids, { version: 5, toAct: 1, by: outsider.uid, kind: 'sow', pit: 0, count: 4 })));
  });

  test('after the game, only a rematch, by a seated player, starts again', async () => {
    const { players: [host, guest], uids, state } = await room('KBZ55');
    await set(state(host), bowlState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await set(state(host), bowlState(uids, { version: 2, by: host.uid, kind: 'sow', pit: 5, count: 1 }));
    const again = (by, over = {}) =>
      bowlState(uids, { version: 3, toAct: 1, by, kind: 'rematch', seat: 1, gameNo: 2, ...over });
    await denied(set(state(guest), again(guest.uid, { kind: 'sow', pit: 7, count: 4 })));
    await denied(set(state(guest), again(guest.uid, { kind: 'start' })));
    await denied(set(state(guest), again(guest.uid, { version: 2 })));
    await denied(set(state(guest), again(guest.uid, { seeds: 6, board: '0606060606060006060606060600' })));
    await set(state(guest), again(guest.uid));
    // A move that is not a rematch may not change the game number.
    await denied(set(state(guest), bowlState(uids, { version: 4, toAct: 0, by: guest.uid, kind: 'sow', seat: 1, pit: 7, count: 4, gameNo: 3 })));
  });

  test('away: the other player may scoop for the one on turn only while their presence is gone', async () => {
    const { players: [host, guest], uids, state } = await room('KBZ66');
    await set(state(host), bowlState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    const presence = ref(host.db, `rooms/KBZ66/presence/${host.uid}`);
    const away = (by, over = {}) =>
      bowlState(uids, { version: 2, toAct: 0, by, kind: 'away', pit: 2, count: 4, again: true, board: '0404000505050104040404040400', ...over });
    await set(presence, serverTimestamp());
    await denied(set(state(guest), away(guest.uid)));
    await remove(presence);
    await denied(set(state(guest), away(guest.uid, { kind: 'sow' })));
    await denied(set(state(host), away(host.uid)));
    const outsider = await player('kibble-bowls');
    await denied(set(state(outsider), away(outsider.uid)));
    await set(state(guest), away(guest.uid));
  });
});

describe('whisker-whist rules', () => {
  // A structurally valid GameState for two `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the cards are arbitrary.
  const HAND_A = 'fAfKfQfJfTf9f8f7f6f5f4f3f2';
  const HAND_B = 'yAyKyQyJyTy9y8y7y6y5y4y3y2';
  const STOCK = 'mAmKmQmJmTm9m8m7m6m5m4m3m2bAbKbQbJbTb9b8b7b6b5b4b3b2';
  const whistState = (uids, { version, toAct = null, by, kind, seat = 0, card, took, target = 5, phase, hands = [HAND_A, HAND_B], shown = ['', ''], stock = STOCK, played, trick, leader = 0, round = 1, gameNo = 1, tricks = [0, 0], scores = [0, 0], extra = {} }) => ({
    version,
    config: { target },
    players: uids.map((uid, i) => ({
      uid, name: `P${i}`, isHuman: true, sitOut: false, tricks: tricks[i], score: scores[i],
      ...(hands[i] ? { hand: hands[i] } : {}), ...(shown[i] ? { shown: shown[i] } : {}),
    })),
    phase: phase ?? (toAct === null ? 'handover' : 'playing'),
    ...(stock ? { stock } : {}),
    ...(played ? { played } : {}),
    ...(trick ? { trick } : {}),
    trump: 'm',
    leader,
    starter: 0,
    round,
    gameNo,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat, ...(card === undefined ? {} : { card }), ...(took === undefined ? {} : { took }) },
    ...extra,
  });

  async function room(code, seats = 2) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('whisker-whist'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('create and join: a waiting room is readable, a playing one only by its members', async () => {
    const { players: [host, guest], uids, state } = await room('WWZ22');
    const stranger = await player('whisker-whist');
    assert.equal((await get(ref(stranger.db, 'rooms/WWZ22/meta/status'))).val(), 'waiting');
    await set(state(host), whistState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await update(ref(host.db, 'rooms/WWZ22/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(ref(stranger.db, 'rooms/WWZ22')));
    await denied(set(ref(stranger.db, `rooms/WWZ22/seats/${stranger.uid}`), `${Date.now()}|Late`));
    assert.equal((await get(ref(guest.db, 'rooms/WWZ22/state/turnUid'))).val(), host.uid);
    assert.equal((await get(ref(guest.db, 'rooms/WWZ22/state/players/1/hand'))).val(), HAND_B);
  });

  test('only the host writes the first state: a start, exactly two players, real cards', async () => {
    const { players: [host, guest, third], uids, state } = await room('WWZ33', 3);
    const two = uids.slice(0, 2);
    await denied(set(state(guest), whistState(two, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), whistState(two, { version: 1, toAct: 0, by: host.uid, kind: 'play' })));
    await denied(set(state(host), whistState(two, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), whistState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start', target: 51 })));
    await denied(set(state(host), whistState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', hands: [HAND_A, HAND_B, 'b2'] })));
    await denied(set(state(host), whistState([host.uid], { version: 1, toAct: 0, by: host.uid, kind: 'start' })));
    await denied(set(state(host), whistState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start', hands: [HAND_A + 'b2', HAND_B] })));
    await denied(set(state(host), whistState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start', hands: ['f1' + HAND_A.slice(2), HAND_B] })));
    await denied(set(state(host), whistState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start', stock: STOCK + STOCK.slice(0, 4) })));
    await denied(set(state(host), whistState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start', extra: { trump: 'x' } })));
    await set(state(host), whistState(two, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    // Seated but not dealt in: no moves at all.
    await denied(set(state(third), whistState(two, { version: 2, toAct: 1, by: third.uid, kind: 'away', card: 'f2', trick: 'f2', hands: [HAND_A.slice(0, -2), HAND_B] })));
  });

  test('playing: only the player on turn; every field is bounded', async () => {
    const { players: [host, guest], uids, state } = await room('WWZ44');
    await set(state(host), whistState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    // Host leads the ace of fish; the guest is on turn.
    const lead = (over = {}) =>
      whistState(uids, { version: 2, toAct: 1, by: host.uid, kind: 'play', card: 'fA', trick: 'fA', hands: [HAND_A.slice(2), HAND_B], ...over });
    await denied(set(state(guest), lead({ by: guest.uid })));
    await denied(set(state(host), lead({ card: 'f1' })));
    await denied(set(state(host), lead({ trick: 'fAfK' })));
    await denied(set(state(host), lead({ tricks: [14, 0] })));
    await denied(set(state(host), lead({ scores: [1001, 0] })));
    await denied(set(state(host), lead({ target: 10 })));
    await denied(set(state(host), lead({ version: 1 })));
    await denied(set(state(host), lead({ kind: 'peek' })));
    await denied(set(state(host), lead({ kind: 'deal' })));
    await denied(set(state(host), lead({ gameNo: 2 })));
    await denied(set(state(host), lead({ round: 2 })));
    await denied(set(state(host), lead({ leader: 2 })));
    await denied(set(state(host), { ...lead(), junk: 1 }));
    await denied(set(state(host), { ...lead(), turnUid: host.uid }));
    await denied(set(state(host), { ...lead(), config: { target: 5, extra: 1 } }));
    await denied(set(state(host), { ...lead(), lastMove: { ...lead().lastMove, extra: 1 } }));
    await denied(set(state(host), { ...lead(), players: lead().players.map((p, i) => (i === 1 ? { ...p, uid: host.uid } : p)) }));
    await denied(set(state(host), { ...lead(), players: lead().players.map((p, i) => (i === 1 ? { ...p, peek: 1 } : p)) }));
    await set(state(host), lead());
    // Not the host's turn any more.
    await denied(set(state(host), whistState(uids, { version: 3, toAct: 0, by: host.uid, kind: 'play', card: 'fK' })));
    await denied(set(ref(guest.db, 'rooms/WWZ44/state/version'), 99));
    await denied(set(ref(guest.db, 'rooms/WWZ44/state/trick'), 'y2'));
    // The guest answers; the host took the trick and the face-up card.
    await set(state(guest), whistState(uids, {
      version: 3, toAct: 0, by: guest.uid, kind: 'play', seat: 1, card: 'y2', took: 'mA',
      hands: [HAND_A.slice(2) + 'mA', HAND_B.slice(0, -2) + 'mK'], shown: ['mA', ''], stock: STOCK.slice(4), played: 'fAy2',
    }));
    const outsider = await player('whisker-whist');
    await denied(set(state(outsider), whistState(uids, { version: 4, toAct: 1, by: outsider.uid, kind: 'play', card: 'fK' })));
  });

  test('between hands anyone seated deals; after the game only a rematch starts again', async () => {
    const { players: [host, guest], uids, state } = await room('WWZ55');
    await set(state(host), whistState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    const done = { hands: ['', ''], stock: '', played: HAND_A + HAND_B + STOCK, tricks: [8, 5] };
    await set(state(host), whistState(uids, { version: 2, by: host.uid, kind: 'play', card: 'f2', scores: [2, 0], ...done }));
    await denied(set(state(guest), whistState(uids, { version: 3, toAct: 1, by: guest.uid, kind: 'play', round: 2 })));
    await denied(set(state(guest), whistState(uids, { version: 3, toAct: 1, by: guest.uid, kind: 'rematch', gameNo: 2 })));
    await set(state(guest), whistState(uids, { version: 3, toAct: 1, by: guest.uid, kind: 'deal', seat: 1, round: 2, scores: [2, 0] }));
    // Straight to the end of the game.
    await set(state(guest), whistState(uids, { version: 4, by: guest.uid, kind: 'play', seat: 1, card: 'f2', round: 2, phase: 'gameover', scores: [5, 0], ...done }));
    const again = (by, over = {}) =>
      whistState(uids, { version: 5, toAct: 1, by, kind: 'rematch', seat: 1, gameNo: 2, ...over });
    await denied(set(state(host), again(host.uid, { kind: 'deal', gameNo: 1, round: 3 })));
    await denied(set(state(host), again(host.uid, { kind: 'start' })));
    await denied(set(state(host), again(host.uid, { version: 4 })));
    await denied(set(state(host), again(host.uid, { target: 10 })));
    await set(state(host), again(host.uid));
  });

  test('away: the other player may play for the one on turn only while their presence is gone', async () => {
    const { players: [host, guest], uids, state } = await room('WWZ66');
    await set(state(host), whistState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    const presence = ref(host.db, `rooms/WWZ66/presence/${host.uid}`);
    const away = (by, over = {}) =>
      whistState(uids, { version: 2, toAct: 1, by, kind: 'away', card: 'f2', trick: 'f2', hands: [HAND_A.slice(0, -2), HAND_B], ...over });
    await set(presence, serverTimestamp());
    await denied(set(state(guest), away(guest.uid)));
    await remove(presence);
    await denied(set(state(guest), away(guest.uid, { kind: 'play' })));
    await denied(set(state(host), away(host.uid)));
    const outsider = await player('whisker-whist');
    await denied(set(state(outsider), away(outsider.uid)));
    await set(state(guest), away(guest.uid));
  });
});

describe('kitten-hop rules', () => {
  // A structurally valid 8x8 GameState for `uids`, as the engine would write it.
  // The rules bound shape and authority, not the game, so the kittens are arbitrary.
  const empty = '.'.repeat(64);
  const hopState = (uids, { version, toAct = null, by, kind, cells = empty, size = 8, turn = 0, path = '2425' }) => ({
    version,
    config: { size },
    players: uids.map((uid, i) => ({ uid, name: `P${i}`, isHuman: true, sitOut: false })),
    cells,
    phase: toAct === null ? 'gameover' : 'playing',
    starter: 0,
    gameNo: 1,
    turn,
    ...(toAct === null ? { turnUid: '*' } : { toAct, turnUid: uids[toAct] }),
    lastMove: { by, kind, seat: 0, ...(kind === 'hop' || kind === 'away' ? { path } : {}) },
  });

  async function room(code, seats = 3) {
    const players = [];
    for (let i = 0; i < seats; i++) players.push(await player('kitten-hop'));
    const [host] = players;
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
    for (const p of players.slice(1)) {
      await update(ref(p.db, `rooms/${code}`), { [`seats/${p.uid}`]: `${now}|Guest`, 'meta/updatedAt': serverTimestamp() });
    }
    const uids = players.map((p) => p.uid);
    const state = (p) => ref(p.db, `rooms/${code}/state`);
    return { players, uids, state };
  }

  test('create and join: a waiting room is readable, a playing one only by its members', async () => {
    const { players: [host, guest], uids, state } = await room('KHP22', 2);
    const stranger = await player('kitten-hop');
    assert.equal((await get(ref(stranger.db, 'rooms/KHP22/meta/status'))).val(), 'waiting');
    await set(state(host), hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await update(ref(host.db, 'rooms/KHP22/meta'), { status: 'playing', updatedAt: serverTimestamp() });
    await denied(get(ref(stranger.db, 'rooms/KHP22')));
    await denied(set(ref(stranger.db, `rooms/KHP22/seats/${stranger.uid}`), `${Date.now()}|Late`));
    assert.equal((await get(ref(guest.db, 'rooms/KHP22/state/turnUid'))).val(), host.uid);
  });

  test('only the host writes the first state, and it must be a start', async () => {
    const { players: [host, guest], uids, state } = await room('KHP33', 2);
    await denied(set(state(guest), hopState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    await denied(set(state(host), hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'hop' })));
    await denied(set(state(host), hopState(uids, { version: 1, toAct: 0, by: guest.uid, kind: 'start' })));
    // The rug must be size x size, and only 8 or 10.
    await denied(set(state(host), hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', cells: '.'.repeat(63) })));
    await denied(set(state(host), hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', size: 9, cells: '.'.repeat(81) })));
    await denied(set(state(host), hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', size: 12, cells: '.'.repeat(144) })));
    // The turn count is required and bounded.
    const { turn: _turn, ...noTurn } = hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' });
    await denied(set(state(host), noTurn));
    await denied(set(state(host), hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start', turn: 401 })));
    await set(state(host), hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
  });

  test('only the player on turn plays; version rises; the shape is closed', async () => {
    const { players: [host, a, b], uids, state } = await room('KHP44');
    await set(state(host), hopState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const played = '.'.repeat(25) + '1' + '.'.repeat(38);
    await denied(set(state(b), hopState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'hop', cells: played })));
    await denied(set(state(host), hopState(uids, { version: 2, toAct: 2, by: host.uid, kind: 'hop', cells: played })));
    await denied(set(state(a), hopState(uids, { version: 1, toAct: 2, by: a.uid, kind: 'hop', cells: played })));
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'hop', cells: played })));
    await denied(set(state(a), { ...hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played }), turnUid: a.uid }));
    await denied(set(state(a), { ...hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played }), junk: 1 }));
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played.replace('1', 'x') })));
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played.replace('1', '4') })));
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'rematch', cells: played })));
    // The rug cannot change size mid-game.
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', size: 10, cells: '1' + '.'.repeat(99) })));
    // The path is two digits a square, at least two squares, at most fifty.
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played, path: '24' })));
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played, path: '24x5' })));
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played, path: '242' })));
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played, path: '01'.repeat(51) })));
    await denied(set(state(a), { ...hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played }), lastMove: { by: a.uid, kind: 'paw', seat: 0, path: '2425' } }));
    await set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'hop', cells: played }));
    await denied(set(ref(b.db, 'rooms/KHP44/state/cells'), '2'.repeat(64)));
    await denied(set(ref(b.db, 'rooms/KHP44/state/turn'), 0));
    await denied(set(ref(b.db, 'rooms/KHP44/state/version'), 99));
    const outsider = await player('kitten-hop');
    await denied(set(state(outsider), hopState(uids, { version: 3, toAct: 0, by: outsider.uid, kind: 'hop', cells: played })));
  });

  test('after the game any seated player may start a rematch, and only a rematch', async () => {
    const { players: [host, a, b], uids, state } = await room('KHP55');
    await set(state(host), hopState(uids, { version: 1, toAct: 0, by: host.uid, kind: 'start' }));
    await set(state(host), hopState(uids, { version: 2, by: host.uid, kind: 'hop', cells: '0' + '.'.repeat(63) })); // game over
    await denied(set(state(b), hopState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'hop' })));
    await remove(ref(a.db, `rooms/KHP55/seats/${a.uid}`));
    await denied(set(state(a), hopState(uids, { version: 3, toAct: 1, by: a.uid, kind: 'rematch' })));
    await denied(set(state(b), hopState(uids, { version: 2, toAct: 1, by: b.uid, kind: 'rematch' })));
    await set(state(b), hopState(uids, { version: 3, toAct: 1, by: b.uid, kind: 'rematch' }));
  });

  test('away: another player may move for the one on turn only while their presence is gone', async () => {
    const { players: [host, a, b], uids, state } = await room('KHP66');
    await set(state(host), hopState(uids, { version: 1, toAct: 1, by: host.uid, kind: 'start' }));
    const presence = ref(a.db, `rooms/KHP66/presence/${a.uid}`);
    await set(presence, serverTimestamp());
    const cells = '.'.repeat(25) + '1' + '.'.repeat(38);
    await denied(set(state(b), hopState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away', cells })));
    await remove(presence);
    await denied(set(state(b), hopState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'hop', cells })));
    await denied(set(state(a), hopState(uids, { version: 2, toAct: 2, by: a.uid, kind: 'away', cells })));
    const outsider = await player('kitten-hop');
    await denied(set(state(outsider), hopState(uids, { version: 2, toAct: 2, by: outsider.uid, kind: 'away', cells })));
    await set(state(b), hopState(uids, { version: 2, toAct: 2, by: b.uid, kind: 'away', cells }));
  });
});

describe('road-trip rules', () => {
  // Categories state as the page writes it. The rules bound shape and authority, not the game.
  const catState = (by, version, extra = {}) => ({
    version, by, phase: 'spun', step: version, round: 1,
    players: [{ name: 'Sam', score: 0 }, { name: 'Ada', score: 2 }], alive: [true, true],
    turn: 0, starter: 0, letter: 'C', category: 'Things in a kitchen', limit: 8, answers: 0,
    voice: true, hard: false, used: '4,17', ...extra,
  });
  async function car(code) {
    const screen = await player('road-trip');
    const remote = await player('road-trip');
    const now = Date.now();
    await set(ref(screen.db, `rooms/${code}`), { meta: { host: screen.uid, createdAt: now, updatedAt: now } });
    await set(ref(remote.db, `rooms/${code}/members/${remote.uid}`), now);
    return { screen, remote, state: (p) => ref(p.db, `rooms/${code}/state`) };
  }

  test('a room is readable only by its screen and the phones that joined it', async () => {
    const { screen, remote, state } = await car('CAR22');
    await set(state(remote), catState(remote.uid, 1));
    assert.equal((await get(ref(screen.db, 'rooms/CAR22/state/letter'))).val(), 'C');
    const stranger = await player('road-trip');
    await denied(get(ref(stranger.db, 'rooms/CAR22')));
    await denied(get(ref(stranger.db, 'rooms/CAR22/state')));
    await denied(get(ref(stranger.db, 'rooms')));
    await denied(set(state(stranger), catState(stranger.uid, 2)));
    // Joining a room that doesn't exist is refused, and nobody can join for someone else.
    await denied(set(ref(stranger.db, `rooms/NOPE2/members/${stranger.uid}`), Date.now()));
    await denied(set(ref(stranger.db, `rooms/CAR22/members/${remote.uid}`), Date.now()));
  });

  test('only the host creates a room, empty; only the host closes it', async () => {
    const a = await player('road-trip');
    const b = await player('road-trip');
    const now = Date.now();
    await denied(set(ref(a.db, 'rooms/CAR33'), { meta: { host: b.uid, createdAt: now, updatedAt: now } }));
    await denied(set(ref(a.db, 'rooms/car33'), { meta: { host: a.uid, createdAt: now, updatedAt: now } }));
    await denied(set(ref(a.db, 'rooms/CAR33'), { meta: { host: a.uid, createdAt: now, updatedAt: now }, state: catState(a.uid, 1) }));
    await set(ref(a.db, 'rooms/CAR33'), { meta: { host: a.uid, createdAt: now, updatedAt: now } });
    await denied(set(ref(b.db, 'rooms/CAR33'), { meta: { host: b.uid, createdAt: now, updatedAt: now } }));
    await set(ref(b.db, `rooms/CAR33/members/${b.uid}`), now);
    await denied(remove(ref(b.db, 'rooms/CAR33')));
    await remove(ref(a.db, 'rooms/CAR33'));
    // Gone: not even the old host can read it, and the old member can't rejoin.
    await denied(get(ref(a.db, 'rooms/CAR33')));
    await denied(set(ref(b.db, `rooms/CAR33/members/${b.uid}`), Date.now()));
  });

  test('state writes name their writer, raise the version, and keep the closed shape', async () => {
    const { screen, remote, state } = await car('CAR44');
    await set(state(remote), catState(remote.uid, 1));
    await denied(set(state(remote), catState(screen.uid, 2)));
    await denied(set(state(remote), catState(remote.uid, 1)));
    await denied(set(state(remote), catState(remote.uid, 2, { location: '40.0,-105.2' })));
    await denied(set(state(remote), catState(remote.uid, 2, { letter: 'cc' })));
    await denied(set(state(remote), catState(remote.uid, 2, { players: [{ name: 'x'.repeat(25), score: 0 }] })));
    await set(state(screen), catState(screen.uid, 2, { phase: 'turn', deadline: Date.now() + 8000 }));
    await set(state(remote), catState(remote.uid, 3, { phase: 'roundover', event: { kind: 'win', who: 1, n: 7, id: 3 } }));
  });
});

describe('kickoff rules', () => {
  const robot = (extra = {}) => ({ name: 'Barnacle Bill', drive: 'swerve', parts: 'roller,flywheel', odd: 'Net launcher', at: Date.now(), ...extra });
  async function room(code, open = true) {
    const board = await player('kickoff');
    const student = await player('kickoff');
    const now = Date.now();
    await set(ref(board.db, `rooms/${code}`), { meta: { host: board.uid, createdAt: now, updatedAt: now, open } });
    return { board, student, mine: (p, n = 0) => ref(p.db, `rooms/${code}/bots/${p.uid}_${n}`) };
  }

  test('a student puts robots in and changes only their own; the board sees them', async () => {
    const { board, student, mine } = await room('BAT22');
    const other = await player('kickoff');
    await set(mine(student), robot());
    await set(mine(student), robot({ name: 'Second try' }));
    await set(mine(student, 1), robot({ parts: '', odd: '' }));
    const all = (await get(ref(board.db, 'rooms/BAT22/bots'))).val();
    assert.equal(Object.keys(all).length, 2);
    assert.equal(all[`${student.uid}_0`].name, 'Second try');
    await denied(set(ref(other.db, `rooms/BAT22/bots/${student.uid}_0`), robot()));
    await denied(remove(ref(other.db, `rooms/BAT22/bots/${student.uid}_0`)));
    await denied(set(ref(student.db, `rooms/BAT22/bots/${student.uid}_10`), robot()));
  });

  test('students see whether a room is open, and nothing else in it', async () => {
    const { student, mine } = await room('BAT33');
    await set(mine(student), robot());
    assert.equal((await get(ref(student.db, 'rooms/BAT33/meta/open'))).val(), true);
    for (const path of ['rooms', 'rooms/BAT33', 'rooms/BAT33/meta', 'rooms/BAT33/bots', `rooms/BAT33/bots/${student.uid}_0`]) await denied(get(ref(student.db, path)));
    await denied(set(ref(student.db, 'rooms/BAT33/meta/open'), false));
    await denied(remove(ref(student.db, 'rooms/BAT33')));
  });

  test('a closed or missing room takes no robots', async () => {
    const { board, student, mine } = await room('BAT44');
    await set(mine(student), robot());
    await set(ref(board.db, 'rooms/BAT44/meta/open'), false);
    await denied(set(mine(student), robot({ name: 'Late' })));
    await set(ref(board.db, 'rooms/BAT44/meta/open'), true);
    await set(mine(student), robot({ name: 'Late' }));
    await denied(set(ref(student.db, `rooms/NAPE2/bots/${student.uid}_0`), robot()));
  });

  test('a robot holds only what the builder writes', async () => {
    const { student, mine } = await room('BAT55');
    for (const bad of [{ name: 'x'.repeat(41) }, { drive: 'rocket' }, { parts: '<b>' }, { parts: 'a'.repeat(241) }, { odd: 'x'.repeat(251) }, { student: 'Sam' }]) await denied(set(mine(student), robot(bad)));
  });
});

describe('kickoff link to Claude', () => {
  const http = () => url.replace('ws:', 'http:') + '/kickoff/board';
  const game = (extra = {}) => JSON.stringify({ format: 1, game: 'T', actions: [{ id: 'a' }], scoring: [], match: [], ...extra });
  const call = (code, init = {}) => fetch(http(), { ...init, headers: code ? { authorization: `Bearer ${code}` } : {} });
  async function linked(letter) {
    const code = letter.repeat(32);
    const board = await player('kickoff');
    const now = Date.now();
    const path = `links/${linkId(code)}`;
    await set(ref(board.db, path), { meta: { host: board.uid, createdAt: now, updatedAt: now } });
    return { code, board, path };
  }

  test('a game put in with the code reaches the board, and the room comes back', async () => {
    const { code, board, path } = await linked('A');
    let got = null;
    onValue(ref(board.db, `${path}/game`), (s) => (got = s.val()));
    const put = await (await call(code, { method: 'PUT', body: game() })).json();
    assert.equal(put.ok, true);
    await waitFor(() => got?.text === game());
    await set(ref(board.db, `${path}/room`), { text: 'hello', at: 1 });
    await set(ref(board.db, `${path}/seen`), { at: put.at, ok: true, note: 'in' });
    const read = await (await call(code)).json();
    assert.deepEqual([read.room, read.seen.at, read.online, read.gameAt], ['hello', put.at, true, put.at]);
  });

  test('no code, a wrong code or a disconnected board gets nothing', async () => {
    const { code, board, path } = await linked('B');
    for (const c of [null, 'C'.repeat(32), 'B'.repeat(31), linkId(code)]) {
      assert.equal((await call(c)).status, 404);
      assert.equal((await call(c, { method: 'PUT', body: game() })).status, 404);
    }
    await remove(ref(board.db, path));
    assert.equal((await call(code)).status, 404);
  });

  test('only a game file of a sane size goes in', async () => {
    const { code, board, path } = await linked('D');
    for (const bad of ['', 'nope', '{}', game({ actions: [] })]) assert.equal((await call(code, { method: 'PUT', body: bad })).status, 400);
    assert.equal((await call(code, { method: 'PUT', body: game({ pad: 'x'.repeat(400_000) }) })).status, 413);
    assert.equal((await call(code, { method: 'DELETE' })).status, 405);
    assert.equal((await get(ref(board.db, `${path}/game`))).val(), null);
  });

  test('nobody else can read or change a link, and the board cannot fake a game', async () => {
    const { board, path } = await linked('E');
    const other = await player('kickoff');
    for (const p of ['links', path, `${path}/room`, `${path}/game`]) await denied(get(ref(other.db, p)));
    await denied(set(ref(other.db, `${path}/room`), { text: 'x', at: 1 }));
    await denied(remove(ref(other.db, path)));
    await denied(set(ref(board.db, `${path}/game`), { text: 'x', at: 1 }));
    await denied(set(ref(board.db, `${path}/room`), { text: 'x'.repeat(100_001), at: 1 }));
    await denied(set(ref(other.db, 'links/short'), { meta: { host: other.uid, createdAt: Date.now(), updatedAt: Date.now() } }));
  });
});

describe('server behaviour', () => {
  test('onDisconnect fires when the socket closes', async () => {
    const host = await player('gin-rummy');
    const code = 'XYZ23';
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), { meta: { host: host.uid, hostName: 'H', status: 'waiting', createdAt: now, updatedAt: now } });
    const pres = ref(host.db, `rooms/${code}/presence/${host.uid}`);
    await onDisconnect(pres).update({ online: false, lastSeen: serverTimestamp() });
    await set(pres, { online: true, lastSeen: serverTimestamp() });
    const watcher = await player('gin-rummy');
    // drop the host's socket
    host.client['ws'].close();
    await waitFor(async () => (await get(ref(watcher.db, `rooms/${code}/presence/${host.uid}/online`))).val() === false);
  });

  test('.info/connected reports the socket state', async () => {
    const p = await player('gin-rummy');
    const states = [];
    onValue(ref(p.db, '.info/connected'), (s) => states.push(s.val()));
    await waitFor(() => states.includes(true));
  });

  test('reaper removes rooms idle for a day; data persists across restarts', async () => {
    const host = await player('backgammon');
    const old = Date.now() - 2 * 86_400_000;
    const db = server.dbs.get('backgammon');
    db.writeAsServer([{ segs: ['bgRooms', 'OLD22'], value: { meta: { host: host.uid, status: 'waiting', createdAt: old, updatedAt: old } } }]);
    db.writeAsServer([{ segs: ['bgRooms', 'NEW22'], value: { meta: { host: host.uid, status: 'waiting', createdAt: Date.now(), updatedAt: Date.now() } } }]);
    server.reap();
    assert.equal(db.get(['bgRooms', 'OLD22']), null);
    const reloaded = new Store(join(dir, 'db.sqlite')).load('backgammon');
    assert.ok(reloaded.bgRooms.NEW22);
    assert.equal(reloaded.bgRooms.OLD22, undefined);
  });

  test('prototype keys and illegal paths are rejected', async () => {
    const p = await player('gin-rummy');
    await assert.rejects(set(ref(p.db, 'rooms/__proto__/meta'), { host: p.uid }), /invalid path/);
    await assert.rejects(update(ref(p.db, 'rooms'), { 'constructor/x': 1 }), /invalid path/);
    await assert.rejects(set(ref(p.db, 'rooms/ABC.D'), 1), /invalid path/);
    assert.equal(({}).polluted, undefined);
  });

  test('arrays round-trip the way RTDB returns them', async () => {
    const host = await player('gin-rummy');
    const code = 'ARR22';
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), { meta: { host: host.uid, hostName: 'H', status: 'waiting', createdAt: now, updatedAt: now } });
    await set(ref(host.db, `rooms/${code}/state`), { version: 0, turnUid: host.uid, lastMove: { by: host.uid }, hand: ['a', 'b'], empty: [], none: {} });
    const s = (await get(ref(host.db, `rooms/${code}/state`))).val();
    assert.deepEqual(s.hand, ['a', 'b']);
    assert.equal('empty' in s, false);
    assert.equal('none' in s, false);
  });
});

describe('on your Wi-Fi (nearby rooms)', () => {
  // A second server whose "network" is a query parameter, so one machine can
  // play several houses. The real key comes from networkKey (tested below).
  let srv, base;
  const nets = [];
  before(async () => {
    srv = createRealtimeServer({
      store: new Store(join(dir, 'nearby.sqlite')),
      secret: 'nearby-secret',
      games: [{ name: 'holdem', rules: rules('games/holdem/database.rules.json'), reap: ['rooms'] }],
      netKeyOf: (req) => new URL(req.url, 'http://x').searchParams.get('net'),
    });
    await new Promise((r) => srv.http.listen(0, '127.0.0.1', r));
    base = `ws://127.0.0.1:${srv.http.address().port}/rt`;
  });
  after(() => {
    for (const c of nets) c.close();
    srv.close();
  });
  async function at(net) {
    const rt = initializeRealtime({ database: 'holdem', url: `${base}?net=${net}`, storage: memStorage() });
    nets.push(rt.client);
    const { user } = await signInAnonymously(rt.auth);
    return { ...rt, uid: user.uid };
  }
  async function lobby(host, code) {
    const now = Date.now();
    await set(ref(host.db, `rooms/${code}`), {
      meta: { host: host.uid, status: 'waiting', createdAt: now, updatedAt: now },
      seats: { [host.uid]: `${now}|Host` },
    });
  }

  test('a lobby shows to the same network only, and not to its host', async () => {
    const host = await at('house');
    const sibling = await at('house');
    const stranger = await at('elsewhere');
    await lobby(host, 'NB2AA');
    await announceNearbyRoom(host.db, { code: 'NB2AA', name: 'Mom', players: 1 });
    assert.deepEqual(await listNearbyRooms(sibling.db), [{ code: 'NB2AA', name: 'Mom', players: 1 }]);
    assert.deepEqual(await listNearbyRooms(stranger.db), []);
    assert.deepEqual(await listNearbyRooms(host.db), []);
  });

  test('withdrawn or disconnected lobbies disappear; unknown rooms are refused', async () => {
    const host = await at('flat');
    const sibling = await at('flat');
    await lobby(host, 'NB3BB');
    await announceNearbyRoom(host.db, { code: 'NB3BB', name: 'Dad', players: 2 });
    assert.equal((await listNearbyRooms(sibling.db)).length, 1);
    await announceNearbyRoom(host.db, null);
    assert.deepEqual(await listNearbyRooms(sibling.db), []);
    await assert.rejects(announceNearbyRoom(host.db, { code: 'NOPE9', name: 'x', players: 1 }));
    await announceNearbyRoom(host.db, { code: 'NB3BB', name: 'Dad', players: 2 });
    host.client.close();
    await waitFor(async () => (await listNearbyRooms(sibling.db)).length === 0);
  });

  test('networkKey: forwarded address only from loopback; IPv6 by /64', () => {
    const req = (peer, xff) => ({ socket: { remoteAddress: peer }, headers: xff ? { 'x-forwarded-for': xff } : {} });
    assert.equal(networkKey(req('127.0.0.1', '203.0.113.9, 10.0.0.1')), '4:203.0.113.9');
    assert.equal(networkKey(req('198.51.100.2', '203.0.113.9')), '4:198.51.100.2');
    assert.equal(networkKey(req('::1', '2001:db8:abcd:12::5')), networkKey(req('::1', '2001:db8:abcd:12:9:8:7:6')));
    assert.notEqual(networkKey(req('::1', '2001:db8:abcd:12::5')), networkKey(req('::1', '2001:db8:abcd:13::5')));
    assert.equal(networkKey(req('::ffff:198.51.100.2')), '4:198.51.100.2');
  });
});
