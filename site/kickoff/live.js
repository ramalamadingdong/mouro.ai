// --- Live robots: a small client for mouro.ai's realtime server (see server/src/server.js for the protocol). --------------------------
// No login. The server hands each browser a random id, which only decides who may change which robot.
// Off everywhere but under /kickoff on a web server, so the same files also work as a page on their own.

const LIVE_HERE = /^https?:$/.test(location.protocol) && /^\/kickoff(\/|$)/.test(location.pathname);
const ROOM_CODE = /^[A-HJKMNP-Z2-9]{5}$/;
const roomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (n) => "ABCDEFGHJKMNPQRSTUVWXYZ23456789"[n % 31]).join("");

/** `store` keeps the id: localStorage for the board, sessionStorage for students, so every tab is its own student.
 *  `changed(up)` runs whenever the connection comes or goes. */
function Live(store, changed) {
  const KEY = "kickoff-id", watching = new Map(), waiting = new Map(); let ws = null, uid = null, ids = 0, tries = 0;
  const post = (m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));
  const open = () => {
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/rt`); const mine = ws;
    let token; try { token = store.getItem(KEY) || undefined; } catch {}
    mine.onopen = () => post({ op: "hello", db: "kickoff", token });
    mine.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.op === "welcome") { uid = m.uid; tries = 0; try { store.setItem(KEY, m.token); } catch {} changed(true); for (const [sid, w] of watching) post({ op: "sub", sid, path: w.path }); }
      else if (m.op === "value") watching.get(m.sid)?.fn(m.value);
      else if (m.op === "cancel") watching.get(m.sid)?.fn(null);
      else if (waiting.has(m.id)) { waiting.get(m.id)(m.ok === true); waiting.delete(m.id); }
    };
    mine.onclose = () => { if (ws !== mine) return; uid = null; for (const done of waiting.values()) done(null); waiting.clear(); changed(false); setTimeout(open, Math.min(8000, 400 * 2 ** tries++) * (0.7 + Math.random() * 0.6)); };
  };
  open();
  return {
    get uid() { return uid; },
    /** true if it was saved, false if the rules said no, null if the connection was down. */
    set(path, value) { return new Promise((done) => { if (!uid) return done(null); const id = ++ids; waiting.set(id, done); post({ id, op: "set", path, value }); }); },
    /** Calls fn with what's there now and after every change. Returns a function that stops it. */
    watch(path, fn) { const sid = ++ids; watching.set(sid, { path, fn }); if (uid) post({ op: "sub", sid, path }); return () => { watching.delete(sid); post({ op: "unsub", sid }); }; },
    /** Become somebody new. */
    renew() { try { store.removeItem(KEY); } catch {} ws?.close(); },
  };
}
/** A robot the way it's stored in the room, and back. */
const toRoom = (r) => ({ name: r.name, drive: r.drive, parts: r.parts.filter((p) => p in PARTS).join(","), odd: r.parts.filter((p) => p.startsWith("x:")).map((p) => p.slice(2)).slice(0, 6).join("|") });
const fromRoom = (v) => ({ name: String(v.name ?? "").slice(0, 40), drive: v.drive in DRIVES ? v.drive : "tank", parts: [...new Set([...String(v.parts ?? "").split(",").filter((p) => Object.hasOwn(PARTS, p)), ...String(v.odd ?? "").split("|").filter(Boolean).slice(0, 6).map((o) => `x:${o.slice(0, 40)}`)])] });
