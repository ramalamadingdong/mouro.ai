// Homes for sale near the car, for Town Trivia (site/games/road-trip/).
//
//   GET /rt/homes?cell=39.5,-105.5&size=0.5&spend=1      (header X-Road-Trip: 1)
//
// The page sends a square of the map the car is in, never its position. This
// asks RentCast for the homes for sale in that square, keeps the answer for
// 90 days, and sends it back together with any neighbouring squares of the
// same size it already has.
//
// Squares start half a degree across (about 35 miles). RentCast returns at
// most 500 homes a call, and in a busy area that is an uneven sample that can
// miss the town the car is in. So an answer that hit the limit is marked
// `more`, and the page may then ask for the quarter-degree square inside it,
// and once more for the eighth-degree one (about 8 miles), where any 500
// homes are near enough. A smaller square is only looked up when its parent
// said `more`, so empty country never costs more than one call.
//
// MONEY: RentCast's free plan is 50 requests a month, and it bills every
// request over that automatically. So the budget is enforced here, and it
// fails closed:
//   - at most MAX_CALLS requests in any ROLLING 31 days. A billing month is
//     never longer than 31 days, so no billing month can hold more, whenever
//     RentCast's month happens to start;
//   - a call is written to the ledger BEFORE it is sent, and counts whether or
//     not it succeeds;
//   - one call at a time; a square that failed isn't tried again for 6 hours;
//   - `spend=0` (the demo drive) never calls RentCast;
//   - an unreadable ledger, or a missing one beside existing answers, counts
//     as a full budget.
// Raise MAX_CALLS only together with the RentCast plan.
//
// PRIVACY: an answer only ever says the MONTH it was looked up, never the
// day: anyone can ask for any square, and the day a square first appeared
// would say when somebody was there. A square is not a position (the smallest is about 8 by 7 miles,
// and only in busy areas), and nothing here records who asked.
// The log line says how many calls are used, not where. See CLAUDE.md, "No
// user may ever see another user's location".

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { Resolver, lookup as systemLookup } from 'node:dns';
import https from 'node:https';
import { join } from 'node:path';

export const MAX_CALLS = 45;
export const WINDOW_MS = 31 * 864e5;
export const FRESH_MS = 90 * 864e5;
const RETRY_MS = 6 * 36e5;
export const SIZES = [0.5, 0.25, 0.125];
const LIMIT = 500;
const TYPES = { 'Single Family': 'singleFamily', Condo: 'condo', Townhouse: 'townhome', Manufactured: 'manufactured', 'Multi-Family': 'multiFamily', Apartment: 'apartment' };

/** ("39.5,-105.5", "0.5") → [39.5, -105.5, 0.5], or null unless it is a US square on that grid. */
export function parseCell(text, sizeText = '0.5') {
  const size = SIZES.find((s) => String(s) === sizeText);
  const m = /^(-?\d{1,3}(?:\.\d{1,3})?),(-?\d{1,3}(?:\.\d{1,3})?)$/.exec(text ?? '');
  if (!m || !size) return null;
  const lat = +m[1], lng = +m[2];
  const onGrid = (v) => Math.abs(v / size - Math.round(v / size)) < 1e-9;
  return onGrid(lat) && onGrid(lng) && lat >= 18 && lat < 72 && lng >= -170 && lng < -65 ? [lat, lng, size] : null;
}
const cellName = ([lat, lng]) => `${lat.toFixed(3)},${lng.toFixed(3)}`;
/** The square of the next size up that holds this one. */
const parentOf = ([lat, lng, size]) => { const big = size * 2; return [Math.floor(lat / big + 1e-9) * big, Math.floor(lng / big + 1e-9) * big, big]; };

// The VPS's own resolver has failed on rentcast.io while public ones worked,
// so fall back to those.
const publicDns = new Resolver();
publicDns.setServers(['1.1.1.1', '8.8.8.8']);
function lookup(host, options, cb) {
  systemLookup(host, options, (err, address, family) => {
    if (!err) return cb(null, address, family);
    publicDns.resolve4(host, (err2, list) => {
      if (err2 || !list?.length) return cb(err);
      return options?.all ? cb(null, list.map((a) => ({ address: a, family: 4 }))) : cb(null, list[0], 4);
    });
  });
}

/** One GET to RentCast. Resolves with the parsed JSON, rejects on anything else. */
function rentcast(url, key) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'X-Api-Key': key, Accept: 'application/json' }, lookup, timeout: 25000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`RentCast answered ${res.statusCode}`));
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('RentCast timed out')));
    req.on('error', reject);
  });
}

/**
 * @param {{dataDir: string, log?: (...a: any[]) => void, now?: () => number, call?: (url: string, key: string) => Promise<any>}} opts
 */
export function createHomes({ dataDir, log = () => {}, now = Date.now, call = rentcast }) {
  const dir = join(dataDir, 'homes'), cellsDir = join(dir, 'cells');
  mkdirSync(cellsDir, { recursive: true });
  const ledgerFile = join(dir, 'ledger.json'), keyFile = join(dataDir, 'rentcast-key');
  const save = (file, value) => { writeFileSync(`${file}.tmp`, JSON.stringify(value)); renameSync(`${file}.tmp`, file); };

  // The ledger: when each RentCast call was made. `closed` means it can't be trusted.
  let ledger = [], closed = false;
  try {
    if (existsSync(ledgerFile)) {
      ledger = JSON.parse(readFileSync(ledgerFile, 'utf8'));
      if (!Array.isArray(ledger) || ledger.some((t) => typeof t !== 'number')) throw new Error('not a list of times');
    } else {
      // No ledger but answers on disk: the ledger was lost. Assume the budget
      // was spent when the newest answer was fetched.
      const newest = Math.max(0, ...readdirSync(cellsDir).map((f) => statSync(join(cellsDir, f)).mtimeMs));
      if (newest) { ledger = Array(MAX_CALLS).fill(Math.round(newest)); save(ledgerFile, ledger); }
    }
  } catch (err) {
    closed = true;
    log('homes: ledger unreadable, no RentCast calls until it is fixed:', err.message);
  }
  const used = () => ledger.filter((t) => now() - t < WINDOW_MS).length;

  const failedAt = new Map(); // square → when its last call failed
  let busy = Promise.resolve();

  const file = (cell) => join(cellsDir, `${cell[2]}_${cellName(cell).replace(',', '_')}.json`);
  function cached(cell) {
    try { return JSON.parse(readFileSync(file(cell), 'utf8')); } catch { return null; }
  }

  /** The one place a RentCast call is made. Returns the stored answer or null. */
  async function fetchCell(cell) {
    const name = `${cell[2]}:${cellName(cell)}`;
    let key = '';
    try { key = readFileSync(keyFile, 'utf8').trim(); } catch { /* no key: cache only */ }
    if (!key || closed) return null;
    if (now() - (failedAt.get(name) ?? -Infinity) < RETRY_MS) return null;
    // A smaller square only where the one around it was too busy to be complete.
    if (cell[2] < SIZES[0] && !cached(parentOf(cell))?.more) return null;
    if (used() >= MAX_CALLS) return null;
    // Count it first, on disk, so nothing that goes wrong afterwards can lose it.
    ledger = [...ledger.filter((t) => now() - t < WINDOW_MS), now()];
    try { save(ledgerFile, ledger); } catch (err) { closed = true; log('homes: could not write the ledger, stopping calls:', err.message); return null; }
    const size = cell[2], lat = cell[0] + size / 2, lng = cell[1] + size / 2;
    // Far enough to reach the corners of the square, in miles.
    const radius = Math.ceil(Math.hypot(size / 2 * 69.2, size / 2 * 69.2 * Math.cos(lat * Math.PI / 180))) + 1;
    const url = `https://api.rentcast.io/v1/listings/sale?${new URLSearchParams({ latitude: lat.toFixed(4), longitude: lng.toFixed(4), radius: String(radius), status: 'Active', limit: String(LIMIT) })}`;
    try {
      const list = await call(url, key);
      if (!Array.isArray(list)) throw new Error('unexpected answer');
      const homes = list
        .filter((h) => TYPES[h.propertyType] && h.price > 0 && Number.isFinite(h.latitude) && Number.isFinite(h.longitude) && h.addressLine1)
        .map((h) => [+h.latitude.toFixed(5), +h.longitude.toFixed(5), Math.round(h.price), h.bedrooms ?? null, h.bathrooms ?? null, h.squareFootage ?? null,
          TYPES[h.propertyType], String(h.addressLine1), String(h.zipCode ?? ''), String(h.city ?? ''), String(h.state ?? '')]);
      // At the limit, RentCast had more than it sent: a smaller square is worth asking for.
      const more = list.length >= LIMIT && size > SIZES.at(-1);
      const answer = { cell: cellName(cell), size, asOf: new Date(now()).toISOString().slice(0, 10), at: now(), more, homes };
      save(file(cell), answer);
      log(`homes: 1 RentCast call, ${homes.length} homes kept, ${used()} of ${MAX_CALLS} used in the last 31 days`);
      return answer;
    } catch (err) {
      failedAt.set(name, now());
      log(`homes: RentCast call failed (${err.message}), ${used()} of ${MAX_CALLS} used in the last 31 days`);
      return null;
    }
  }

  /** The square asked for (fetched if allowed and needed) and its neighbours already on disk. */
  async function lookupCell(cell, spend) {
    let mine = cached(cell);
    if (spend && (!mine || now() - mine.at > FRESH_MS)) {
      // One call at a time, and look again once it's our turn: the answer may have arrived.
      const turn = busy.then(async () => {
        const again = cached(cell);
        if (again && now() - again.at <= FRESH_MS) return again;
        return (await fetchCell(cell)) ?? again;
      });
      busy = turn.catch(() => {});
      mine = await turn;
    }
    const cells = mine ? [mine] : [];
    const size = cell[2];
    for (const dLat of [-size, 0, size]) for (const dLng of [-size, 0, size]) {
      if (!dLat && !dLng) continue;
      const near = cached([cell[0] + dLat, cell[1] + dLng, size]);
      if (near) cells.push(near);
    }
    return { cols: ['lat', 'lng', 'price', 'beds', 'baths', 'sqft', 'type', 'address', 'zip', 'city', 'state'], cells: cells.map(({ cell: c, size: s, at, more, homes }) => ({ cell: c, size: s, asOf: new Date(at).toISOString().slice(0, 7), more: !!more, homes })) };
  }

  return {
    used,
    lookupCell,
    /** Answers /rt/homes. */
    async handle(req, res) {
      const url = new URL(req.url, 'http://x');
      const cell = parseCell(url.searchParams.get('cell'), url.searchParams.get('size') ?? '0.5');
      // The header keeps stray crawlers from spending the budget.
      if (req.method !== 'GET' || !cell || req.headers['x-road-trip'] !== '1') {
        res.writeHead(400, { 'content-type': 'text/plain' }).end('bad request');
        return;
      }
      try {
        const body = JSON.stringify(await lookupCell(cell, url.searchParams.get('spend') === '1'));
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(body);
      } catch {
        res.writeHead(500, { 'content-type': 'text/plain' }).end('error');
      }
    },
  };
}
