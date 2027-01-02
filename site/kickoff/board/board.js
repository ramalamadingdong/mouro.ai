const $ = (id) => document.getElementById(id);
const clone = (v) => JSON.parse(JSON.stringify(v));
const uid = () => Math.random().toString(36).slice(2, 9);
/** On a claude.ai link the page sits in a frame, where printing isn't possible. */
const framed = window.self !== window.top;

// --- The day ------------------------------------------------------------------------------------------------------

const COLUMNS = { must: "Must", nice: "Nice to have", wont: "Won't" };
const node = () => nodes().find((n) => n.id === (S.aim.node ?? "root")) ?? { id: "root", text: "How do we win?" };
/** `add` takes what the typist typed. Returning false leaves it in the box. */
const STEPS = [
  { name: "Countdown", mins: 5, ask: () => "Watch for everything a robot could do, not just how it scores." },
  { name: "The game", mins: 5, ask: () => S.game?.pitch ?? "" },
  { name: "What can a robot do?", mins: 2, ask: () => (S.ideas.length ? `Say what, not how. You have ${S.ideas.length}${S.game ? `, the AI has ${S.game.actions.length}` : " so far"}.` : "Say what, not how. Two quiet minutes with a pen first."), hint: () => "What could a robot do?", add: addIdea },
  { name: "How would a robot do that?", mins: 5, ask: () => "Pick one, then say how a robot could do it. Weird is welcome.", hint: () => (S.ideas.length ? `How could it do this? ${aimed()?.text ?? ""}` : ""), add: (t) => change(() => { const to = aimed(); S.aim.how = to.id; to.hows.push((last = lineOf(t))); draw(last, working); }) },
  { name: "You vs. the AI", mins: 2, ask: () => "The AI read the whole manual. Find out what you beat it to, and catch what it got wrong.", hint: () => (!S.game ? "" : focused() ? "Is this card wrong? What it should say, and the rule number" : allUp() ? "What did the AI miss?" : ""),
    add: (t) => { if (focused()) return change(() => S.challenges.push((last = { card: S.focus, text: cap(t), right: null }))); const has = best(t, S.game.actions); if (has) { note(`The AI has that one: ${has.name}`); return false; } addIdea(t); } },
  { name: "Strategy map", mins: 10, ask: () => "Tap one to add to it. Tap it again to mark it: must, nice to have, won't.", hint: () => `Add to: ${node().text}`, add: (t) => change(() => S.map.added.push((last = { ...lineOf(t), to: node().id }))) },
  { name: "Play it out", mins: 5, ask: () => "Drag the robots where they go. Draw a line from a robot, then press Go to see it drive." },
  { name: "Chair game", mins: 3, ask: () => "You're the robots. You can only do what's on your card. Notice what slows you down.", hint: () => "What slowed you down?", add: (t) => change(() => S.lessons.push((last = lineOf(t)))) },
  { name: "Build robots", mins: 20, ask: () => `Everybody builds one. No numbers, no limits, just your idea.${S.bots.length ? ` ${S.bots.length} so far.` : ""}`, hint: () => "A robot code, or a name to start a new one", add: addBots },
  { name: "Group them", mins: 10, ask: () => (S.picked?.length ? "Now tap the group it belongs in." : "Which ones are really the same robot? Tap robots, then tap a group.") },
  { name: "Trade-offs", mins: 15, ask: () => "This is everybody's robot at once. Every part has to work in the same match. What would you cut?" },
  { name: "Alliance picks", mins: 2, ask: () => "You're a captain. Go stand next to the robot you'd want on your side." },
  { name: "One strategy", mins: 5, ask: () => "One plan, everybody on it, mentors too. Hands up, zero to five. A 3 means you can live with it.", hint: () => (S.strategy.locked ? "" : "The plan, in one sentence"), add: (t) => change(() => (S.strategy.plan = cap(t))) },
  { name: "Sign the articles", mins: 5, ask: () => "Buccaneers signed the ship's articles before they sailed. Write ours, then everybody signs.", hint: () => "A line we'd all sign", add: (t) => change(() => S.articles.push((last = lineOf(t)))) },
];
function addIdea(t) { change(() => { S.ideas.push((last = { ...lineOf(t), hows: [] })); newest = last.id; draw(last, doing); }); }
const crew = (name = "") => ({ id: uid(), robot: { name, drive: "tank", parts: [], picks: 0 } });
const fresh = () => ({
  name: "BIOCORE", revealAt: Date.UTC(2027, 0, 9, 17), step: 0, timerEnd: 0, aim: {},
  ideas: [], flipped: [], focus: null, challenges: [], runs: [], lessons: [],
  bots: [], crews: [], room: null, gone: [],
  articles: [], strategy: { plan: "", votes: [0, 0, 0, 0, 0, 0], locked: false }, map: { added: [], to: {}, marks: {} }, field: { bots: null, lines: [] }, draw: false,
  game: null, at: {},
});
let S = fresh();

// --- Saving: in this browser always, and on the link when there is one ---------------------------------------------------

const KEY = "kickoff-board-4";
/** What's saved together. Each is one document on the link, so a second person's changes land beside yours, not on top. */
const SLICES = { day: ["name", "revealAt", "step", "timerEnd", "aim"], wall: ["ideas"], reveal: ["flipped", "focus", "challenges"], play: ["runs", "lessons", "field"], robots: ["bots", "crews", "gone"], plan: ["articles", "strategy", "map"] };
const NAMES = Object.keys(SLICES);
const cut = (k) => Object.fromEntries(SLICES[k].map((f) => [f, S[f]]));
/** The same text for the same content, whatever order the fields come in. */
const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));
const seen = {}, sentAt = {}, ready = {}, busy = {}, soon = {};
let db = null, warned = false;

function keep() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
function save() {
  clearTimeout(soon.room); soon.room = setTimeout(tellClaude, 2000); if (linked) linkSay();
  for (const k of NAMES) { const now = canon(cut(k)); if (now !== seen[k]) { seen[k] = now; S.at[k] = Math.max(Date.now(), (S.at[k] ?? 0) + 1); push(k); } }
  keep();
}
const push = (k) => { clearTimeout(soon[k]); soon[k] = setTimeout(() => send(k), 300); };
async function send(k, again = true) {
  // Never before the link has answered once: what's there may be newer than what this browser remembers.
  if (!db || !ready[k] || !S.at[k] || sentAt[k] === S.at[k]) return;
  if (busy[k]) return push(k);
  busy[k] = true;
  const at = S.at[k];
  try { await db.doc(`kickoff/${k}`).set({ ...clone(cut(k)), at }); sentAt[k] = at; warned = false; }
  catch { if (again) setTimeout(() => send(k, false), 2000); else if (!warned) { warned = true; note("Not saved to the link just now. This laptop still has everything."); } }
  busy[k] = false;
}
/** Claude draws what the board has no picture for. Only on the link, and only once somebody turns it on in the Menu. */
let sample = null; const drawings = {}, wanted = [], sketching = new Set(); let drawing = 0;
function draw(i, known) { if (!S.draw || !sample || known(i.text) || drawings[i.id] || sketching.has(i.id)) return; sketching.add(i.id); wanted.push(i); nextDrawing(); }
function drawAll() { for (const i of S.ideas) { draw(i, doing); for (const h of i.hows) draw(h, working); } render(); }
async function nextDrawing() {
  if (drawing >= 2 || !wanted.length) return; const i = wanted.shift(); drawing++; const p = S.game?.piece;
  try {
    const { text } = await sample(`Draw one robot idea from a high school robotics brainstorm as a small looping cartoon, seen from the side.\nThe idea: ${JSON.stringify(i.text)}\n${S.game ? `The game: ${S.game.pitch}\n` : ""}Answer with one SVG and nothing else, starting <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100">.\n- The floor is a line at y=90 in #46527a. The robot is about 50 wide and stands on it: a #3a72ee bumper at the bottom, two #f1f4fb wheels, a #98a4be frame, and the clever part in #e9b92f. Game pieces are ${p ? `${p.color} ${p.shape}s` : "#f4c430 balls"}. The other team is #d8402f.\n- Make the idea obvious at a glance: big, simple, a little exaggerated, 25 shapes at most.\n- Animate it with SMIL (animateTransform, animateMotion, animate), looping every 2 to 3 seconds.\n- Clear background. No text, scripts, styles, links or images.`);
    const svg = text.match(/<svg[\s\S]*<\/svg>/)?.[0]; if (svg && svg.length < 16000) { drawings[i.id] = svg; db?.doc(`pics/${i.id}`).set({ svg }).catch(() => {}); }
  } catch (e) { if (e?.code === "not_granted") { change(() => (S.draw = false)); note("Drawing is off: Claude wasn't allowed to."); } else if (e?.code === "rate_limited") { wanted.length = 0; sketching.clear(); note("Claude needs a break from drawing. The other pictures still work."); } }
  drawing--; sketching.delete(i.id); render(); nextDrawing();
}
/** The whole day as text in kickoff/room, so Claude can read it without anyone copying it over. */
let told = "";
async function tellClaude() { const text = roomText(); if (!db || !ready.wall || text === told) return; told = text; await db.doc("kickoff/room").set({ text }).catch(() => (told = "")); }
/** Robots saved by an older board had one design a group and nothing from the students. */
function tidy() { S.bots ||= []; S.gone ||= []; S.crews = S.crews.filter((c) => c.id || c.robot.name || c.robot.parts.length); for (const c of S.crews) { c.id ||= uid(); for (const p of c.robot.parts) p.part ||= p.kind && p.kind in PARTS ? p.kind : `x:${p.how || p.does || "Part"}`; } }
function take(k, data) {
  for (const f of SLICES[k]) if (f in data) S[f] = clone(data[f]);
  if (k === "robots") tidy();
  S.at[k] = sentAt[k] = data.at; seen[k] = canon(cut(k)); past.length = 0; if (k === "play") staged = ""; keep(); render();
}
async function connect() {
  if (!window.claude?.use) return;
  // Hands off until the link has answered, so nobody types over a newer board. Four seconds at most.
  const free = () => (document.body.inert = false);
  document.body.inert = true; setTimeout(free, 4000);
  window.claude.use("sample").then((s) => { sample = s; }, () => {});
  db = await window.claude.use("db").catch(() => null);
  if (!db) return free();
  const late = setTimeout(() => note("Can't reach the saved board yet. Keep going, this laptop has everything."), 10_000);
  let gameSeen = false;
  const lost = () => { db = null; note("The link stopped saving. This laptop still has everything."); };
  for (const k of NAMES) db.doc(`kickoff/${k}`).onSnapshot((snap) => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    clearTimeout(late); ready[k] = true; if (NAMES.every((n) => ready[n])) free();
    const data = snap.exists ? clone(snap.data()) : null;
    if (data && data.at > (S.at[k] ?? 0)) take(k, data); else if (!data || data.at < S.at[k]) push(k);
  }, lost);
  db.doc("kickoff/game").onSnapshot((snap) => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    if (!snap.exists) {
      if (gameSeen) { S.game = null; keep(); render(); } // cleared on another screen
      else if (S.game && !S.game.practice) db.doc("kickoff/game").set(clone(S.game)).catch(() => {}); // loaded here before the link was
      return;
    }
    gameSeen = true;
    const data = clone(snap.data());
    if (canon(data) === canon(S.game)) return;
    try { useGame(readGame(JSON.stringify(data))); note(`${S.game.game} is in${S.game.field ? ": the field is up," : ","} and ${S.game.actions.length} cards are face down.`); render(); }
    catch { note("The game on the link has a mistake in it. Ask Claude to check the file."); }
  }, lost);
  db.collection("pics").onSnapshot((snap) => { let more = false; for (const d of snap.docs) { const svg = d.data()?.svg; if (!drawings[d.id] && typeof svg === "string") { drawings[d.id] = svg; more = true; } } if (more) render(); }, () => {});
  setInterval(() => NAMES.forEach((k) => send(k)), 20_000); // whatever a dropped connection held back
}

const past = [];
const core = () => Object.fromEntries(NAMES.flatMap((k) => SLICES[k]).map((f) => [f, S[f]]));
/** Every change goes through here, so every change can be taken back. */
const change = (fn) => { past.push(JSON.stringify(core())); if (past.length > 50) past.shift(); fn(); save(); render(); };
const undo = () => { queueMicrotask(() => landed()); const was = past.pop(); if (!was) return note("Nothing to take back."); const { step } = S; Object.assign(S, JSON.parse(was)); staged = ""; if (S.step !== step) note("Back a step."); save(); render(); };
let hush; const note = (text) => { $("note").textContent = text; clearTimeout(hush); hush = setTimeout(() => ($("note").textContent = ""), 5000); };

// --- Small tools ------------------------------------------------------------------------------------------------------------

/** el("p", { class: "quiet", onclick }, "text", child…). Text goes in as text, never as markup. */
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) n[k] = v; else if (k === "value") n.value = v; else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(3)) if (k !== null && k !== undefined && k !== false && k !== "") n.append(k);
  return n;
}
const cap = (t) => t.trim().replace(/^./, (c) => c.toUpperCase());
/** What to call a group's robot: its name once it has one. */
const botName = (i) => S.crews[i].robot.name || `Group ${i + 1}`;
const byPlus = (list) => [...list].sort((a, b) => b.plus - a.plus);
const lineOf = (line) => ({ id: uid(), text: cap(line), plus: 0 });
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** Text as big as fits: the first idea fills the wall, and the fortieth is still on it. */
const SIZES = [3, 2.6, 2.25, 1.95, 1.7, 1.5, 1.35, 1.2, 1.05, 0.92, 0.8, 0.7, 0.6, 0.5];
const fits = [];
/** `wide`: it has columns that can run out of width before they run out of height. */
function fit(from, inner, wide = false) { const box = el("div", { class: "fit" }, inner); fits.push([box, inner, from, wide]); return box; }
function fitAll() {
  const narrow = matchMedia("(max-width:820px)").matches;
  for (const [box, inner, from, wide] of fits) {
    if (narrow) { inner.style.fontSize = "1.1em"; continue; }
    for (const z of SIZES) if (z <= from) { inner.style.fontSize = z + "em"; if (box.scrollHeight <= box.clientHeight + 1 && (!wide || box.scrollWidth <= box.clientWidth + 1)) break; }
  }
}
addEventListener("resize", fitAll);
document.fonts?.ready.then(fitAll);

// --- The room's ideas against the AI's cards, by their words ----------------------------------------------------------------

const FILLER = new Set("a an the of to in on into onto at it and or for with from robot can your our their them up".split(" "));
const stem = (w) => { for (const e of ["ing", "ers", "er", "es", "ed", "s"]) if (w.length - e.length >= 3 && w.endsWith(e) && !(e === "s" && w.endsWith("ss"))) return w.slice(0, -e.length); return w; };
const tokens = (s) => s.toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter((w) => w && !FILLER.has(w)).map(stem);
function best(text, items) {
  const have = new Set(tokens(text)); let top = null, topScore = 0;
  for (const it of items) {
    const has = (p) => { const t = tokens(p); return t.length && t.every((w) => have.has(w)) ? t.length : 0; };
    const name = tokens(it.name), shared = name.filter((w) => have.has(w)).length;
    const score = (it.words || []).reduce((n, w) => n + has(w), 0) + (name.length && shared / name.length >= 0.6 ? shared + 1 : 0);
    if (score > topScore) { top = it; topScore = score; }
  }
  return top;
}
/** A match picked by hand wins; otherwise go by the words. "" means the AI didn't have it. */
const cardOf = (i) => (typeof i.card === "string" ? i.card : (S.game && best(i.text, S.game.actions)?.id) || "");
const foundBy = (a) => S.ideas.filter((i) => cardOf(i) === a.id);
const isUp = (a) => S.flipped.includes(a.id);
const allUp = () => !!S.game && S.game.actions.every(isUp);
const focused = () => S.game?.actions.find((a) => a.id === S.focus && isUp(a)) ?? null;
const aimed = () => { const list = byPlus(S.ideas); return list.find((i) => i.id === S.aim.how) ?? list[0] ?? null; };

// --- Sound: off until someone presses the button, as browsers ask -------------------------------------------------------------

let audio = null;
function tone(hz, after, secs, to = hz, type = "triangle", vol = 0.22) {
  if (!audio) return;
  const t = audio.currentTime + after, o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(to, t + secs);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + secs);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + secs + 0.02);
}
const run = (list, gap, secs, last = secs, type, vol) => list.forEach((h, i) => tone(h, i * gap, i === list.length - 1 ? last : secs, h, type, vol));
const play = {
  start: () => run([392, 523, 784], 0.13, 0.14, 0.5, "square", 0.1), phase: () => run([880, 1175], 0.12, 0.18), tick: () => tone(990, 0, 0.08),
  end: () => tone(330, 0, 1.1, 110, "sawtooth", 0.14), had: () => run([523, 659, 784], 0.07, 0.22), miss: () => run([392, 330], 0.16, 0.26), locked: () => run([523, 659, 784, 1047], 0.12, 0.2, 0.9),
};

// --- The steps ------------------------------------------------------------------------------------------------------------------

const middle = (...kids) => el("div", { class: "mid" }, ...kids);
const colsFor = (n) => (n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : 5);
/** Our own drawings go in as markup. Anything Claude drew goes in as an image, where nothing in it can run. */
function pic(id, drawn) { const n = el("span", { class: "pic" }); if (drawn) n.append(el("img", { alt: "", src: "data:image/svg+xml;utf8," + encodeURIComponent(drawn) })); else n.innerHTML = Pics.svg(id || "drive"); return n; }
const doing = (text) => (best(text, Pics.actions) ?? best(text, Pics.mechanisms))?.id;
const working = (text) => (best(text, Pics.mechanisms) ?? best(text, Pics.actions))?.id;
const kindOf = (p) => (p.startsWith("x:") ? addedPart(p)?.looks ?? working(p.slice(2)) : p);
const looks = (b) => b.parts.map(kindOf).filter(Boolean).concat(b.drive);
const kept = (r) => r.parts.filter((p) => !p.cut);
const kindsOf = (r) => looks({ drive: r.drive, parts: kept(r).map((p) => p.part) });
const canvases = new Map();
/** `id` keeps the same canvas from one drawing of the page to the next, so a wall that's changing doesn't blink. */
const portrait = (shots, kinds, id) => { if (!World) return el("span"); const canvas = canvases.get(id) ?? el("canvas", { class: "shot" }); if (id) canvases.set(id, canvas); shots.push({ canvas, kinds, side: S.game?.field?.left || "blue", height: S.game?.robot?.height }); return canvas; };

/** The 3D stage, or a flat map where the computer can't do 3D. A scene only starts over when `key` changes. */
let after = null, staged = "";
function stage(key, fn, ...over) {
  if (World) after = () => { if (staged !== key) { staged = key; World.on(null, null, null); World.label([]); World.light(null); World.shift(0); try { fn(); } catch (e) { console.warn(e); note("Part of the 3D field has a mistake in it. Ask Claude to check the file."); } } World.wake(); };
  return el("div", { class: "theater" }, World ? World.el : el("div", { class: "flat" }, flatMap(S.game)), ...over);
}
/** The field from above, as a drawing. With `paces`, a grid for taping it out on a floor. */
function flatMap(g, paces) {
  const f = g?.field; if (!f) return el("div", {}); const [L, W] = f.size, C = { red: "#d8402f", blue: "#3a72ee", gold: "#e9b92f", steel: "#98a4be", white: "#f1f4fb" }, col = (c) => C[c] || (/^#[0-9a-f]{6}$/i.test(c) ? c : C.steel), out = [];
  const both = (p) => { const far = ([x, y]) => [L - x, f.symmetry === "flip" ? y : W - y]; return p.twin ? [p, { ...p, color: { red: "blue", blue: "red" }[p.color] ?? p.color, at: p.at && far(p.at), from: p.from && far(p.from), to: p.to && far(p.to), turn: f.symmetry === "flip" ? -(p.turn || 0) : p.turn }] : [p]; };
  for (const p of f.parts.flatMap(both)) { const c = col(p.color); if (p.from) out.push(`<path d="M${p.from[0]} ${W - p.from[1]}L${p.to[0]} ${W - p.to[1]}" stroke="${c}" stroke-width="4"/>`); else { const [x, y] = p.at, [a, b = a] = p.size, r = p.shape === "post" || p.shape === "ring" ? `rx="${a / 2}"` : ""; out.push(`<rect x="${x - a / 2}" y="${W - y - b / 2}" width="${a}" height="${b}" ${r} fill="${c}" fill-opacity="${p.shape === "zone" ? 0.16 : 0.75}" transform="rotate(${-(p.turn || 0)} ${x} ${W - y})"/>`); } }
  for (const q of (f.pieces || []).flatMap(both)) { const pts = q.points || (q.area ? Array.from({ length: Math.min(60, q.count || 1) }, (_, i) => { const n = Math.min(60, q.count || 1), k = Math.max(1, Math.round(Math.sqrt((n * q.area[0]) / (q.area[1] || 1)))), m = Math.ceil(n / k); return [q.at[0] - q.area[0] / 2 + ((i % k) + 0.5) * (q.area[0] / k), q.at[1] - q.area[1] / 2 + (Math.floor(i / k) + 0.5) * (q.area[1] / m)]; }) : [q.at]); for (const [x, y] of pts) out.push(`<circle cx="${x}" cy="${W - y}" r="3.4" fill="${col(g.piece?.color || "gold")}"/>`); }
  if (paces) { const step = L / paces, n = Math.round(W / step); for (let i = 0; i <= paces; i++) out.push(`<path d="M${i * step} 0V${W}" stroke="#fff" stroke-opacity=".28"/><text x="${i * step}" y="-6" fill="#a8b0c5" font-size="15" text-anchor="middle">${i}</text>`); for (let i = 0; i <= n; i++) out.push(`<path d="M0 ${W - i * step}H${L}" stroke="#fff" stroke-opacity=".28"/><text x="-8" y="${W - i * step + 5}" fill="#a8b0c5" font-size="15" text-anchor="end">${i}</text>`); }
  const names = new Set(), tag = (g.places || []).map((p) => { const q = f.parts.find((x) => (x.name || "").toLowerCase() === p.name.toLowerCase()); if (!q || names.has(p.name)) return ""; names.add(p.name); const [x, y] = q.at || q.from; return `<text x="${Math.max(30, Math.min(L - 30, x))}" y="${W - y + 6}" fill="#fff" stroke="#0b1224" stroke-width="5" paint-order="stroke" font-size="18" font-weight="600" text-anchor="middle">${p.name.replace(/[<&]/g, "")}</text>`; });
  const n = el("div", { class: "map" }); n.innerHTML = `<svg viewBox="${paces ? "-34 -26" : "-6 -6"} ${L + (paces ? 46 : 12)} ${W + (paces ? 38 : 12)}"><rect width="${L}" height="${W}" fill="#1b2440" stroke="#98a4be" stroke-width="4"/>${out.join("")}${tag.join("")}</svg>`; return n;
}
const pointsOf = (s) => (s.auto === s.teleop ? `${s.teleop}` : [s.auto !== null && `${s.auto} in auto`, s.teleop !== null && `${s.teleop} after`].filter(Boolean).join(", "));
/** What to put on the stage before there's a game: an empty arena and a robot with nothing better to do. */
const IDLE = { piece: { shape: "ball", size: [9], color: "#e9b92f" }, robot: { height: 28 }, field: { size: [560, 330], left: "blue", parts: [], pieces: [{ at: [280, 165], area: [430, 230], count: 46 }] } };
const LAPS = { robot: ["roller", "hopper"], far: 430, start: [110, 70], do: ["sweep 440 80 40", "sweep 450 170 40", "sweep 120 165 40", "sweep 110 250 40", "sweep 440 255 40", "drive 280 165", "wait 0.6"] };

let film = { t: 0, on: false, at: 0 };
const VIEWS = [
  function countdown() {
    const soon = S.revealAt > Date.now();
    return stage("idle", () => { World.show(IDLE); World.clip(LAPS); World.jump(); }, el("div", { class: "count-in" },
      soon ? el("div", {}, el("p", { id: "count", class: "big num lit" }), el("p", { style: "font-size:1.8em" }, "until the reveal")) : el("p", { class: "big", style: "font-size:6em" }, "Eyes on the reveal"),
      !S.ideas.length && !S.game && el("button", { class: "gold", onclick: pretend }, "Try it with last year's game")));
  },
  function game() {
    const g = S.game; if (!g) return middle(el("p", {}, "The AI is still reading the manual. The field shows up here."), el("button", { onclick: () => openLoad() }, "Load a game file"));
    const tab = S.aim.tab ?? "field", spot = g.places?.find((p) => p.name === S.aim.place), set = (k, v) => () => change(() => { S.aim[k] = v; });
    const tabs = el("div", { class: "tabs" }, [["field", "The field"], ["match", "The match"], ["points", "The points"]].map(([k, t]) => el("button", { class: tab === k ? "gold" : "", onclick: set("tab", k) }, t)));
    if (tab === "points") return el("div", { class: "worth" }, tabs, el("div", { style: "min-height:0" }, points(g)));
    if (!g.field) return el("div", { class: "worth" }, tabs, middle("There's no field in this game file yet. Ask Claude to add it."));
    if (tab === "match") {
      const total = g.match.reduce((n, p) => n + p.seconds, 0);
      return stage(`match:${g.game}`, () => { World.show(g); World.stop(); World.view("whole"); World.shift(0.1); film = { t: 0, on: false, at: 0 }; }, tabs,
        el("div", { class: "facts" }, el("h2", { id: "phase-name" }), el("p", { id: "phase-note" }), el("p", { class: "bar-of-buttons", style: "margin-top:.8em" }, el("button", { class: "gold", id: "film", onclick: () => { if (film.t >= total) film.t = 0; film.on = !film.on; film.at = Date.now(); tick(); } }, "Play the match"))),
        el("div", { class: "strip" }, el("i", { id: "head" }), g.match.map((p, i) => el("button", { style: `flex:${p.seconds}`, onclick: () => { film.t = g.match.slice(0, i).reduce((n, q) => n + q.seconds, 0) + 0.01; film.on = false; tick(); } }, el("b", {}, p.name), el("small", { class: "num" }, `${p.seconds}s`)))));
    }
    const mode = S.aim.place ?? "", go = (v) => el("button", { class: mode === v[0] ? "gold" : "", onclick: set("place", v[0]) }, v[1]);
    return stage(`field:${g.game}:${mode}:${canon(g.field).length}`, () => {
      World.show(g, grown !== g.game); grown = g.game; World.stop();
      if (mode === "ride" && g.field.ride) World.ride(g.field.ride); else if (spot) { World.goTo(spot.name); World.shift(0.12); } else World.view(mode || "whole");
      if (mode !== "ride") World.label((g.places || []).map((p) => { const q = World.find(p.name); return q && { name: p.name, at: q.at, z: q.top + 9, pick: set("place", p.name) }; }).filter(Boolean));
    }, tabs, spot && el("div", { class: "facts" }, [el("h2", {}, spot.name), el("p", {}, spot.what, " ", el("span", { class: "code" }, spot.rule || "")), g.scoring.filter((s) => (s.place || "").toLowerCase() === spot.name.toLowerCase()).map((s) => el("p", {}, el("b", { class: "lit" }, pointsOf(s)), ` ${s.name}`))]),
      el("div", { class: "chips" }, [["", "Whole field"], ["above", "From above"], ["driver", "Driver's eyes"], ...(g.field.ride ? [["ride", "Ride a robot"]] : [])].map(go), el("span", { style: "flex-basis:.8em" }), (g.places || []).map((p) => go([p.name, p.name]))));
  },
  function actions() { return S.ideas.length ? fit(3, el("div", { class: "wall" }, S.ideas.map(tile))) : middle("Two quiet minutes. Then say it out loud."); },
  function hows() {
    if (!S.ideas.length) return middle("Nothing on the list yet.");
    const now = aimed();
    return fit(1.7, el("ul", { class: "grid", style: `grid-template-columns:repeat(${colsFor(S.ideas.length)},minmax(0,1fr))` }, byPlus(S.ideas).map((i) =>
      el("li", {}, el("button", { class: "aim" + (i === now ? " on" : ""), onclick: () => { change(() => (S.aim.how = i.id)); $("say").focus(); } }, el("b", {}, i.text),
        i.hows.length > 0 && el("span", { class: "ways" }, i.hows.map((h) => el("span", { class: sketching.has(h.id) ? "sketch" : "" }, pic(working(h.text), drawings[h.id]), el("span", {}, h.text)))))))));
  },
  function reveal() {
    if (!S.game) return middle(el("p", {}, "The AI is still reading the manual."), el("button", { onclick: () => openLoad() }, "Load a game file"));
    const all = S.game.actions, up = all.filter(isUp), done = allUp(), now = focused(), had = up.filter((a) => foundBy(a).length).length, beat = S.ideas.filter((i) => cardOf(i) === "");
    const stat = (n, label, lit) => [el("span", { class: "big num" + (lit ? " lit" : "") }, String(n)), el("span", { class: "quiet" }, label)];
    return el("div", { class: "reveal" },
      el("div", { style: "display:flex;flex-direction:column;gap:1em;min-height:0" },
        el("div", { class: "score" }, el("div", {}, stat(had, "You had it", true)), el("div", {}, stat(up.length - had, "You missed it")), done && el("button", { onclick: () => change(() => (S.focus = null)) }, stat(beat.length, "The AI missed it", true))),
        el("ol", { class: "cards" }, all.map((a, n) => {
          const mine = foundBy(a).length > 0;
          return el("li", {}, el("button", { class: "card " + (isUp(a) ? (mine ? "had" : "miss") : "down") + (a === now ? " now" : ""), "aria-label": isUp(a) ? a.name : `Turn over card ${n + 1}`,
            onclick: () => { const turn = !isUp(a); if (turn) (mine ? play.had : play.miss)(); change(() => { if (turn) S.flipped.push(a.id); S.focus = a.id; }); } }, isUp(a) ? [pic(a.picture || doing(`${a.name} ${a.words.slice(0, 3).join(" ")}`)), el("span", {}, a.name)] : String(n + 1)));
        }))),
      el("div", { style: "min-height:0" }, now ? detail(now, done) : done ? finale(beat) : middle(`${all.length} cards. How many did you find?`)));
  },
  strategyMap,
  function playItOut() {
    const g = S.game; if (!World || !g?.field) return middle(World ? "The field shows up here once the game is in." : "This computer can't show the 3D field. Do this one with the chair game.");
    const [L, W] = g.field.size, ours = g.field.left === "red" ? "red" : "blue", theirs = ours === "red" ? "blue" : "red", f = S.field, start = [0.2, 0.5, 0.8].flatMap((k) => [[L * 0.16, W * k]]).concat([0.2, 0.5, 0.8].map((k) => [L * 0.84, W * k])), bots = f.bots ?? start;
    return stage(`play:${g.game}`, () => {
      World.show(g); World.view("above"); World.jump(); let held = -1, line = null, before = "", moved = false; const kinds = S.crews.length ? S.crews.map((c) => kindsOf(c.robot)) : S.bots.map(looks);
      pawns = World.pawns(bots.map((at, i) => ({ side: i < 3 ? ours : theirs, at, kinds: i < 3 && kinds[i]?.length > 1 ? kinds[i] : ["roller", "hopper"], turn: i < 3 ? 0 : Math.PI }))); World.lines(f.lines);
      World.on((e) => { const p = World.floor(e); if (!p) return; before = JSON.stringify(core()); moved = false; if (pen) { line = [p.map(Math.round)]; return true; } held = pawns.near(...p); return held >= 0 || World.flat; },
        (e) => { const p = World.floor(e); if (!p) return; if (line) { const q = line.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 9) { line.push(p.map(Math.round)); World.lines([...S.field.lines, line]); } return true; } if (held >= 0) { pawns.move(held, ...p); S.field.bots ??= bots.map((b) => [...b]); S.field.bots[held] = p.map(Math.round); return (moved = true); } },
        () => { if (line?.length > 1) { S.field.lines.push(line); World.lines(S.field.lines); } if (line?.length > 1 || moved) { past.push(before); save(); } line = null; held = -1; moved = false; });
    }, el("div", { class: "chips" }, el("button", { class: pen ? "" : "gold", onclick: () => { pen = false; render(); } }, "Move robots"), el("button", { class: pen ? "gold" : "", onclick: () => { pen = true; render(); } }, "Draw a route"), el("button", { onclick: runPlay }, "Go"),
        el("button", { onclick: () => change(() => { S.field = { bots: null, lines: [] }; staged = ""; }) }, "Clear"), el("span", { style: "flex-basis:.8em" }), el("button", { onclick: () => World.view("above") }, "From above"), el("button", { onclick: () => World.view("whole") }, "3D")));
  },
  function chairs() {
    const m = S.runs.at(-1), map = S.game?.field && el("div", { class: "tape" }, flatMap(S.game, S.game.field.paces || 12), el("p", { class: "quiet" }, "One square is one pace"));
    if (!m) return el("div", { class: "mid" }, map || el("p", {}, "Six robots, two alliances."), el("button", { class: "gold", onclick: newRun }, "Set up a match"));
    return el("div", { class: "match" }, side(m, "red"), el("div", { style: "display:flex;flex-direction:column;align-items:center;text-align:center;min-height:0" },
      el("p", { class: "quiet" }, `Match ${S.runs.length}`), el("p", { id: "clock", class: "big num", style: "font-size:7em" }), el("p", { id: "phase", class: "big lit", style: "font-size:2.2em" }), el("p", { id: "phasenote", class: "quiet" }),
      el("p", { class: "bar-of-buttons", style: "justify-content:center;margin:.8em 0" }, !m.start && el("button", { class: "gold", onclick: () => { play.start(); change(() => { m.start = Date.now(); m.red.n = {}; m.blue.n = {}; }); } }, "Start"), m.start && !m.end && clockAt(m).state !== "over" && el("button", { onclick: () => change(() => (m.end = Date.now())) }, "Stop"), m.start && el("button", { onclick: () => change(() => { m.start = m.end = null; }) }, "Again from zero"), m.start && el("button", { onclick: newRun }, "New match")),
      !m.start && map ? map : el("div", { class: "rows", style: "margin-top:auto;width:100%;text-align:left;font-size:1.2em" }, S.lessons.slice(-4).map((l) => el("p", {}, l.text)))), side(m, "blue"));
  },
  function robots() {
    const shots = [], n = S.bots.length + 1, cols = n <= 3 ? n : n <= 8 ? 4 : n <= 15 ? 5 : n <= 18 ? 6 : n <= 24 ? 8 : n <= 40 ? 10 : 12; after = () => World?.portraits(shots); staged = "";
    return wall(el("div", { class: "grid bots", style: `grid-template-columns:repeat(${cols},minmax(0,1fr))` }, S.bots.map((b) => el("button", { class: "bot" + (b.id === newest ? " pop" : ""), onclick: () => editBot(b.id) }, portrait(shots, looks(b), b.id), el("b", {}, b.name || "No name yet"), el("small", { class: "quiet" }, b.parts.length ? b.parts.map(partName).join(", ") : "Nothing on it yet"))),
      el("button", { class: "bot new", onclick: () => newBot() }, el("span", { class: "big" }, "+"), "Add a robot")));
  },
  function groups() {
    const shots = [], picked = S.picked ||= []; after = () => World?.portraits(shots); staged = ""; if (!S.bots.length) return middle(el("p", { class: "big", style: "font-size:2em" }, "No robots yet"), el("p", { class: "quiet" }, "Build some first, one step back."));
    const chip = (b) => el("button", { class: "bot" + (picked.includes(b.id) ? " picked" : ""), "aria-pressed": String(picked.includes(b.id)), onclick: (e) => { e.stopPropagation(); S.picked = picked.includes(b.id) ? picked.filter((x) => x !== b.id) : [...picked, b.id]; render(); } }, portrait(shots, looks(b), b.id), el("b", {}, b.name || "No name yet"));
    const into = (id) => () => { if (!picked.length) return note("Tap the robots first, then the group."); change(() => { const to = id ?? (S.crews.push(crew()), S.crews.at(-1).id); for (const b of S.bots) if (picked.includes(b.id)) b.group = to; S.picked = []; merge(); }); };
    const loose = S.bots.filter((b) => !S.crews.some((c) => c.id === b.group));
    return fit(1.15, el("div", { class: "sorting" }, loose.length > 0 && el("div", { class: "loose" }, loose.map(chip)),
      el("div", { class: "grid", style: `grid-template-columns:repeat(${Math.min(4, S.crews.length + 1)},minmax(0,1fr));gap:.8em` }, S.crews.map((c, i) => el("div", { class: "pen" + (picked.length ? " open" : ""), onclick: picked.length ? into(c.id) : null },
        el("p", { class: "bar-of-buttons" }, el("input", { id: `group-${i}`, value: c.robot.name, maxlength: 40, placeholder: `Group ${i + 1}: what kind is it?`, "aria-label": `Name of group ${i + 1}`, onclick: (e) => e.stopPropagation(), oninput: (e) => { c.robot.name = cap(e.target.value); save(); } })),
        picked.length > 0 && el("button", { class: "gold", onclick: (e) => { e.stopPropagation(); into(c.id)(); } }, "Put it here"), el("div", { class: "loose" }, S.bots.filter((b) => b.group === c.id).map(chip)))),
        S.crews.length < 8 && el("button", { class: "pen new" + (picked.length ? " open" : ""), onclick: into(null) }, el("span", { class: "big" }, "+"), "New group"))));
  },
  function tradeoffs() {
    if (!S.crews.length) return middle(el("p", { class: "big", style: "font-size:2em" }, "No groups yet"), el("p", { class: "quiet" }, "Put the robots in groups first, one step back."));
    const c = S.crews.find((x) => x.id === S.aim.crew) ?? S.crews[0], r = c.robot, m = sums(r), limit = S.game?.limits.motors ?? null, cells = Math.max(limit || 0, m.motors), shots = [], members = S.bots.filter((b) => b.group === c.id); after = () => World?.portraits(shots); staged = "";
    const num = (p, k, label, max) => el("span", { class: "n", "data-l": cap(k === "breaks" ? "Breaks of 10" : label) }, el("input", { id: `${p.part}-${k}`.replace(/\W/g, "-"), class: "num small", inputmode: "numeric", autocomplete: "off", "aria-label": `${partName(p.part)}: ${label}`, value: String(k === "breaks" ? Math.round((10 - p.works) * 10) / 10 : p[k]), onfocus: (e) => e.target.select(), oninput: (e) => { const v = Math.min(max, Math.max(0, parseFloat(e.target.value) || 0)); change(() => { if (k === "breaks") p.works = 10 - v; else p[k] = v; }); } }));
    const jobs = Object.entries(JOBS).map(([j, title]) => [j, SEASON.headings[j] ?? title, r.parts.filter((p) => jobOf(p.part) === j)]).filter(([, , l]) => l.length);
    return el("div", { class: "trade" }, el("div", { class: "side-by" },
      S.crews.length > 1 && el("p", { class: "bar-of-buttons" }, S.crews.map((x, i) => el("button", { class: x === c ? "gold" : "", onclick: () => change(() => (S.aim.crew = x.id)) }, botName(i)))),
      portrait(shots, kindsOf(r)), drivePicker(r.drive, (k) => change(() => (r.drive = k)), pic, true),
      el("span", { class: "motors" }, Array.from({ length: cells }, (_, n) => el("i", { class: n < m.motors ? (limit && n >= limit ? "over" : "on") : "" }))),
      el("span", { class: "trio num" }, [[m.motors, limit ? `of ${limit} motors${m.motors > limit ? `, ${m.motors - limit} too many` : ""}` : "motors"], [`${m.fine} of 10`, "matches where nothing breaks"], [m.points, "points a match"]].map(([v, l]) => el("span", {}, el("span", { class: "big" }, String(v)), el("small", { class: "quiet" }, l))))),
      fit(1.35, el("div", { class: "costs" }, [["get", "hold", "move"], ["score", "climb", "other"]].map((half, right) => el("div", {}, jobs.some(([j]) => half.includes(j)) && el("div", { class: `cost head quiet${right ? " full" : ""}` }, ["", "Motors", "Breaks in _ of 10 matches", ...(right ? ["Times a match", "Points each"] : []), ""].map((t) => el("span", {}, t))),
        jobs.filter(([j]) => half.includes(j)).map(([j, title, list]) => { const on = list.filter((p) => !p.cut).length; return [el("p", { class: "job" }, el("b", {}, title), on > 1 && j !== "other" && el("span", { class: "lit" }, ` ${on} ways. Need them all?`)), list.map((p) => { const from = members.filter((b) => b.parts.includes(p.part)).length; return el("div", { class: `cost${right ? " full" : ""}${p.cut ? " off" : ""}` }, el("span", { class: "what" }, pic(kindOf(p.part), null), el("span", {}, el("b", {}, partName(p.part)), members.length > 1 && from > 0 && el("small", { class: "quiet" }, `${from} of ${members.length} robots`))), num(p, "motors", "motors", 12), num(p, "breaks", "breaks in how many of 10 matches", 10), right ? [num(p, "times", "times a match", 500), num(p, "points", "points each", 200)] : null, el("button", { class: p.cut ? "gold" : "", "aria-label": `${p.cut ? "Put back" : "Cut"} ${partName(p.part)}`, onclick: () => change(() => (p.cut = !p.cut)) }, p.cut ? "Undo cut" : "Cut")); })]; }))),
        !r.parts.length && el("p", { class: "quiet" }, "Nothing on these robots yet.")), true));
  },
  function picks() {
    if (!S.crews.length) return middle(el("p", { class: "big", style: "font-size:2em" }, "No groups yet"), el("p", { class: "quiet" }, "Put the robots in groups first."));
    const top = Math.max(1, ...S.crews.map((c) => c.robot.picks)), shots = []; after = () => World?.portraits(shots); staged = "";
    return fit(1.2, el("div", { style: "display:flex;flex-direction:column;justify-content:center;gap:1em;min-height:100%" }, S.crews.map((c, i) => {
      const r = c.robot, m = sums(r);
      return el("div", { class: "pick" }, portrait(shots, kindsOf(r)), el("div", {}, el("p", { class: "big", style: "font-size:1.8em" }, botName(i)), el("p", { class: "quiet" }, kept(r).length ? `Nothing breaks in ${m.fine} of 10 matches, ${m.points} points` : "Nothing on it yet")),
        tally(`pick-${i}`, `People standing by ${botName(i)}`, r.picks, (n) => (r.picks = n)), el("i", { class: r.picks === top ? "top" : "", style: `width:${(r.picks / top) * 100}%` }));
    })));
  },
  function strategy() {
    const s = S.strategy, voted = s.votes.reduce((a, b) => a + b, 0), low = s.votes[0] + s.votes[1] + s.votes[2], top = Math.max(1, ...s.votes), all = nodes();
    const list = (k) => el("section", {}, el("h2", { class: k === "must" ? "lit" : "", style: "font-size:1.3em" }, COLUMNS[k]), el("ul", { class: "rows picked", style: "margin-top:.4em" }, all.filter((n) => S.map.marks[n.id] === k).map((n) => el("li", {}, n.pic && pic(n.pic, drawings[n.id.slice(2)]), n.text))));
    return el("div", { class: "plan" },
      el("div", { style: "min-height:0;overflow:auto" }, el("p", { class: "big", style: "font-size:2.6em" }, s.plan || "The plan, in one sentence"), Object.keys(S.map.marks).length ? el("div", { class: "three", style: "margin-top:1.4em" }, Object.keys(COLUMNS).map(list)) : el("p", { class: "quiet", style: "margin-top:1.4em;font-size:1.2em" }, "Mark what's a must on the strategy map, and it shows up here.")),
      s.locked ? el("div", { class: "mid" }, el("p", { class: "big lit pop", style: "font-size:2.8em" }, "Locked in"), el("button", { onclick: () => change(() => (s.locked = false)) }, "Open it again"))
        : el("div", { style: "display:flex;flex-direction:column;gap:1em;min-height:0" }, el("div", { style: "flex:1;min-height:0" }, el("div", { class: "votes" }, s.votes.map((n, i) => el("div", {}, tally(`vote-${i}`, `Hands at ${i}`, n, (v) => (s.votes[i] = v)), el("i", { style: `height:${(n / top) * 62}%` }), el("span", { class: "num", style: "font-size:1.6em" }, String(i)))))),
            el("p", { style: "text-align:center;font-size:1.3em", class: "quiet" }, !voted ? "Count the hands at each number and type them in" : low ? "Ask the low hands what would get them to a 3" : "Nobody under a 3"),
            voted > 0 && el("p", { class: "bar-of-buttons", style: "justify-content:center" }, !low && el("button", { class: "gold", onclick: () => { play.locked(); change(() => (s.locked = true)); } }, "Lock it in"), el("button", { onclick: () => change(() => (s.votes = [0, 0, 0, 0, 0, 0])) }, "Vote again"))));
  },
  function articles() {
    if (!S.articles.length) return middle("What should every one of us agree to?");
    return el("div", { style: "display:flex;flex-direction:column;height:100%;gap:1em" }, el("div", { style: "flex:1;min-height:0" }, fit(2.25, el("ol", {}, S.articles.map((a, n) => el("li", { style: "display:flex;gap:.7em;padding:.25em 0;font-weight:600" }, el("span", { class: "lit num" }, String(n + 1)), a.text, remove(a.text, () => (S.articles = S.articles.filter((x) => x !== a)))))))),
      framed ? el("p", { class: "quiet", style: "font-size:1.25em" }, "Ask Claude for a copy to print, or write them on poster paper. Everybody signs, and says what they want to own.") : el("p", {}, el("button", { class: "gold", onclick: printSheet }, "Print it to sign")));
  },
];
let grown = "", pen = false, pawns = null;
/** Every robot with a line starting near it drives that line, all at once. */
function runPlay() {
  if (!pawns) return; const [L, W] = S.game.field.size, bots = S.field.bots ?? [0.2, 0.5, 0.8].map((k) => [L * 0.16, W * k]).concat([0.2, 0.5, 0.8].map((k) => [L * 0.84, W * k])), left = new Set(bots.keys());
  const runs = S.field.lines.map((ln) => { let i = -1, d = 70; for (const b of left) { const q = Math.hypot(bots[b][0] - ln[0][0], bots[b][1] - ln[0][1]); if (q < d) { d = q; i = b; } } if (i < 0) return null; left.delete(i); return { i, pts: [bots[i], ...ln] }; }).filter(Boolean);
  if (!runs.length) return note("Draw a line that starts at a robot first."); const t0 = performance.now(), me = pawns;
  const step = (now) => { if (me !== pawns || !World.el.isConnected) return; let far = ((now - t0) / 1000) * 110, live = false; for (const r of runs) { let k = far, at = r.pts.at(-1); for (let n = 1; n < r.pts.length; n++) { const [a, b] = [r.pts[n - 1], r.pts[n]], d = Math.hypot(b[0] - a[0], b[1] - a[1]); if (k <= d) { at = [a[0] + ((b[0] - a[0]) * k) / (d || 1), a[1] + ((b[1] - a[1]) * k) / (d || 1)]; live = true; break; } k -= d; } me.move(r.i, ...at); } if (live) requestAnimationFrame(step); else setTimeout(() => { if (me === pawns) bots.forEach((b, i) => me.move(i, ...b)); }, 1600); };
  requestAnimationFrame(step);
}
/** One dot is one point, so 30 looks like 30. */
function points(g) {
  const top = Math.max(1, ...g.scoring.flatMap((s) => [s.auto ?? 0, s.teleop ?? 0])), per = top > 60 ? Math.ceil(top / 50) : 1;
  const dots = (n, c) => n > 0 && el("span", { class: "dots" }, Array.from({ length: Math.round(n / per) }, () => el("i", { style: `background:${c}` })));
  return fit(1.7, el("div", { class: "values" }, g.scoring.map((s) => el("div", { class: "value" }, pic(s.picture || doing(`${s.name} ${s.note}`)), el("div", {}, el("b", {}, s.name), s.note && el("small", { class: "quiet" }, s.note)),
    el("div", {}, s.auto === s.teleop ? el("p", {}, el("span", { class: "big num lit" }, String(s.teleop)), dots(s.teleop, "var(--gold)")) : [s.auto !== null && el("p", {}, el("span", { class: "big num" }, String(s.auto)), dots(s.auto, "#7fb0ff"), el("small", { class: "quiet" }, "in auto")), s.teleop !== null && el("p", {}, el("span", { class: "big num lit" }, String(s.teleop)), dots(s.teleop, "var(--gold)"), s.auto !== null && el("small", { class: "quiet" }, "after auto"))]))),
    el("p", { class: "quiet" }, per === 1 ? "One dot is one point." : `One dot is ${per} points.`), g.ranking?.length > 0 && el("div", { class: "rps" }, el("b", {}, "Ranking points"), g.ranking.map((r) => el("span", {}, el("span", { class: "big lit num" }, `+${r.points}`), el("span", {}, el("b", {}, r.name), el("small", { class: "quiet" }, r.needs)))))));
}
/** A number somebody counted in the room: hands up, or people standing by a robot. */
const tally = (id, label, n, set) => el("input", { id, class: "tally big num", inputmode: "numeric", autocomplete: "off", "aria-label": label, value: n || "", placeholder: "0", onfocus: (e) => e.target.select(), oninput: (e) => change(() => set(Math.min(999, parseInt(e.target.value, 10) || 0))) });
const remove = (what, fn) => el("button", { class: "x", "aria-label": `Remove ${what}`, onclick: () => change(fn) }, "×");
const tile = (i) => el("div", { class: "tile" + (i.id === newest ? " pop" : "") + (sketching.has(i.id) ? " sketch" : "") }, el("button", { title: "Click for a +1", onclick: () => change(() => i.plus++) }, pic(doing(i.text), drawings[i.id]), el("b", {}, i.text, i.plus > 0 && el("span", { class: "lit" }, ` +${i.plus}`))), remove(i.text, () => (S.ideas = S.ideas.filter((x) => x !== i))));

function detail(a, done) {
  const found = foundBy(a), said = found.flatMap((i) => i.hows), had = (h) => said.some((x) => best(x.text, a.how)?.id === h.id), extra = said.filter((x) => !best(x.text, a.how)), wrong = S.challenges.filter((c) => c.card === a.id);
  const pick = S.ideas.length > 0 && el("button", { onclick: () => { const go = (fn) => () => { change(fn); $("box").close(); }; openBox(`Which of yours is "${a.name}"?`, el("p", { class: "bar-of-buttons" }, S.ideas.filter((i) => !found.includes(i)).map((i) => el("button", { onclick: go(() => (i.card = a.id)) }, i.text)), found.length > 0 && el("button", { class: "gold", onclick: go(() => found.forEach((i) => (i.card = ""))) }, "None of ours"))); } }, found.length ? "That's not the one" : "We did say it");
  const words = el("div", { class: "about" }, el("div", { class: "stack", style: "gap:.5em" }, el("h2", { style: "font-size:2em" }, a.name), el("p", { style: "font-size:1.2em;font-weight:600", class: found.length ? "lit" : "" }, found.length ? `You had it: “${found[0].text}”` : "Nobody said this one."),
    el("p", { style: "font-size:1.15em" }, a.why, " ", el("span", { class: "code" }, a.rule)),
    wrong.map((c) => el("div", { class: "wrong pop" }, el("p", { style: "font-size:1.1em" }, el("b", {}, "You say that's wrong. "), c.text), c.right === null ? el("p", { class: "bar-of-buttons", style: "margin-top:.5em" }, el("button", { class: "gold", onclick: () => { play.had(); change(() => (c.right = true)); } }, "Caught it"), el("button", { onclick: () => change(() => (c.right = false)) }, "Not this time")) : el("p", { class: c.right ? "lit" : "quiet", style: "font-weight:600" }, c.right ? "Caught it. The AI was wrong." : "The AI was right this time."))),
    el("p", { class: "bar-of-buttons" }, done && el("button", { class: "gold", onclick: () => change(() => (S.focus = null)) }, "What did the AI miss?"), pick)),
    el("div", { class: "ways big-ways", style: `--n:${Math.min(5, Math.max(1, a.how.length + extra.length))}` }, a.how.map((h) => el("span", { class: had(h) ? "lit" : "" }, pic(h.picture || working(`${h.name} ${h.words.join(" ")}`)), el("b", {}, h.name), h.watch && el("small", { class: "quiet" }, h.watch))), extra.map((x) => el("span", { class: "lit" }, pic(working(x.text), drawings[x.id]), el("b", {}, x.text), el("small", { class: "quiet" }, "only you had this")))));
  if (!a.show || !World || !S.game.field) return fit(1, words);
  return el("div", { class: "scene" }, stage(`clip:${a.id}:${canon(a.show).length}:${canon(S.game.field).length}`, () => { World.show(S.game); World.clip(a.show); World.jump(); }), el("div", { style: "min-height:0" }, fit(1.15, words)));
}
const finale = (beat) => el("div", { style: "display:flex;flex-direction:column;gap:1em;height:100%" }, el("h2", { style: "font-size:2.2em" }, beat.length ? "The AI never thought of these" : "What did the AI miss?"), beat.length ? el("div", { style: "flex:1;min-height:0" }, fit(2.25, el("div", { class: "wall" }, byPlus(beat).map((i) => el("div", { class: "tile beat pop" }, pic(doing(i.text), drawings[i.id]), el("b", {}, i.text)))))) : el("p", { class: "quiet", style: "font-size:1.4em" }, "It had everything you said. You've seen every card, so what isn't there?"));

// --- The strategy map: how do we win? -------------------------------------------------------------------------------------------

const HUES = ["#e9b92f", "#5b9dff", "#ff8a5c", "#55cf90", "#b892ff", "#f277b0", "#45c9d8", "#c9d45e"];
/** The branches come from the game file. Without them, these fit any game. */
const BRANCHES = [["Score", ["shoot", "place", "score", "points", "goal", "throw", "dunk"], "What scores the most in one trip?"], ["Get the pieces", ["pick up", "collect", "grab", "carry", "floor", "human", "hold", "load"], "Where do they run out first?"], ["The last seconds", ["climb", "hang", "park", "end", "balance", "tower"], "What is it worth stopping early for?"], ["Slow them down", ["defend", "defense", "block", "push", "steal", "way"], "What would annoy us most?"], ["Help a partner", ["partner", "teammate", "pass", "help", "path"], "What can almost every robot do?"]];
/** Every node: the middle, the ways to win, the room's ideas on the branch they belong to, and how they'd do them. */
function nodes() {
  const g = S.game, own = g?.strategy?.length ? g.strategy.map((b) => ({ ...b, words: b.words || [] })) : BRANCHES.map(([name, words, ask]) => ({ name, words, ask, cards: [] })), list = [{ id: "root", text: "How do we win?", to: null }];
  own.forEach((b, i) => list.push({ id: `b:${b.name}`, text: b.name, ask: b.ask, to: "root", hue: HUES[i % HUES.length], pic: b.picture || doing(`${b.name} ${(b.words || []).join(" ")}`) }));
  const home = (text, card) => { const b = own.find((x) => card && x.cards?.includes(card)) ?? best(text, own.map((x) => ({ ...x, id: x.name }))); return b ? `b:${b.name}` : null; }; let loose = false;
  for (const i of S.ideas) { let to = S.map.to[`i:${i.id}`] ?? home(i.text, cardOf(i)); if (!to) { to = "b:new"; loose = true; } list.push({ id: `i:${i.id}`, text: i.text, to, pic: doing(i.text) || "drive", plus: i.plus }); for (const h of i.hows) list.push({ id: `h:${h.id}`, text: h.text, to: S.map.to[`h:${h.id}`] ?? `i:${i.id}`, pic: working(h.text) }); }
  for (const a of g?.actions.filter((c) => isUp(c) && !foundBy(c).length) ?? []) list.push({ id: `c:${a.id}`, text: a.name, to: S.map.to[`c:${a.id}`] ?? home(a.name, a.id) ?? "root", pic: a.picture || doing(a.name), ai: true });
  for (const n of S.map.added) list.push({ id: `a:${n.id}`, text: n.text, to: n.to, pic: working(n.text) || doing(n.text), mine: true });
  if (loose) list.splice(1 + own.length, 0, { id: "b:new", text: "Only you thought of this", to: "root", hue: HUES[own.length % HUES.length], pic: "drive" });
  const ids = new Set(list.map((n) => n.id)); for (const n of list) if (n.to && !ids.has(n.to)) n.to = "root"; return list;
}
/** A crowded branch shows its five strongest, so the words stay big enough to read. Tap the branch for the rest. */
function folded(all) {
  const kids = (id) => all.filter((n) => n.to === id), keep = (n) => !!S.map.marks[n.id] || n.mine || kids(n.id).length > 0, gone = new Set(), more = [];
  for (const b of all) {
    if (!b.id.startsWith("b:") || b.id === S.aim.open) continue;
    const rest = kids(b.id).sort((x, y) => keep(y) - keep(x) || (y.plus || 0) - (x.plus || 0)).slice(5).filter((n) => !keep(n)); if (rest.length < 2) continue;
    rest.forEach((n) => gone.add(n.id)); more.push({ id: `m:${b.id}`, text: `${rest.length} more`, to: b.id, more: true });
  }
  return all.filter((n) => !gone.has(n.id)).concat(more);
}
function strategyMap() {
  const all = folded(nodes()), kids = (id) => all.filter((n) => n.to === id), box = el("div", { class: "mind" }), wires = document.createElementNS("http://www.w3.org/2000/svg", "svg"), made = new Map(), now = S.aim.node; wires.setAttribute("class", "wires"); box.append(wires);
  const next = { undefined: "must", must: "nice", nice: "wont", wont: undefined }, hueOf = (n) => { while (n && !n.hue) n = all.find((x) => x.id === n.to); return n?.hue || "#f1f4fb"; };
  for (const n of all) {
    const m = S.map.marks[n.id], node = el("div", { class: `node ${n.id === "root" ? "root" : n.id.startsWith("b:") ? "branch" : n.more ? "way more" : /^[ha]:/.test(n.id) ? "way" : "leaf"} ${m || ""}${n.id === now ? " now" : ""}`, style: `--hue:${hueOf(n)}` }, n.pic && pic(n.pic, drawings[n.id.slice(2)]), el("span", {}, el("b", {}, n.text), n.ask && el("small", {}, n.ask)), n.mine && remove(n.text, () => (S.map.added = S.map.added.filter((a) => `a:${a.id}` !== n.id))));
    let from = null, moved = false; node.onpointerdown = (e) => { if (e.target.closest(".x")) return; from = [e.clientX, e.clientY]; moved = false; node.setPointerCapture(e.pointerId); };
    node.onpointermove = (e) => { if (!from) return; if (!moved && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 9) return; moved = true; const k = box.dataset.k || 1; node.style.translate = `${(e.clientX - from[0]) / k}px ${(e.clientY - from[1]) / k}px`; node.classList.add("held"); };
    node.onpointerup = (e) => { if (!from) return; from = null; if (!moved) { const wide = n.more ? n.to : n.id === "root" || n.id.startsWith("b:") ? n.id : ""; if (!wide && now === n.id) change(() => { const v = next[S.map.marks[n.id]]; if (v) S.map.marks[n.id] = v; else delete S.map.marks[n.id]; }); else change(() => { S.aim.node = wide || n.id; if (wide) S.aim.open = wide === "root" ? null : wide; }); $("say").focus(); return; }
      node.style.pointerEvents = "none"; const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest(".node"), to = hit && [...made].find(([, d]) => d === hit)?.[0]; let up = all.find((x) => x.id === to); while (up && up.id !== n.id) up = all.find((x) => x.id === up.to);
      if (to && !up && !n.more && !to.startsWith("m:") && n.id !== "root" && !n.id.startsWith("b:")) change(() => { if (n.mine) S.map.added.find((a) => `a:${a.id}` === n.id).to = to; else S.map.to[n.id] = to; }); else render(); };
    made.set(n.id, node); box.append(node);
  }
  after = () => {
    staged = ""; const room = box.parentNode, lay = (cols) => {
      const gapX = 46, gapY = 9, known = new Map(), add = (list) => list.reduce((h, c) => h + tall(c.id), 0);
      /** What hangs off a box, in one column or two. Whatever has more hanging off it goes on the outside. */
      const split = (id) => { const list = kids(id); if (cols < 2 || list.length < 4 || !id.startsWith("b:")) return [list]; const deep = list.filter((c) => kids(c.id).length), out = [[], [...deep]]; for (const c of list) if (!deep.includes(c)) out[add(out[0]) <= add(out[1]) ? 0 : 1].push(c); return out; };
      const tall = (id) => { if (!known.has(id)) known.set(id, Math.max(made.get(id).offsetHeight + gapY, ...split(id).map(add))); return known.get(id); };
      const at = new Map(), tops = kids("root"), sides = [[], []], sum = [0, 0];
      for (const [b, h] of tops.map((b) => [b, tall(b.id)]).sort((a, b) => b[1] - a[1])) { const s = sum[0] <= sum[1] ? 0 : 1; sides[s].push(b); sum[s] += h + 10; } sides.forEach((s) => s.sort((a, b) => tops.indexOf(a) - tops.indexOf(b)));
      const root = made.get("root"), rw = root.offsetWidth; at.set("root", [-rw / 2, -root.offsetHeight / 2]);
      sides.forEach((list, s) => {
        const put = (id, x, top) => { const d = made.get(id), h = tall(id), w = d.offsetWidth; at.set(id, [s ? -x - w : x, top + (h - gapY - d.offsetHeight) / 2]); let cx = x + w + gapX; for (const col of split(id)) { if (!col.length) continue; let cy = top + (h - add(col)) / 2; for (const c of col) { put(c.id, cx, cy); cy += tall(c.id); } cx += Math.max(...col.map((c) => made.get(c.id).offsetWidth)) + 14; } };
        let y = -(sum[s] - 10) / 2; for (const b of list) { put(b.id, rw / 2 + gapX + 14, y); y += tall(b.id) + 10; }
      });
    let [x0, y0, x1, y1] = [0, 0, 0, 0]; for (const [id, [x, y]] of at) { const d = made.get(id); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + d.offsetWidth); y1 = Math.max(y1, y + d.offsetHeight); }
    return { at, x0, y0, x1, y1, k: Math.min(room.clientWidth / (x1 - x0 + 24), (room.clientHeight || 500) / (y1 - y0 + 24), 1.7) }; };
    // four ways to arrange it: whichever makes the words biggest on this screen
    let best = null; for (const beside of [false, true]) for (const cols of [1, 2]) { box.classList.toggle("beside", beside); const l = lay(cols); if (!best || l.k > best.k * 1.02) best = { ...l, beside }; } box.classList.toggle("beside", best.beside);
    const { at, x0, y0, x1, y1, k } = best, W = room.clientWidth, H = room.clientHeight || 500; box.style.cssText = `width:${x1 - x0}px;height:${y1 - y0}px`;
    let zoom = k, tx = (W - (x1 - x0) * k) / 2, ty = Math.max(0, (H - (y1 - y0) * k) / 2); const small = matchMedia("(max-width:820px)").matches, open = !small && at.has(S.aim.open) && S.aim.open;
    if (open) { // a branch somebody tapped: come in close on it
      const ids = [open]; for (const id of ids) ids.push(...kids(id).map((c) => c.id)); const r = ids.map((id) => { const [x, y] = at.get(id), d = made.get(id); return [x - x0, y - y0, x - x0 + d.offsetWidth, y - y0 + d.offsetHeight]; }), [l, t, q, u] = [Math.min(...r.map((v) => v[0])), Math.min(...r.map((v) => v[1])), Math.max(...r.map((v) => v[2])), Math.max(...r.map((v) => v[3]))];
      zoom = Math.max(k, Math.min(W / (q - l + 90), H / (u - t + 40), 2.1)); tx = W / 2 - ((l + q) / 2) * zoom; ty = H / 2 - ((t + u) / 2) * zoom; if (room.lastChild !== box) room.lastChild.style[at.get(open)[0] > 0 ? "left" : "right"] = 0; // the empty corner is the one nearest the middle
    }
    box.dataset.k = zoom; const to = `translate(${tx}px,${ty}px) scale(${zoom})`; if (lens && lens !== to && !small) { box.style.transform = lens; box.getBoundingClientRect(); box.classList.add("glide"); } box.style.transform = to; lens = to;
    if (small) { box.style.transform = `scale(${Math.max(k, 0.55)})`; room.style.height = `${(y1 - y0) * Math.max(k, 0.55) + 20}px`; room.scrollLeft = ((x1 - x0) * Math.max(k, 0.55) - W) / 2; }
    let paths = ""; for (const [id, [x, y]] of at) { const d = made.get(id), n = all.find((q) => q.id === id); d.style.left = `${x - x0}px`; d.style.top = `${y - y0}px`; if (!n.to) continue; const p = made.get(n.to), [px, py] = at.get(n.to), left = x + d.offsetWidth / 2 < px + p.offsetWidth / 2, ax = (left ? px : px + p.offsetWidth) - x0, ay = py + p.offsetHeight / 2 - y0, bx = (left ? x + d.offsetWidth : x) - x0, by = y + d.offsetHeight / 2 - y0, mark = S.map.marks[id]; paths += `<path d="M${ax} ${ay}C${(ax + bx) / 2} ${ay} ${(ax + bx) / 2} ${by} ${bx} ${by}" stroke="${mark === "must" ? "#e9b92f" : hueOf(n)}" stroke-width="${mark === "must" ? 7 : n.to === "root" ? 5 : 2.6}" opacity="${mark === "wont" ? 0.18 : mark === "must" ? 1 : 0.65}"/>`; }
    wires.setAttribute("viewBox", `0 0 ${x1 - x0} ${y1 - y0}`); wires.innerHTML = paths;
  };
  const key = (kind, text) => el("span", {}, el("i", { class: `swatch ${kind}` }), text);
  return el("div", { class: "mind-page" }, el("div", { class: "key" }, key("must", "Must have"), key("nice", "Nice to have"), key("wont", "Won't do"), key("plain", "Not decided"), el("span", { class: "ring" }, key("now", "Typing adds to this one")), el("span", {}, el("span", { class: "hues" }, HUES.slice(0, 4).map((h) => el("i", { style: `background:${h}` }))), "Each color is one way to win")),
    el("div", { class: "mind-room" }, box, S.aim.open && el("button", { class: "whole", onclick: () => change(() => { S.aim.open = null; S.aim.node = null; }) }, "Whole map")));
}
let lens = "";

// --- The chair game --------------------------------------------------------------------------------------------------------------

const phases = () => S.game?.match ?? [{ name: "Auto", seconds: 15, auto: true, note: "" }, { name: "Teleop", seconds: 135, auto: false, note: "" }];
const newRun = () => change(() => { S.runs = [...S.runs.map((r) => ({ ...r, end: r.end || Date.now() })), { start: null, end: null, red: { who: ["", "", ""], n: {} }, blue: { who: ["", "", ""], n: {} } }]; });
function clockAt(m) {
  const list = phases(), total = list.reduce((n, p) => n + p.seconds, 0);
  if (!m.start) return { state: "ready", left: total, i: 0, p: list[0] };
  let into = Math.max(0, ((m.end || Date.now()) - m.start) / 1000); const left = total - into;
  for (let i = 0; i < list.length; i++) { if (into < list[i].seconds) return { state: m.end ? "over" : "running", left, i, p: list[i] }; into -= list[i].seconds; }
  return { state: "over", left: 0, i: list.length - 1, p: list.at(-1) };
}
const totalOf = (x) => Object.entries(x.n).reduce((sum, [k, n]) => { const [when, id] = k.split(":"), it = S.game?.scoring.find((y) => y.id === id); return sum + (it ? n * ((when === "auto" ? it.auto : it.teleop) ?? 0) : 0); }, 0);
function side(m, name) {
  const x = m[name];
  const count = (it, by) => change(() => {
    const c = clockAt(m), auto = `auto:${it.id}`, tele = `teleop:${it.id}`;
    let k = (c.state === "running" && c.p.auto && it.auto !== null) || it.teleop === null ? auto : tele;
    if (by < 0 && !x.n[k]) k = k === auto ? tele : auto;
    x.n[k] = Math.max(0, (x.n[k] || 0) + by);
  });
  return el("section", { class: "side", style: `background:var(--${name})` }, el("p", { style: "font-size:1.5em;font-weight:600" }, name === "red" ? "Red" : "Blue"), el("p", { class: "big num" }, String(totalOf(x))),
    m.start ? x.who.filter(Boolean).map((w) => el("p", {}, w)) : x.who.map((w, i) => el("input", { id: `who-${name}-${i}`, value: w, "aria-label": `${name} robot ${i + 1}`, placeholder: "What this robot can do", onchange: (e) => { x.who[i] = e.target.value; save(); } })),
    el("div", { class: "counts" }, (S.game?.scoring ?? []).map((it) => { const n = (x.n[`auto:${it.id}`] || 0) + (x.n[`teleop:${it.id}`] || 0); return m.start ? el("p", { class: "count" }, el("span", {}, it.name), el("b", { class: "num" }, String(n)), el("button", { "aria-label": `One less ${it.name}, ${name}`, onclick: () => count(it, -1) }, "−"), el("button", { "aria-label": `One more ${it.name}, ${name}`, onclick: () => count(it, 1) }, "+1"), Math.max(it.auto ?? 0, it.teleop ?? 0) <= 2 && el("button", { "aria-label": `Five more ${it.name}, ${name}`, onclick: () => count(it, 5) }, "+5")) : null; })));
}

// --- Robots: one each, then grouped, then the numbers --------------------------------------------------------------------

/** Everything has to work in the same match, so the odds multiply. `works` is how many matches out of 10 a part gets through. */
function sums(r) {
  const p = kept(r), odds = p.reduce((n, x) => (n * x.works) / 10, 1);
  return { motors: DRIVES[r.drive][1] + p.reduce((n, x) => n + x.motors, 0), fine: odds > 0 && odds < 0.05 ? "<1" : Math.round(odds * 10), points: Math.round(p.reduce((n, x) => n + (x.times * x.points * x.works) / 10, 0)) };
}
/** Each group's robot has every part its members have, once. Numbers already typed stay. */
function merge() {
  for (const c of S.crews) {
    const members = S.bots.filter((b) => b.group === c.id), have = [...new Set(members.flatMap((b) => b.parts))], r = c.robot; if (!members.length) continue;
    const old = new Map(r.parts.map((p) => [p.part, p])), was = r.of; r.parts = have.map((part) => old.get(part) ?? { part, motors: motorsOf(part), works: 8, times: 0, points: 0 });
    r.of = members.map((b) => b.id).join(); if (was !== r.of) { const n = (k) => members.filter((b) => b.drive === k).length; r.drive = Object.keys(DRIVES).sort((a, b) => n(b) - n(a))[0]; }
  }
  S.crews = S.crews.filter((c) => c.robot.name || S.bots.some((b) => b.group === c.id) || (c.robot.parts.length && !c.robot.of));
}
function newBot(name = "") { let id; change(() => { S.bots.push({ id: (id = newest = uid()), name: cap(name), drive: "tank", parts: [] }); }); editBot(id); }
// --- Live: students build at /kickoff, and the robots turn up here while they do ----------------------------------------------------------
let live = null, up = false, arrivals = null, unwatch = null, redraw = 0, roomAt = "";
/** The room opens the first time somebody gets to "Build robots". It's gone from the server a day after the board was last open. */
function goLive() { if (LIVE_HERE && !live) live = Live(localStorage, (ok) => { up = ok; if (ok) { if (S.room || building()) enter(); linkUp(); } if (building()) render(); }); }
const building = () => STEPS[S.step].name === "Build robots" || STEPS[S.step].name === "Group them";
async function enter() {
  S.room ||= { code: roomCode(), open: true }; const { code, open } = S.room, now = Date.now(), base = `rooms/${code}`;
  // Still there from before, or gone and made again with the same code, so students don't have to type a new one.
  let ok = await live.set(`${base}/meta/updatedAt`, now); if (ok === false) ok = await live.set(base, { meta: { host: live.uid, createdAt: now, updatedAt: now, open } }), ok && (roomAt = "");
  if (ok === false && S.room?.code === code) { S.room = null; return enter(); } // somebody else has that code
  if (!ok || S.room?.code !== code) return; keep(); if (roomAt !== code) { unwatch?.(); roomAt = code; unwatch = live.watch(`${base}/bots`, (v) => { arrivals = v; landed(); }); } if (building()) render();
}
setInterval(() => { if (up && S.room) live.set(`rooms/${S.room.code}/meta/updatedAt`, Date.now()); }, 10 * 60_000);
/** Put what came in on the board. A robot somebody changed here, or took off, stays that way. */
function landed() {
  if (!arrivals) return; let changed = false;
  for (const [id, v] of Object.entries(arrivals)) {
    if (!v || typeof v !== "object" || S.gone.includes(id)) continue; const r = fromRoom(v); r.name = cap(r.name); let b = S.bots.find((x) => x.live === id);
    if (!b) { if (S.bots.length >= 60) continue; S.bots.push((b = { id: (newest = uid()), live: id, ...r })); changed = true; }
    else if (!b.own && JSON.stringify([b.name, b.drive, b.parts]) !== JSON.stringify([r.name, r.drive, r.parts])) { Object.assign(b, r); changed = true; }
  }
  if (!changed) return; merge(); save(); clearTimeout(redraw); redraw = setTimeout(() => { if (building()) render(); }, 250);
}
function setOpen(open) { S.room.open = open; keep(); live.set(`rooms/${S.room.code}/meta/open`, open); render(); }
function leaveRoom() { if (S.room && up) live.set(`rooms/${S.room.code}`, null); unwatch?.(); unwatch = arrivals = null; roomAt = ""; }
/** The students' page with the room already filled in, as a QR code. Tap it to make it big enough for the back row. */
const joinCode = (code, how) => { const n = el(how.onclick ? "button" : "div", how); n.innerHTML = qr(`${location.origin}/kickoff#${code}`); return n; };
const bigCode = (code) => openBox("Scan to build a robot", el("div", { style: "text-align:center" }, joinCode(code, { class: "qr huge", role: "img", "aria-label": "QR code for the robot builder" }), el("p", { style: "font-size:1.5em;margin-top:.6em" }, "Or go to ", el("b", {}, `${location.host}/kickoff`), ", room ", el("b", { class: "lit" }, code))));
/** The robots, with how to get in above them when this board is live. */
function wall(robots) {
  goLive(); if (!LIVE_HERE) return fit(1.3, robots); if (up && !S.room) enter();
  const r = S.room; return el("div", { class: "live-wall" }, el("div", { class: "join" }, !up || !r ? el("p", { class: "quiet" }, "Connecting. Robots built here still work.")
    : r.open ? [el("p", {}, "Go to ", el("b", {}, `${location.host}/kickoff`)), el("p", {}, "Room ", el("b", { class: "big lit" }, r.code)), el("button", { onclick: () => setOpen(false) }, "Close the room"), joinCode(r.code, { class: "qr", "aria-label": "QR code for the robot builder. Make it bigger", title: "Make it bigger", onclick: () => bigCode(r.code) })]
    : [el("p", {}, "The room is closed. Nobody can change their robot now."), el("button", { class: "gold", onclick: () => setOpen(true) }, "Open it again")]), fit(1.3, robots));
}

// --- Claude's link: it puts the game on this board and reads what the room said, for as long as the owner wants ---------------------------
// The code is the whole key, and the Menu is on a projector, so it's copied and not shown. It lives in this browser; the server only has its hash.
const LINK = "kickoff-link", LINK_AT = "kickoff-link-at"; let linked = (() => { try { return localStorage.getItem(LINK) || ""; } catch { return ""; } })(), linkBase = "", linkWatch = null, linkTold = "", linkSoon = 0;
const hex = async (t) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");
async function linkUp() {
  if (!linked || !up) return false; const code = linked, base = `links/${await hex(code)}`, now = Date.now();
  let ok = await live.set(`${base}/meta/updatedAt`, now); if (ok === false) { linkTold = ""; ok = await live.set(base, { meta: { host: live.uid, createdAt: now, updatedAt: now } }); }
  if (!ok || linked !== code) return false;
  if (linkBase !== base) { linkWatch?.(); linkBase = base; linkTold = ""; linkWatch = live.watch(`${base}/game`, fromClaude); }
  linkSay(); return true;
}
/** A game from Claude. Each one counts once, so a game loaded by hand afterwards isn't put back by a reload. */
function fromClaude(v) {
  if (!v || typeof v.text !== "string") return; try { if (Number(localStorage.getItem(LINK_AT)) >= v.at) return; localStorage.setItem(LINK_AT, v.at); } catch {}
  let ok = true, say; try { useGame(readGame(v.text)); say = `${S.game.game} is in: ${S.game.field ? "the field is up and " : ""}${S.game.actions.length} cards are ready.`; render(); } catch { ok = false; say = "Claude sent a game file with a mistake in it. Nothing changed."; }
  note(say); live.set(`${linkBase}/seen`, { at: v.at, ok, note: say.slice(0, 300) });
}
function linkSay() { clearTimeout(linkSoon); linkSoon = setTimeout(async () => { if (!linkBase || !up) return; const text = `Step on screen: ${STEPS[S.step].name}\n${roomText()}`.slice(0, 100_000), base = linkBase; if (text === linkTold) return; if (await live.set(`${base}/room`, { text, at: Date.now() })) linkTold = text; }, 1500); }
setInterval(() => { if (up && linkBase) live.set(`${linkBase}/meta/updatedAt`, Date.now()).then((ok) => ok === false && linkUp()); }, 30_000);
const linkWords = () => `Kickoff board link code: ${linked}`;
async function linkOn() {
  const said = $("said"); if (!linked) { linked = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[n % 31]).join(""); try { localStorage.setItem(LINK, linked); localStorage.removeItem(LINK_AT); } catch {} goLive(); linkUp(); }
  try { await navigator.clipboard.writeText(linkWords()); openMenu(); $("said").textContent = "Link code copied. Paste it to Claude, and nobody else."; }
  catch { said.replaceChildren("Couldn't copy it. ", el("button", { onclick: () => openBox("Link code", el("textarea", { rows: 3, style: "width:100%", readonly: true, value: linkWords(), "aria-label": "Link code" })) }, "Show it on this screen")); }
}
function linkOff() { if (linkBase && up) live.set(linkBase, null); linkWatch?.(); linkWatch = null; linked = linkBase = linkTold = ""; try { localStorage.removeItem(LINK); localStorage.removeItem(LINK_AT); } catch {} openMenu(); $("said").textContent = "Claude is disconnected. The old code won't work again."; }

/** Typed on the "Build robots" step: one code, a whole list of them, or the name of a new robot. */
function addBots(t) {
  const { robots, bad } = fromLines(t); if (bad) { note(`${bad.toUpperCase()} has a typo in it. Check it with whoever built it.`); return false; }
  if (!robots.length) return void newBot(t); change(() => robots.forEach((r) => S.bots.push({ ...r, name: cap(r.name), id: (newest = uid()) })));
}
function editBot(id) {
  const b = S.bots.find((x) => x.id === id); if (!b) return; const canvas = el("canvas", { class: "shot" }), body = el("div", { class: "stack" }), odd = el("input", { maxlength: 40, placeholder: "Something we don't have? Type it, press Enter", "aria-label": "Something else on it" });
  const this_ = () => S.bots.find((x) => x.id === id), did = (fn) => { past.push(JSON.stringify(core())); fn(this_()); this_().own = true; merge(); save(); draw(); }, flip = (k) => did((b) => (b.parts = b.parts.includes(k) ? b.parts.filter((p) => p !== k) : [...b.parts, k]));
  odd.onkeydown = (e) => { if (e.key !== "Enter" || !odd.value.trim()) return; e.preventDefault(); flip(`x:${cap(odd.value.trim())}`); odd.value = ""; };
  const draw = () => { const b = this_(); if (!b) return; body.replaceChildren(el("h3", {}, "How it drives"), drivePicker(b.drive, (k) => did((b) => (b.drive = k)), pic), partPicker((k) => b.parts.includes(k), flip, pic), el("div", { class: "bar-of-buttons" }, b.parts.filter((p) => p.startsWith("x:") && !addedPart(p)).map((p) => el("button", { class: "gold", onclick: () => flip(p) }, partName(p), " ×")))); World?.portraits([{ canvas, kinds: looks(b), side: S.game?.field?.left || "blue", height: S.game?.robot?.height }]); };
  const name = el("input", { value: b.name, maxlength: 40, placeholder: "What's the robot called?", "aria-label": "Robot name", oninput: (e) => { Object.assign(this_(), { name: cap(e.target.value), own: true }); save(); } });
  openBox("Build a robot", el("div", { class: "stack" }, el("div", { class: "maker" }, World && canvas, el("div", { class: "stack" }, name, odd, el("p", { class: "bar-of-buttons" }, el("button", { class: "gold", onclick: () => newBot() }, "Next robot"), el("button", { class: "plain", onclick: () => { change(() => { const was = this_(); if (was?.live) S.gone.push(was.live); S.bots = S.bots.filter((x) => x.id !== id); merge(); }); $("box").close(); } }, "Take it off the board")))), body));
  draw(); name.focus();
}

// --- Boxes: menu, game file, rule check, numbers ---------------------------------------------------------------------------------------

function openBox(title, body) { const b = $("box"); b.replaceChildren(el("div", { style: "display:flex;justify-content:space-between;align-items:start;gap:1em;margin-bottom:1em" }, el("h2", { style: "font-size:1.8em" }, title), el("button", { onclick: () => b.close() }, "Done")), body); if (!b.open) b.showModal(); }
$("box").onclose = () => render();
function readGame(text) {
  const g = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  if (g.format !== 1 || !Array.isArray(g.actions) || !g.actions.length || !Array.isArray(g.scoring) || !Array.isArray(g.match)) throw new Error("not a game file");
  g.actions.forEach((a) => { a.how ||= []; a.words ||= []; a.how.forEach((h) => (h.words ||= [])); });
  g.limits ||= { motors: null, items: [] }; g.traps ||= []; g.places ||= []; if (!Array.isArray(g.field?.size) || !Array.isArray(g.field.parts)) delete g.field;
  return g.practice && !g.field ? JSON.parse($("practice").textContent) : g;
}
/** Cards that were already turned over stay up, as long as they keep their ids. */
function useGame(g) { S.game = g; S.name = g.game; Pics.use(g.piece); S.flipped = S.flipped.filter((id) => g.actions.some((a) => a.id === id)); save(); }
function takeGame(text) {
  try { useGame(readGame(text)); db?.doc("kickoff/game").set(clone(S.game)).catch(() => {}); openBox("Game file", el("p", { style: "font-size:1.3em" }, `${S.game.game} is loaded: ${S.game.actions.length} cards, all face down.`)); }
  catch { openLoad("That isn't a game file. Use the whole file, from the first { to the last }."); }
}
function openLoad(problem) {
  const paste = el("textarea", { rows: 5, style: "width:100%", placeholder: "Or paste it here", "aria-label": "Paste the game file" });
  openBox("Load a game", el("div", { class: "stack" }, problem && el("p", { class: "lit" }, problem), el("p", { class: "quiet" }, "What's in it stays hidden until you turn the cards over."), el("input", { type: "file", accept: ".json,application/json", "aria-label": "Choose the game file", onchange: async (e) => e.target.files[0] && takeGame(await e.target.files[0].text()) }), paste, el("p", { class: "bar-of-buttons" }, el("button", { class: "gold", onclick: () => takeGame(paste.value) }, "Load it"), el("button", { onclick: () => takeGame($("practice").textContent) }, "Practice with REBUILT"))));
}
/** The easy-to-miss rules, with a few true ones mixed in so nobody can just say false. */
function ruleCheck(n = 0) {
  const g = S.game; if (!g?.traps.length) return openBox("Rule check", el("p", {}, "This starts working once the game is loaded."));
  const yes = [...g.scoring.filter((s) => s.teleop).slice(0, 3).map((s) => ({ claim: `${s.name}: ${s.teleop} ${s.teleop === 1 ? "point" : "points"} after auto.`, truth: s.note || "Right there in the table.", rule: s.rule, ok: true })), ...(g.limits.motors ? [{ claim: `A robot can have ${g.limits.motors} motors, and not one more.`, truth: "Count them on your robot sheet.", rule: g.limits.items?.find((i) => /motor/i.test(i.name))?.rule, ok: true }] : [])];
  const list = []; g.traps.forEach((t, i) => { list.push(t); if (i % 2 === 0 && yes.length) list.push(yes.shift()); });
  const t = list[n], truth = el("p", { style: "font-size:1.5em", hidden: true }, el("b", { class: "lit" }, t.ok ? "True. " : "False. "), t.truth, " ", el("span", { class: "code" }, t.rule || ""));
  openBox(`Rule check ${n + 1} of ${list.length}`, el("div", { class: "stack", style: "gap:1.2em" }, el("p", { class: "big", style: "font-size:2.2em" }, t.claim), el("p", { class: "quiet" }, "True or false? Pick a side of the room. Then find the rule."), truth, el("p", { class: "bar-of-buttons" }, el("button", { class: "gold", onclick: () => (truth.hidden = false) }, "What the manual says"), n + 1 < list.length && el("button", { onclick: () => ruleCheck(n + 1) }, "Next one"))));
}
function numbers() {
  const g = S.game; if (!g) return openBox("The numbers", el("p", {}, "These show up once the game is loaded."));
  const row = (a, b, r) => el("tr", {}, el("td", {}, a), el("td", { class: "num" }, b), el("td", { class: "code" }, r || ""));
  openBox("The numbers", el("div", { class: "stack" }, el("p", {}, g.pitch), el("table", {}, el("tr", {}, ["Do this", "Auto", "Teleop", "Rule"].map((t) => el("th", {}, t))), g.scoring.map((s) => el("tr", {}, el("td", {}, s.name, s.note && el("small", { class: "quiet", style: "display:block" }, s.note)), el("td", { class: "num" }, String(s.auto ?? "–")), el("td", { class: "num" }, String(s.teleop ?? "–")), el("td", { class: "code" }, s.rule || "")))),
    el("table", {}, (g.ranking || []).map((r) => row(`${r.name}: ${r.needs}`, `${r.points} RP`, r.rule)), (g.limits.items || []).map((l) => row(l.name, l.value, l.rule))), el("p", { class: "quiet" }, g.source)));
}
const localTime = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
function openMenu() {
  const field = (label, props) => el("label", {}, label, " ", el("input", props)), go = (i) => () => { note(""); change(() => (S.step = i)); $("box").close(); };
  openBox("Menu", el("div", { class: "stack" },
    el("p", { class: "bar-of-buttons" }, STEPS.map(({ name }, i) => el("button", { class: i === S.step ? "gold" : "", onclick: go(i) }, `${i + 1}. ${name}`))),
    el("p", { class: "bar-of-buttons" }, el("button", { onclick: () => ruleCheck() }, "Rule check"), el("button", { onclick: numbers }, "The numbers"), el("button", { onclick: () => openLoad() }, S.game ? "Load another game" : "Load a game"), !db && el("button", { onclick: copyRoom }, "Copy the room for Claude"), el("button", { onclick: () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => note("Press F11 for full screen.")); $("box").close(); } }, "Full screen")),
    LIVE_HERE && el("p", { class: "bar-of-buttons" }, el("button", { onclick: linkOn }, linked ? "Copy the link code again" : "Connect Claude"), linked && el("button", { class: "plain", onclick: linkOff }, "Disconnect Claude")),
    LIVE_HERE && linked && el("p", { class: "quiet" }, "Claude can put the game on this board and read what the room said."),
    db && el("p", { class: "quiet" }, "Claude can read this board. Ask it to put the game in, fix the list or write up the day."),
    field("The game", { value: S.name, onchange: (e) => { S.name = e.target.value.trim(); save(); } }),
    field("The reveal starts", { type: "datetime-local", value: localTime(S.revealAt), onchange: (e) => { if (e.target.value) { S.revealAt = +new Date(e.target.value); save(); } } }),
    sample && el("label", {}, el("input", { type: "checkbox", checked: S.draw, onchange: (e) => { S.draw = e.target.checked; save(); if (S.draw) sample("Reply with OK.", { modelTier: "quick" }).then(() => { $("said").textContent = "On. Claude draws the ideas the board has no picture for."; drawAll(); }, () => { S.draw = e.target.checked = false; save(); $("said").textContent = "Claude wasn't allowed to, so it's off."; }); } }), " Let Claude draw ideas the board has no picture for"),
    el("details", {}, el("summary", { class: "lit", style: "cursor:pointer" }, "How to drive it"), el("ul", { class: "rows", style: "margin-top:.5em" }, ["Type what they said. Enter puts it up.", "Up arrow brings back the last line, to fix a typo.", "Click an idea for a +1. The × takes it down. Undo takes back anything.", "On the 3D field, drag to look around and scroll to come closer.", "On the strategy map, tap a way to win to zoom in on it. Drag a box to move it.", "A clicker or the Page Down key goes to the next step."].map((t) => el("li", {}, t)))),
    el("p", { class: "bar-of-buttons" }, el("button", { class: "plain", onclick: (e) => { const b = e.target; if (b.dataset.sure) { startOver(); $("box").close(); } else { b.dataset.sure = 1; b.textContent = "Yes, clear the board"; b.className = "gold"; } } }, "Start over")),
    el("p", { id: "said", class: "lit", role: "status" })));
}
/** The real game stays on; a practice one goes. */
function startOver() {
  const game = S.game && !S.game.practice ? S.game : null;
  if (S.game?.practice) db?.doc("kickoff/game").delete().catch(() => {});
  leaveRoom(); past.length = 0; S = { ...fresh(), game, name: game?.game ?? fresh().name, at: S.at };
  if (up) enter();
  for (const id of Object.keys(drawings)) { delete drawings[id]; db?.doc(`pics/${id}`).delete().catch(() => {}); }
  for (const k of NAMES) seen[k] = ""; save(); render();
}

/** Everything the room said, as text. On a claude.ai link Claude can read it for itself. */
function roomText() {
  const out = [`# ${S.name || "Kickoff"}: what the room said`], sec = (t, rows) => { if (rows.length) out.push("", `## ${t}`, ...rows.map((r) => `- ${r}`)); }, card = (id) => S.game?.actions.find((a) => a.id === id)?.name;
  sec("What a robot can do", byPlus(S.ideas).flatMap((i) => [`${i.text} (+${i.plus})${S.game ? (cardOf(i) ? ` = the AI's "${card(cardOf(i))}"` : " = NOT ON THE AI'S LIST") : ""}`, ...i.hows.map((h) => `  how: ${h.text}`)]));
  if (S.game) sec("Cards the room missed", S.game.actions.filter((a) => isUp(a) && !foundBy(a).length).map((a) => a.name));
  sec("Challenges to the AI", S.challenges.map((c) => `"${card(c.card)}": ${c.text}. ${c.right === null ? "Not settled yet" : c.right ? "The room says the AI was wrong" : "The room says the AI was right"}`));
  sec("Chair game", S.runs.filter((r) => r.start).map((r, i) => `Match ${i + 1}: red ${totalOf(r.red)} (${r.red.who.filter(Boolean).join("; ")}), blue ${totalOf(r.blue)} (${r.blue.who.filter(Boolean).join("; ")})`));
  sec("What playing it taught us", S.lessons.map((l) => l.text));
  sec("Robots, one each", S.bots.map((b) => { const g = S.crews.findIndex((c) => c.id === b.group); return `${b.name || "No name"}: ${[DRIVES[b.drive][0], ...b.parts.map(partName)].join(", ")}${g >= 0 ? ` (in "${botName(g)}")` : ""}`; }));
  sec("The groups' robots", S.crews.map((c, i) => { const r = c.robot, m = sums(r), gone = r.parts.filter((p) => p.cut); return `${botName(i)}: ${DRIVES[r.drive][0]}; ${kept(r).map((p) => `${partName(p.part)}, ${p.motors} motor${p.motors === 1 ? "" : "s"}, breaks in ${Math.round((10 - p.works) * 10) / 10} of 10 matches`).join("; ")}.${gone.length ? ` Cut: ${gone.map((p) => partName(p.part)).join(", ")}.` : ""} ${m.motors} motors, nothing breaks in ${m.fine} of 10 matches, about ${m.points} points. Picked by ${r.picks}.`; }));
  sec("The articles", S.articles.map((a) => a.text));
  const all = nodes(), tree = (id, d) => all.filter((n) => n.to === id).flatMap((n) => [`${"  ".repeat(d)}${n.text}${S.map.marks[n.id] ? ` [${COLUMNS[S.map.marks[n.id]]}]` : ""}`, ...tree(n.id, d + 1)]);
  if (S.ideas.length || S.map.added.length) sec("Strategy map: how do we win?", tree("root", 0));
  const s = S.strategy; if (s.plan) sec("The strategy", [s.plan, `Hands, 0 to 5: ${s.votes.join(" ")}${s.locked ? ". Locked in" : ""}`]);
  return out.join("\n");
}
async function copyRoom() {
  const text = roomText();
  try { await navigator.clipboard.writeText(text); $("said").textContent = "Copied. Paste it to Claude."; }
  catch { openBox("Copy this for Claude", el("textarea", { rows: 16, style: "width:100%", value: text, "aria-label": "What the room said" })); }
}
function printSheet() {
  $("sheet").replaceChildren(el("h1", {}, S.name || "Kickoff"), el("h2", {}, "Our articles"), el("ol", {}, S.articles.map((a) => el("li", {}, a.text))), el("h2", {}, "Sign it. What do you want to own?"), el("div", { class: "sign" }, Array.from({ length: 30 }, () => el("div", {}, "name, and what you'll own"))));
  print();
}

// --- A pretend team, to see every step with something on it ---------------------------------------------------------------------------------

function pretend() {
  useGame(readGame($("practice").textContent)); db?.doc("kickoff/game").set(clone(S.game)).catch(() => {});
  const idea = ([text, plus = 0, hows = []]) => ({ id: uid(), text, plus, hows: hows.map((t) => ({ id: uid(), text: t, plus: 0 })) });
  change(() => {
    S.ideas = [["Shoot balls into the hub", 7, ["Spinning flywheel", "Leaf blower"]], ["Play defense", 3, ["Heavy and low"]], ["Steal balls from their side", 3, ["Long pusher arm"]], ["Climb the tower", 5, ["Hook on a winch", "Two arms like monkey bars"]], ["Pick balls up off the floor", 4, ["Roller over the bumper", "Giant scoop"]], ["Go under the trench", 2, ["Make the whole robot short"]], ["Score in auto", 2], ["Clear a path for a teammate", 2], ["Drive over the bump", 1, ["Bigger wheels"]], ["Dump a whole load at once", 1, ["Tipping bucket"]]].map(idea);
    S.flipped = S.game.actions.slice(0, 4).map((a) => a.id).concat("climb-low"); S.focus = "climb-low"; S.challenges = [{ card: "climb-low", text: "It says 10 points, but it's 15 in auto. Table 6-4.", right: null }];
    S.runs = [{ start: null, end: null, red: { who: ["Climb with a hook, scoop balls", "Dump a bucket", "Defense"], n: {} }, blue: { who: ["Leaf blower into the hub", "Under the trench, shoot", "Monkey-bar climb"], n: {} } }];
    S.lessons = [["Everyone went for the same balls"], ["Getting back took longer than shooting"]].map(idea);
    const A = crew("The shooters"), B = crew("Dump and hang"), C = crew("The thieves"), one = (name, drive, parts, g) => ({ id: uid(), name, drive, parts, group: g?.id });
    S.bots = [one("Barnacle Bill", "swerve", ["roller", "hopper", "flywheel", "ladder"], A), one("Turret Syndrome", "swerve", ["roller", "conveyor", "flywheel", "turret"], A), one("Big Gulp", "tank", ["scoop", "hopper", "catapult", "elevator"], A), one("Plan B", "tank", ["scoop", "dumper", "winch"], B), one("Tips Over", "tank", ["roller", "hopper", "dumper", "winch"], B), one("Ball Thief", "swerve", ["pusher", "low", "roller"], C), one("Flat Stanley", "tank", ["low", "pusher"], C), one("Octopus", "swerve", ["claw", "arm", "ladder", "x:Net launcher"]), one("The Brick", "tank", ["pusher", "bigwheels"])];
    S.crews = [A, B, C]; merge(); const typed = (c, part, v) => Object.assign(c.robot.parts.find((p) => p.part === part), v); typed(A, "flywheel", { times: 60, points: 1 }); typed(A, "ladder", { works: 5, times: 1, points: 30 }); typed(A, "roller", { works: 9 }); typed(A, "turret", { works: 6 }); typed(B, "dumper", { works: 9, times: 40, points: 1 }); typed(B, "winch", { works: 9, times: 1, points: 10 }); [5, 11, 3].forEach((n, i) => (S.crews[i].robot.picks = n));
    S.articles = [["Nobody sits out"], ["We read the rule before we argue about it"], ["Every idea gets a fair test"], ["We build a robot we can finish"]].map(idea);
    const id = (t) => `i:${S.ideas.find((i) => i.text === t).id}`, how = (t) => `h:${S.ideas.flatMap((i) => i.hows).find((h) => h.text === t).id}`;
    S.map = { to: {}, added: [{ id: uid(), text: "Park right against it", to: id("Shoot balls into the hub"), plus: 0 }, { id: uid(), text: "Fill up while it's off", to: "b:Never run out of fuel", plus: 0 }], marks: { [id("Shoot balls into the hub")]: "must", [how("Spinning flywheel")]: "must", [id("Pick balls up off the floor")]: "must", [how("Roller over the bumper")]: "must", [id("Climb the tower")]: "nice", [id("Steal balls from their side")]: "wont" } };
    S.strategy = { plan: "Score close to the hub, every time, and hang in every match.", votes: [0, 0, 1, 4, 9, 5], locked: false };
    S.field = { bots: null, lines: [[[110, 158], [150, 218], [230, 218], [318, 190], [330, 120], [250, 98], [140, 98], [112, 128]]] }; S.aim = {};
    S.step = 1;
  });
  note("A made-up team. Start over in the Menu clears it.");
}

// --- Wiring -----------------------------------------------------------------------------------------------------------------------------------

let newest = null, fixing = null, last = null;
function render() {
  const step = STEPS[S.step], hint = step.hint?.() ?? "";
  $("game").textContent = [S.name, S.game?.practice && "practice"].filter(Boolean).join(" · "); $("title").textContent = step.name; $("ask").textContent = step.ask();
  const f = document.activeElement, was = $("main").contains(f) && f.id && "selectionStart" in f ? [f.id, f.value, f.selectionStart, f.selectionEnd] : null;
  fits.length = 0; after = null; $("main").className = [0, 1, 6].includes(S.step) ? "wide" : ""; $("main").replaceChildren(VIEWS[S.step]()); fitAll(); after?.();
  if (was && $(was[0])) { const n = $(was[0]); n.focus(); n.value = was[1]; n.setSelectionRange(was[2], was[3]); }
  $("form").hidden = !hint; $("say").placeholder = hint;
  $("back").disabled = S.step === 0; $("next").disabled = S.step === STEPS.length - 1; newest = null; tick();
}
$("form").onsubmit = (e) => {
  e.preventDefault(); const line = $("say").value.trim(); if (!line) return;
  if (fixing) { change(() => (fixing.text = cap(line))); fixing = null; } else if (STEPS[S.step].add?.(line) === false) return;
  $("say").value = "";
};
$("say").onpaste = (e) => { const t = e.clipboardData?.getData("text") ?? ""; if (!/\n/.test(t.trim())) return; e.preventDefault(); $("say").value += t.trim().replace(/\s*\n\s*/g, ", "); };
$("say").onkeydown = (e) => { if (e.key === "ArrowUp" && !$("say").value && last) { e.preventDefault(); fixing = last; $("say").value = last.text; } if (e.key === "Escape") { $("say").value = ""; fixing = null; } };
const go = (by) => { const to = S.step + by; if (to >= 0 && to < STEPS.length) { fixing = last = null; note(""); change(() => (S.step = to)); } };
$("back").onclick = () => go(-1); $("next").onclick = () => go(1); $("menu").onclick = openMenu; $("undo").onclick = undo;
$("mins").onclick = () => change(() => (S.timerEnd = S.timerEnd > Date.now() ? 0 : Date.now() + STEPS[S.step].mins * 60_000));
$("sound").onclick = () => { if (audio) { audio.close(); audio = null; } else { audio = new AudioContext(); tone(660, 0, 0.12); } $("sound").setAttribute("aria-pressed", String(!!audio)); };
addEventListener("keydown", (e) => {
  if ($("box").open || document.body.inert) return;
  if (e.key === "PageDown" || e.key === "PageUp") { e.preventDefault(); return go(e.key === "PageDown" ? 1 : -1); }
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
  if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); return undo(); }
  if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1);
  else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !$("form").hidden) $("say").focus(); // just start typing
});
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", async (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) takeGame(await f.text()); });
let was = "", ringing = false;
function tick() {
  const left = (S.timerEnd - Date.now()) / 1000;
  $("timer").textContent = left > 0 ? mmss(left) : left > -5 ? "Time" : ""; $("timer").classList.toggle("lit", left < 10);
  $("mins").textContent = left > 0 ? "Stop timer" : `${STEPS[S.step].mins} min timer`;
  if (left > 0) ringing = true; else if (ringing) { ringing = false; if (left > -5) play.phase(); }
  if ($("count")) { const s = (S.revealAt - Date.now()) / 1000, h = Math.floor(s / 3600); if (s <= 0) render(); else $("count").textContent = h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? `${h}:${mmss(s % 3600).padStart(5, "0")}` : mmss(s); }
  if ($("phase-name") && S.game) {
    const list = S.game.match, total = list.reduce((n, p) => n + p.seconds, 0), now = Date.now(); if (film.on) { film.t = Math.min(total, film.t + ((now - film.at) / 1000) * 8); film.at = now; if (film.t >= total) film.on = false; }
    let t = film.t, i = 0; while (i < list.length - 1 && t >= list[i].seconds) t -= list[i++].seconds;
    $("phase-name").textContent = list[i].name; $("phase-note").textContent = list[i].note || ""; $("film").textContent = film.on ? "Pause" : film.t >= total ? "Play it again" : "Play the match"; $("head").style.left = `${(100 * film.t) / total}%`;
    if (film.i !== i) { film.i = i; World?.light(list[i].lit ?? null); }
  }
  const m = S.runs.at(-1);
  if (m && $("clock")) {
    const c = clockAt(m); $("clock").textContent = mmss(c.left); $("phase").textContent = c.state === "ready" ? "Get set" : c.state === "over" ? "Match over" : c.p.name; $("phasenote").textContent = c.state === "running" ? c.p.note || "" : "";
    const now = c.state === "running" ? `${c.i}:${c.left <= 3 ? Math.ceil(c.left) : ""}` : c.state;
    const old = was; was = now;
    if (old !== now && old) { if (c.state === "over" && old.includes(":")) { play.end(); render(); } else if (old.includes(":") && now.includes(":")) (old[0] === now[0] ? play.tick : play.phase)(); }
  }
}
function start(kept) {
  try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch {}
  if (kept?.S) S = { ...S, ...kept.S };
  tidy(); for (const k of NAMES) seen[k] = canon(cut(k));
  render(); setInterval(tick, 200); connect(); if (linked) goLive();
}
// When Claude updates the page, whoever has it open keeps their place.
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ S: clone(S) }));
if (hot?.ready) hot.ready(start); else start(hot?.data);