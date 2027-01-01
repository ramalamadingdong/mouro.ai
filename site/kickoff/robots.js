// --- What a robot can be made of. The board and the students' builder share this file. -------------------------------------------------

const DRIVES = { swerve: ["Swerve", 8, "Goes any direction"], tank: ["Tank drive", 4, "Simple and strong"], kit: ["Kit drive base", 4, "Comes in the kit"] };
/** Name, motors it usually takes, the job it does. The order is part of the robot codes: only ever add to the end. */
const PARTS = { roller: ["Roller", 1, "get"], scoop: ["Scoop", 1, "get"], claw: ["Claw", 1, "get"], suction: ["Suction cup", 1, "get"], hopper: ["Hopper", 0, "hold"], funnel: ["Funnel", 0, "hold"], conveyor: ["Conveyor", 1, "move"], arm: ["Arm", 1, "move"], elevator: ["Elevator", 2, "move"], flywheel: ["Flywheel", 2, "score"], turret: ["Turret", 1, "score"], catapult: ["Catapult", 1, "score"], dumper: ["Dumper", 1, "score"], winch: ["Hook and winch", 1, "climb"], ladder: ["Climbing hooks", 2, "climb"], pusher: ["Pusher", 0, "other"], low: ["Low frame", 0, "other"], bigwheels: ["Big wheels", 0, "other"] };
const JOBS = { get: "Gets pieces", hold: "Holds them", move: "Moves them up", score: "Scores", climb: "Climbs", other: "Something else" };
/** A part is one of the kinds above, or "x:" and whatever they called it. */
const partName = (p) => (p.startsWith("x:") ? p.slice(2) : SEASON.names[p] ?? PARTS[p]?.[0] ?? p);
/** A part added for this year (season.js), if that's what it is. It travels as "x:" and its name, so codes and rooms need no change. */
const addedPart = (p) => (p.startsWith("x:") ? SEASON.add.find((a) => a.name.toLowerCase() === p.slice(2).toLowerCase()) : undefined);
const jobOf = (p) => PARTS[p]?.[2] ?? addedPart(p)?.job ?? "other";
const motorsOf = (p) => PARTS[p]?.[1] ?? addedPart(p)?.motors ?? 1;

/** A robot as five characters, so it can get from a student's screen to the board with no server in between: four for what's
 *  on it, and a digit that catches a mistyped one. No 0, O, 1 or I. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codeEnd = (four) => String(2 + ([...four].reduce((n, c, i) => n + (i * 2 + 1) * ALPHABET.indexOf(c) + (ALPHABET.indexOf(c) >> 2), 0) % 8));
function toCode(r) {
  let n = Math.max(0, Object.keys(DRIVES).indexOf(r.drive)); Object.keys(PARTS).forEach((k, i) => { if (r.parts.includes(k)) n += 2 ** (i + 2); });
  let four = ""; for (let i = 0; i < 4; i++) { four += ALPHABET[n % 32]; n = Math.floor(n / 32); } return four + codeEnd(four);
}
/** The robot a code stands for, null if it isn't one, or false if it looks like one with a typo in it. */
function fromCode(text) {
  const c = text.toUpperCase(); if (!/^[A-HJ-NP-Z2-9]{4}[2-9]$/.test(c)) return null; if (codeEnd(c.slice(0, 4)) !== c[4]) return false;
  let n = [...c.slice(0, 4)].reduce((n, ch, i) => n + ALPHABET.indexOf(ch) * 32 ** i, 0); const drive = Object.keys(DRIVES)[n % 4]; n = Math.floor(n / 4); return drive ? { drive, parts: Object.keys(PARTS).filter((_, i) => Math.floor(n / 2 ** i) % 2) } : false;
}
/** One line for one robot: its code, its name, then anything there was no part for. "K7MB2 Barnacle Bill + net launcher" */
const toLine = (r) => [[toCode(r), r.name].filter(Boolean).join(" "), ...r.parts.filter((p) => p.startsWith("x:")).map((p) => p.slice(2))].join(" + ");
/** As many robots as there are in the text. `bad` is the first code with a typo. */
function fromLines(text) {
  const out = []; let bad = "";
  for (const line of text.split(/[\n,;]+/).map((l) => l.trim()).filter(Boolean)) { const [first, ...rest] = line.split(/\s+/), r = fromCode(first); if (r === false) bad ||= first; if (!r) continue; const [name, ...odd] = rest.join(" ").split(/\s*\+\s*/); out.push({ ...r, name: name.slice(0, 40), parts: [...r.parts, ...odd.filter(Boolean).map((o) => `x:${o.slice(0, 40)}`)] }); }
  return { robots: out, bad };
}
/** Everything they can tap, sorted by the job it does. `has` and `flip` say what's on and change it. */
const partPicker = (has, flip, pic) => el("div", { class: "jobs" }, Object.entries(JOBS).map(([job, title]) => [SEASON.headings[job] ?? title, [...Object.keys(PARTS).filter((k) => PARTS[k][2] === job && (!SEASON.hide.includes(k) || has(k))).map((k) => [k, k]), ...SEASON.add.filter((a) => a.job === job).map((a) => [`x:${a.name}`, a.looks])]]).filter(([, l]) => l.length)
  .map(([title, l]) => el("div", {}, el("h3", {}, title), el("div", { class: "ways picker" }, l.map(([k, looks]) => el("button", { "aria-pressed": String(has(k)), onclick: () => flip(k) }, pic(looks), partName(k)))))));
const drivePicker = (now, set, pic, all) => el("div", { class: "ways picker drives" }, Object.entries(DRIVES).filter(([k]) => all || k !== "kit").map(([k, [label, , note]]) => el("button", { "aria-pressed": String(now === k), onclick: () => set(k) }, pic(k === "kit" ? "tank" : k), el("span", {}, label, el("small", { class: "quiet" }, note)))));
