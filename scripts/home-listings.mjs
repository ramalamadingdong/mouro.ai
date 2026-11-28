#!/usr/bin/env node
// Home Price Guess (site/games/road-trip/homes/): turn a folder of saved
// Zillow for-sale searches into the listings file the game uses to show
// "Homes for sale near you" — every home with its position, so the page can
// pick the ones nearest the car without sending the position anywhere.
//
//   node scripts/home-listings.mjs <folder of search results> [YYYY-MM-DD]
//
// Each input file is one search result as JSON ({results: [{result: {...}}],
// resultCounts}), one town (or a few small neighbours) per file, saved from Zillow's property search (in my
// case, the Zillow connector in a Claude session). The raw files are not
// committed. Output columns are listed in the file itself ("cols").
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [dir, asOf = new Date().toISOString().slice(0, 10)] = process.argv.slice(2);
if (!dir) { console.error('Usage: node scripts/home-listings.mjs <folder> [YYYY-MM-DD]'); process.exit(1); }
const out = resolve(import.meta.dirname, '..', 'site/games/road-trip/homes/data/listings.json');

const HOMES = new Set(['singleFamily', 'townhome', 'condo', 'manufactured', 'multiFamily', 'apartment']);
const PREFIX = 'https://www.zillow.com/homedetails/';
const towns = {};      // "Boulder, CO" -> homes for sale there on Zillow that day
const byId = new Map(); // a home can turn up in two towns' searches: keep one

for (const file of readdirSync(dir).filter((f) => /\.(json|txt)$/.test(f)).sort()) {
  const data = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  const all = (data.results || []).map((r) => r.result || r).filter(Boolean);
  const count = {};
  for (const h of all) { const c = h.formattedAddress?.city; if (c) count[c] = (count[c] || 0) + 1; }
  const town = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!town) continue;
  const st = all.find((h) => h.formattedAddress?.stateOrProvince)?.formattedAddress.stateOrProvince || 'CO';
  // A search over several small towns at once: its count isn't one town's.
  if (count[town] >= all.length * 0.85) towns[`${town}, ${st}`] = data.resultCounts?.totalMatchingCount ?? count[town];
  for (const h of all) {
    const ll = h.geoRegion?.latLong, a = h.formattedAddress;
    if (!ll || h.geoRegion.isBadGeocode || !a?.line1 || !HOMES.has(h.homeType) || !(h.price?.filteredPrice > 0)) continue;
    const url = new URL(h.homeDetailsPageUrl); url.search = '';
    if (!url.href.startsWith(PREFIX)) continue;
    const id = url.pathname.match(/(\d+)_zpid/)?.[1] || url.pathname;
    byId.set(id, {
      lat: +ll.latitude.toFixed(5), lng: +ll.longitude.toFixed(5), p: h.price.filteredPrice,
      bd: h.bedroomCount ?? null, ba: h.bathroomCount ?? null, sf: h.livingAreaSquareFeet ?? null,
      t: h.homeType, a: a.line1, z: a.postalCode || '', c: a.city || town, u: url.href.slice(PREFIX.length),
    });
  }
}

// Drop asking prices far below a town's middle: mostly parking spaces, mobile
// homes on rented lots and mistyped listings.
const homes = [...byId.values()];
const byCity = {};
for (const h of homes) (byCity[h.c] ??= []).push(h.p);
const floor = {};
for (const [c, list] of Object.entries(byCity)) {
  list.sort((x, y) => x - y);
  floor[c] = list.length >= 9 ? list[Math.floor(list.length / 2)] * 0.15 : 0;
}
const kept = homes.filter((h) => h.p >= floor[h.c]).sort((x, y) => x.c.localeCompare(y.c) || x.p - y.p);

const cols = ['lat', 'lng', 'price', 'beds', 'baths', 'sqft', 'type', 'address', 'zip', 'city', 'url'];
writeFileSync(out, JSON.stringify({
  asOf, source: 'Zillow for-sale listings', urlPrefix: PREFIX, towns, cols,
  homes: kept.map((h) => [h.lat, h.lng, h.p, h.bd, h.ba, h.sf, h.t, h.a, h.z, h.c, h.u]),
}) + '\n');
console.log(`Wrote ${kept.length} homes (${homes.length - kept.length} dropped) from ${Object.keys(towns).length} town searches.`);
