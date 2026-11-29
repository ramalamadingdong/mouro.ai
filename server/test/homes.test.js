// The homes-for-sale lookup (src/homes.js) and, above all, its budget: it
// must never make more RentCast calls than the free plan allows. RentCast is
// faked here; no test makes a real request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHomes, parseCell, FRESH_MS, MAX_CALLS, SIZES, WINDOW_MS } from '../src/homes.js';

const listing = (i) => ({
  addressLine1: `${i} Main St`, city: 'Testville', state: 'CO', zipCode: '80000', latitude: 39.7 + i / 1000, longitude: -105.2,
  propertyType: 'Single Family', bedrooms: 3, bathrooms: 2, squareFootage: 1500, price: 400000 + i,
});

function setup({ key = 'test-key', fail = false, busy = false } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'homes-'));
  if (key) writeFileSync(join(dataDir, 'rentcast-key'), `${key}\n`);
  const state = { now: Date.UTC(2026, 0, 1), calls: [], fail, busy };
  const make = () => createHomes({
    dataDir, now: () => state.now,
    call: async (url, k) => {
      state.calls.push({ url, key: k });
      if (state.fail) throw new Error('boom');
      // A busy area: RentCast sends its limit of 500.
      if (state.busy) return Array.from({ length: 500 }, (_, i) => listing(i));
      return [listing(1), listing(2), { ...listing(3), propertyType: 'Land' }, { ...listing(4), price: 0 }];
    },
  });
  return { dataDir, state, make, homes: make(), done: () => rmSync(dataDir, { recursive: true, force: true }) };
}
// Squares far apart, so none is another's neighbour.
const square = (i) => [20 + (i % 50), -160 + 2 * Math.floor(i / 50), 0.5];

test('parseCell accepts only US squares on the three grids', () => {
  assert.deepEqual(parseCell('39.5,-105.5'), [39.5, -105.5, 0.5]);
  assert.deepEqual(parseCell('40.000,-105.000', '0.5'), [40, -105, 0.5]);
  assert.deepEqual(parseCell('39.75,-105.25', '0.25'), [39.75, -105.25, 0.25]);
  assert.deepEqual(parseCell('39.875,-105.375', '0.125'), [39.875, -105.375, 0.125]);
  for (const bad of ['39.57,-105.5', '39.75,-105.5', '48.5,2.0', '0.0,0.0', '', null, '39.5,-105.5;x', 'a,b']) assert.equal(parseCell(bad), null, String(bad));
  assert.equal(parseCell('39.875,-105.375', '0.25'), null, 'not on the quarter-degree grid');
  assert.equal(parseCell('39.5,-105.5', '0.0625'), null, 'no smaller squares than an eighth of a degree');
  assert.equal(parseCell('39.5,-105.5', '5'), null);
});

test('a lookup calls RentCast once, keeps the homes, and then answers from disk', async () => {
  const t = setup();
  try {
    const first = await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.equal(t.state.calls.length, 1);
    assert.equal(t.state.calls[0].key, 'test-key');
    assert.match(t.state.calls[0].url, /latitude=39\.7500&longitude=-105\.2500&radius=\d+&status=Active&limit=500/);
    assert.equal(first.cells.length, 1);
    assert.equal(first.cells[0].homes.length, 2, 'land and price-less listings are dropped');
    assert.equal(first.cells[0].asOf, '2026-01', 'the month it was looked up, never the day');
    assert.ok(!JSON.stringify(first).includes('2026-01-01') && !('at' in first.cells[0]));
    assert.deepEqual(first.cells[0].homes[0].slice(6), ['singleFamily', '1 Main St', '80000', 'Testville', 'CO']);
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    await t.make().lookupCell([39.5, -105.5, 0.5], true); // after a restart, too
    assert.equal(t.state.calls.length, 1, 'no second call for a square we have');
  } finally { t.done(); }
});

test('never more than MAX_CALLS in any 31 days, and the free plan allows 50', async () => {
  const t = setup();
  try {
    assert.ok(MAX_CALLS < 50);
    for (let i = 0; i < MAX_CALLS + 30; i++) await t.homes.lookupCell(square(i), true);
    assert.equal(t.state.calls.length, MAX_CALLS);
    assert.equal(t.homes.used(), MAX_CALLS);
    // A restart doesn't reset it.
    const again = t.make();
    await again.lookupCell(square(900), true);
    assert.equal(t.state.calls.length, MAX_CALLS);
    // Nor does almost a month.
    t.state.now += WINDOW_MS - 1000;
    await again.lookupCell(square(901), true);
    assert.equal(t.state.calls.length, MAX_CALLS);
    // Once the window has passed, calls are allowed again, and capped again.
    t.state.now += 2000;
    for (let i = 0; i < MAX_CALLS + 30; i++) await again.lookupCell(square(1000 + i), true);
    assert.equal(t.state.calls.length, 2 * MAX_CALLS);
  } finally { t.done(); }
});

test('calls made at the same moment are still counted one by one', async () => {
  const t = setup();
  try {
    await Promise.all(Array.from({ length: MAX_CALLS + 20 }, (_, i) => t.homes.lookupCell(square(i), true)));
    assert.equal(t.state.calls.length, MAX_CALLS);
    // The same square asked for many times at once costs one call.
    const u = setup();
    await Promise.all(Array.from({ length: 10 }, () => u.homes.lookupCell([39.5, -105.5, 0.5], true)));
    assert.equal(u.state.calls.length, 1);
    u.done();
  } finally { t.done(); }
});

test('spend=0 (the demo drive) never calls RentCast', async () => {
  const t = setup();
  try {
    const none = await t.homes.lookupCell([39.5, -105.5, 0.5], false);
    assert.equal(t.state.calls.length, 0);
    assert.deepEqual(none.cells, []);
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    const some = await t.homes.lookupCell([39.5, -105.5, 0.5], false);
    assert.equal(t.state.calls.length, 1);
    assert.equal(some.cells.length, 1);
  } finally { t.done(); }
});

test('a failed call still counts, and that square waits six hours', async () => {
  const t = setup({ fail: true });
  try {
    const got = await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.deepEqual(got.cells, []);
    assert.equal(t.homes.used(), 1);
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.equal(t.state.calls.length, 1, 'no retry straight away');
    t.state.now += 7 * 36e5; t.state.fail = false;
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.equal(t.state.calls.length, 2);
  } finally { t.done(); }
});

test('no key file: nothing is called', async () => {
  const t = setup({ key: '' });
  try {
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.equal(t.state.calls.length, 0);
  } finally { t.done(); }
});

test('a broken or lost ledger stops calls instead of resetting the count', async () => {
  const t = setup();
  try {
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    writeFileSync(join(t.dataDir, 'homes/ledger.json'), 'not json');
    await t.make().lookupCell(square(1), true);
    assert.equal(t.state.calls.length, 1, 'unreadable ledger: closed');
    rmSync(join(t.dataDir, 'homes/ledger.json'));
    const lost = t.make();
    assert.equal(lost.used(), MAX_CALLS, 'ledger gone but answers on disk: treated as spent');
    await lost.lookupCell(square(2), true);
    assert.equal(t.state.calls.length, 1);
  } finally { t.done(); }
});

test('an old answer is refreshed after 90 days, and kept if the refresh cannot happen', async () => {
  const t = setup();
  try {
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    t.state.now += FRESH_MS + 1000;
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.equal(t.state.calls.length, 2);
    t.state.now += FRESH_MS + 1000; t.state.fail = true;
    const stale = await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.equal(stale.cells.length, 1, 'the old homes are still served');
  } finally { t.done(); }
});

test('neighbouring squares already on disk come along for free', async () => {
  const t = setup();
  try {
    await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    await t.homes.lookupCell([40.0, -105.5, 0.5], true);
    const both = await t.homes.lookupCell([40.0, -105.5, 0.5], false);
    assert.deepEqual(both.cells.map((c) => c.cell), ['40.000,-105.500', '39.500,-105.500']);
    assert.equal(t.state.calls.length, 2);
  } finally { t.done(); }
});

test('a smaller square is looked up only inside a square that was too busy', async () => {
  const quiet = setup();
  try {
    const big = await quiet.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.equal(big.cells[0].more, false);
    await quiet.homes.lookupCell([39.75, -105.25, 0.25], true);
    assert.equal(quiet.state.calls.length, 1, 'quiet country: the small square costs nothing');
    await setup().homes.lookupCell([39.75, -105.25, 0.25], true).then((r) => assert.deepEqual(r.cells, []));
  } finally { quiet.done(); }
  const t = setup({ busy: true });
  try {
    const big = await t.homes.lookupCell([39.5, -105.5, 0.5], true);
    assert.equal(big.cells[0].more, true, '500 came back: there are more');
    const mid = await t.homes.lookupCell([39.75, -105.25, 0.25], true);
    assert.equal(t.state.calls.length, 2);
    assert.match(t.state.calls[1].url, /latitude=39\.8750&longitude=-105\.1250&radius=1[0-3]&/);
    assert.equal(mid.cells[0].more, true);
    const small = await t.homes.lookupCell([39.875, -105.125, 0.125], true);
    assert.equal(t.state.calls.length, 3);
    assert.match(t.state.calls[2].url, /radius=[6-8]&/);
    assert.equal(small.cells[0].more, false, 'the smallest square never asks for more');
    assert.equal(SIZES.at(-1), 0.125);
    // A small square whose parent was never looked up is not a way round the rule.
    await t.homes.lookupCell([41.125, -100.125, 0.125], true);
    assert.equal(t.state.calls.length, 3);
  } finally { t.done(); }
});

test('the endpoint wants the header and a valid square, and never shows the key', async () => {
  const t = setup();
  const http = createServer((req, res) => t.homes.handle(req, res));
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${http.address().port}`;
  try {
    assert.equal((await fetch(`${base}/rt/homes?cell=39.5,-105.5&spend=1`)).status, 400, 'no header');
    assert.equal((await fetch(`${base}/rt/homes?cell=1,2&spend=1`, { headers: { 'X-Road-Trip': '1' } })).status, 400, 'bad square');
    assert.equal((await fetch(`${base}/rt/homes?cell=39.5,-105.5&spend=1`, { method: 'POST', headers: { 'X-Road-Trip': '1' } })).status, 400, 'not a GET');
    assert.equal(t.state.calls.length, 0);
    const res = await fetch(`${base}/rt/homes?cell=39.5,-105.5&spend=1`, { headers: { 'X-Road-Trip': '1' } });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.equal(JSON.parse(text).cells[0].homes.length, 2);
    assert.equal((await fetch(`${base}/rt/homes?cell=39.75,-105.25&size=0.25&spend=0`, { headers: { 'X-Road-Trip': '1' } })).status, 200);
    assert.equal((await fetch(`${base}/rt/homes?cell=39.75,-105.25&size=0.3&spend=0`, { headers: { 'X-Road-Trip': '1' } })).status, 400);
    assert.ok(!text.includes('test-key'));
    assert.ok(!readFileSync(join(t.dataDir, 'homes/cells/0.5_39.500_-105.500.json'), 'utf8').includes('test-key'));
  } finally { http.close(); t.done(); }
});
