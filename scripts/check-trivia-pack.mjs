#!/usr/bin/env node
// Town Trivia's hand-written questions (site/games/road-trip/trivia/pack.json):
// check the file's shape, and that the words each question lists under
// "check" really appear in the Wikipedia article it names.
//
//   node scripts/check-trivia-pack.mjs            # shape + Wikipedia
//   node scripts/check-trivia-pack.mjs --offline  # shape only (what CI could run)
//
// The Wikipedia check is a guard against misremembered facts, not proof: it
// only says the article mentions those words. Read the article for anything
// it flags. One request a second, so it takes a minute or two.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const file = resolve(import.meta.dirname, '..', 'site/games/road-trip/trivia/pack.json');
const pack = JSON.parse(readFileSync(file, 'utf8'));
const offline = process.argv.includes('--offline');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
let bad = 0, count = 0;
const fail = (where, why) => { bad++; console.log(`✗ ${where}: ${why}`); };

const articles = {};
async function article(title) {
  if (articles[title] !== undefined) return articles[title];
  const url = `https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', prop: 'extracts', explaintext: '1', redirects: '1', titles: title, format: 'json', formatversion: '2' })}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'mouro.ai road trip trivia fact check (https://mouro.ai)' } });
    if (res.status === 429) { await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); continue; }
    const page = (await res.json()).query?.pages?.[0];
    await new Promise((r) => setTimeout(r, 1100));
    return (articles[title] = page?.missing ? null : (page?.extract || '').toLowerCase().replace(/[’‘]/g, "'"));
  }
  return (articles[title] = null);
}

for (const [town, list] of Object.entries(pack.towns)) {
  if (!/^[A-Z][A-Za-z .'-]+, [A-Z]{2}$/.test(town)) fail(town, 'key must look like "Town, ST"');
  if (only.length && !only.some((o) => town.startsWith(o))) continue;
  for (const [i, q] of list.entries()) {
    count++;
    const where = `${town} #${i + 1}`;
    if (!q.q || !q.after || !q.wiki) fail(where, 'needs q, after and wiki');
    if (!Array.isArray(q.a) || q.a.length !== 4 || new Set(q.a).size !== 4) fail(where, 'needs four different answers');
    if (!Array.isArray(q.check) || !q.check.length) fail(where, 'needs check words');
    if (offline) continue;
    const text = await article(q.wiki);
    if (text == null) { fail(where, `no Wikipedia article called "${q.wiki}"`); continue; }
    const missing = q.check.filter((w) => !text.includes(w.toLowerCase().replace(/[’‘]/g, "'")));
    if (missing.length) fail(where, `"${q.wiki}" doesn't mention: ${missing.join(', ')}`);
  }
}
console.log(`${count} questions in ${Object.keys(pack.towns).length} towns, ${bad} problem${bad === 1 ? '' : 's'}${offline ? ' (shape only)' : ''}.`);
process.exit(bad ? 1 : 0);
