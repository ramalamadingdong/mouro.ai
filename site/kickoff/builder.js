// --- The students' builder: pictures and ideas, no numbers. In a room, the robot is on the big screen while it's being built. Without one, a short code gets it there. ---------------------------
function el(tag, props, ...kids) { const n = document.createElement(tag); for (const [k, v] of Object.entries(props || {})) { if (v === undefined || v === null || v === false) continue; if (k.startsWith("on")) n[k] = v; else if (k === "value") n.value = v; else n.setAttribute(k, v === true ? "" : v); } for (const k of kids.flat(3)) if (k !== null && k !== undefined && k !== false && k !== "") n.append(k); return n; }
const pic = (id) => { const n = el("span", { class: "pic" }); n.innerHTML = Pics.svg(id); return n; }; // our own drawings only, never anything typed
const KEY = "robot-builder", fresh = () => ({ name: "", drive: "tank", parts: [], room: "", slot: 0 }); let R = fresh(), armed = false;
try { R = { ...R, ...JSON.parse(sessionStorage.getItem(KEY) || "{}") }; } catch {}
const clean = (t) => t.replace(/[,;+\n]/g, " ").replace(/\s+/g, " ").trimStart().slice(0, 40), low = (t) => t.toLowerCase();
/** An idea we have no part for still shows up as something, if its words match a part we know. */
const guess = (t) => Pics.mechanisms.find((m) => m.words.some((w) => low(t).includes(w)))?.id;
const looks = () => R.parts.map((p) => (p.startsWith("x:") ? addedPart(p)?.looks ?? guess(p.slice(2)) : p)).filter(Boolean).concat(R.drive);
const canvas = el("canvas", { class: "shot", role: "img", "aria-label": "Your robot" }), code = el("p", { class: "code" }), line = el("p", { class: "quiet" }), picks = el("div", { class: "right" }), copied = el("span", { class: "quiet", role: "status" });
const name = el("input", { value: R.name, maxlength: 40, placeholder: "The robot's name (not yours)", "aria-label": "Robot name", autocomplete: "off", oninput: () => { R.name = clean(name.value); show(); } });
const odd = el("input", { maxlength: 40, placeholder: "An idea we don't have a part for", "aria-label": "Your own idea", autocomplete: "off", onkeydown: (e) => { if (e.key === "Enter") addOdd(); } });
const flip = (k) => { R.parts = R.parts.includes(k) ? R.parts.filter((p) => p !== k) : [...R.parts, k]; show(true); };
const addOdd = () => { const t = clean(odd.value).trim(); if (!t) return; odd.value = ""; if (!R.parts.includes(`x:${t}`)) flip(`x:${t}`); };
const again = el("button", { onclick: () => { if (!armed) { armed = true; again.textContent = "Yes, clear this one"; return; } armed = false; again.textContent = "Start a new robot"; R = { ...fresh(), room: R.room, slot: (R.slot + 1) % 10 }; if (R.slot === 0) live?.renew(); name.value = ""; show(true); scrollTo(0, 0); } }, "Start a new robot");
// --- The room ---
let live = null, up = false, open = null, unwatch = null, sent = "", later = 0; // open: true, false, or null when there's no such room
const ticket = el("div", { class: "ticket", role: "status" }), codeBox = el("input", { maxlength: 5, placeholder: "Room code", "aria-label": "Room code", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", onkeydown: (e) => e.key === "Enter" && join() });
function enter() { if (!LIVE_HERE || !R.room) return; live ??= Live(sessionStorage, (ok) => { up = ok; sent = ""; if (ok) send(); tell(); }); unwatch?.(); open = undefined; unwatch = live.watch(`rooms/${R.room}/meta/open`, (v) => { open = v; if (v) { sent = ""; send(); } tell(); }); }
function join() { const c = codeBox.value.trim().toUpperCase(); if (!ROOM_CODE.test(c)) { wrong.textContent = "It's five letters and numbers, on the big screen."; return; } wrong.textContent = ""; R.room = c; enter(); tell(); show(); }
const wrong = el("p", { class: "quiet" });
/** The backup, one tap away whatever the room is doing. The board may be the one that can't connect, and then there's no room code to type. */
const backup = el("details", { style: "margin-top:.9em" }, el("summary", {}, "Not live? Use a robot code"));
/** Sends the robot a moment after the last change, once there's something on it. */
function send() {
  clearTimeout(later); later = setTimeout(async () => {
    if (!up || !open || (!R.parts.length && !R.name.trim())) return; const v = toRoom({ ...R, name: R.name.trim() }), now = JSON.stringify([v, R.slot]); if (now === sent) return;
    sent = now; if ((await live.set(`rooms/${R.room}/bots/${live.uid}_${R.slot}`, { ...v, at: Date.now() })) !== true) { sent = ""; tell(); }
  }, 200);
}
function tell() {
  const plain = !LIVE_HERE || (R.room && (open === undefined || (open === true && !up)));
  const byCode = [el("p", {}, "Done? Give this code to the person typing."), code, line, el("div", { class: "row", style: "margin-top:.7em" }, copy, copied)], other = el("button", { onclick: () => { unwatch?.(); unwatch = null; R.room = ""; open = null; tell(); show(); } }, "Different room");
  const ask = [el("p", {}, "Get your robot on the big screen"), el("div", { class: "join" }, codeBox, el("button", { class: "gold", onclick: join }, "Join")), wrong];
  if (!plain) backup.replaceChildren(backup.firstChild, ...byCode);
  ticket.replaceChildren(...(!LIVE_HERE ? byCode : !R.room ? ask
    : open === true && up ? [el("p", {}, el("span", { class: "dot" }), el("b", {}, "You're on the big screen")), el("p", { class: "quiet" }, "It changes up there as you build.")]
    : open === false ? [el("p", {}, el("b", {}, "The room is closed")), el("p", { class: "quiet" }, "Your robot is still here, but changes stay on this screen.")]
    : open === null ? [el("p", {}, el("b", {}, `No room called ${R.room}`)), el("p", { class: "quiet" }, "Check the code on the big screen."), other]
    : [el("p", { class: "quiet" }, "Connecting. Keep building, it'll catch up."), ...byCode]), ...(plain ? [] : [backup]), el("div", { class: "row", style: "margin-top:.7em" }, again));
}
function show(body) {
  try { sessionStorage.setItem(KEY, JSON.stringify(R)); } catch {} code.textContent = toCode(R); line.textContent = toLine(R); copied.textContent = ""; send();
  if (!body) return; const f = document.activeElement?.textContent;
  picks.replaceChildren(el("section", {}, el("h2", {}, "How does it drive?"), drivePicker(R.drive, (k) => { R.drive = k; show(true); }, pic)), el("section", {}, el("h2", {}, "What's on it? Tap to add, tap again to take off."), partPicker((k) => R.parts.includes(k), flip, pic)),
    el("section", {}, el("h2", {}, "Anything else?"), el("div", { class: "row" }, el("div", { style: "flex:1 1 16em" }, odd), el("button", { onclick: addOdd }, "Add it")), el("div", { class: "row", style: "margin-top:.6em" }, R.parts.filter((p) => p.startsWith("x:") && !addedPart(p)).map((p) => el("button", { class: "gold", "aria-label": `Take off ${partName(p)}`, onclick: () => flip(p) }, partName(p), " ×")))));
  if (f) [...picks.querySelectorAll("button")].find((b) => b.textContent === f)?.focus({ preventScroll: true });
  World?.portraits([{ canvas, kinds: looks(), side: "blue", height: 30 }]);
}
const copy = el("button", { class: "gold", onclick: () => navigator.clipboard?.writeText(toLine(R)).then(() => (copied.textContent = "Copied"), () => (copied.textContent = "Read it out instead")) }, "Copy");
document.getElementById("app").append(el("div", { class: "left" }, el("h1", {}, "Build a robot"), World && canvas, name, ticket), picks);
if (ROOM_CODE.test(location.hash.slice(1).toUpperCase())) { R.room = location.hash.slice(1).toUpperCase(); history.replaceState(null, "", location.pathname); }
codeBox.value = R.room; enter(); tell(); show(true);
