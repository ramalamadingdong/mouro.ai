/* The 3D field. Everything comes from the game file's `field` and `piece`, in inches.
   Lay the manual's drawing from above flat on a table: x runs left to right, y bottom to top, z up off the carpet. */
const World = (() => {
  const T = window.THREE;
  if (!T) return null;
  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch { return null; } // no 3D here: the board shows the flat map
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.outputColorSpace = T.SRGBColorSpace;

  const COLORS = { red: 0xd8402f, blue: 0x3a72ee, steel: 0x98a4be, dark: 0x3b4663, gold: 0xe9b92f, white: 0xf1f4fb, clear: 0xc6d5ff, green: 0x45a86b, orange: 0xe8842b, purple: 0x8a63d2 };
  const SWAP = { red: "blue", blue: "red" };
  const hex = (c) => (c in COLORS ? COLORS[c] : typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(1), 16) : COLORS.steel);
  const mats = new Map();
  const mat = (c = "steel") => { if (!mats.has(c)) mats.set(c, c === "clear" ? new T.MeshLambertMaterial({ color: hex(c), transparent: true, opacity: 0.16, depthWrite: false, side: T.DoubleSide }) : new T.MeshStandardMaterial({ color: hex(c), roughness: 0.72, metalness: 0.05, side: T.DoubleSide })); return mats.get(c); };
  const edge = new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22 });
  const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const canvas = renderer.domElement, holder = document.createElement("div"), tags = document.createElement("div");
  holder.className = "stage"; tags.className = "tags"; holder.append(canvas, tags);
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(38, 1.6, 4, 6000);
  const sky = new T.HemisphereLight(0xdfe8ff, 0x1a2240, 1.5), sun = new T.DirectionalLight(0xffffff, 2.3);
  sun.position.set(-260, 620, 330); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006;
  Object.assign(sun.shadow.camera, { left: -430, right: 430, top: 430, bottom: -430, near: 50, far: 1500 });
  scene.add(sky, sun);

  // --- Shapes -------------------------------------------------------------------------------------------------------

  let L = 648, W = 324, field = null, game = null;
  const X = (x) => x - L / 2, Z = (y) => W / 2 - y;
  function mesh(geo, color, lines = true) {
    const m = new T.Mesh(geo, mat(color)); m.castShadow = color !== "clear"; m.receiveShadow = true;
    if (lines) m.add(new T.LineSegments(new T.EdgesGeometry(geo, 28), edge));
    return m;
  }
  const boxAt = (w, h, d, color, x = 0, y = 0, z = 0) => { const m = mesh(new T.BoxGeometry(w, h, d), color); m.position.set(x, y, z); return m; };
  const rod = (a, b, thick, color) => { const p = new T.Vector3(...a), q = new T.Vector3(...b), m = mesh(new T.CylinderGeometry(thick / 2, thick / 2, p.distanceTo(q), 14), color, false); m.position.copy(p).lerp(q, 0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), q.clone().sub(p).normalize()); return m; };
  function prism(points, depth, color) { const s = new T.Shape(points.map(([a, b]) => new T.Vector2(a, b))); const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2); return mesh(g, color); }
  /** One part of the field. `size` is [along x, along y, height]. */
  function shape(p, color) {
    const [a = 10, b = a, h = 10] = p.size || [], g = new T.Group();
    if (p.shape === "zone") { const m = new T.Mesh(new T.PlaneGeometry(a, b), new T.MeshBasicMaterial({ color: hex(color), transparent: true, opacity: p.faint ?? 0.2, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 0.4; g.add(m); }
    else if (p.shape === "post") { const m = mesh(new T.CylinderGeometry(a / 2, a / 2, h, p.sides || 28, 1, !!p.open), color); m.position.y = h / 2; if (p.sides) m.rotation.y = Math.PI / p.sides; g.add(m); }
    else if (p.shape === "ring") { const m = mesh(new T.TorusGeometry(a / 2, (p.thick || 2) / 2, 10, 36), color, false); if (!p.upright) m.rotation.x = Math.PI / 2; g.add(m); }
    else if (p.shape === "bump") { const f = Math.min(a * 0.12, 6); g.add(prism([[-a / 2, 0], [-f / 2, h], [f / 2, h], [a / 2, 0]], b, color)); }
    else if (p.shape === "slope") g.add(prism([[-a / 2, 0], [a / 2, h], [a / 2, 0]], b, color));
    else if (p.open) { const t = Math.min(2, a / 8); g.add(boxAt(a, t, b, color, 0, t / 2), boxAt(t, h, b, color, -a / 2 + t / 2, h / 2), boxAt(t, h, b, color, a / 2 - t / 2, h / 2), boxAt(a, h, t, color, 0, h / 2, -b / 2 + t / 2), boxAt(a, h, t, color, 0, h / 2, b / 2 - t / 2)); }
    else g.add(boxAt(a, h, b, color, 0, h / 2));
    return g;
  }

  // --- The field ------------------------------------------------------------------------------------------------------

  let world = null, parts = [], pile = null, rise = 0;
  const clear = (g) => { if (!g) return; scene.remove(g); g.traverse((n) => { n.geometry?.dispose?.(); }); };
  /** Both copies of a part: as written, and its twin on the other side. */
  const copies = (p) => {
    const own = { ...p, side: p.color === "red" || p.color === "blue" ? p.color : "" };
    if (!p.twin) return [own];
    const turn = field.symmetry !== "flip", far = ([x, y, ...z]) => [L - x, turn ? W - y : y, ...z], color = SWAP[p.color] ?? p.color;
    const side = p.twin === true ? (own.side ? SWAP[own.side] : "") : "";
    return [own, { ...p, color, side, at: p.at && far(p.at), from: p.from && far(p.from), to: p.to && far(p.to), turn: turn ? (p.turn || 0) + 180 : -(p.turn || 0), mirrored: !turn }];
  };
  function build(g) {
    if (g === game && world) return;
    game = g; field = g?.field ?? { size: [648, 324], parts: [], pieces: [] };
    [L, W] = field.size; clear(world); world = new T.Group(); parts = []; scene.add(world); stop();
    const left = field.left === "red" ? "red" : "blue", right = SWAP[left];
    const slab = boxAt(L + 16, 6, W + 16, "dark", 0, -3.05); slab.material = new T.MeshStandardMaterial({ color: 0x2b3553, roughness: 0.95 }); slab.castShadow = false; world.add(slab);
    const line = new T.Mesh(new T.PlaneGeometry(2, W), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 })); line.rotation.x = -Math.PI / 2; line.position.y = 0.3; world.add(line);
    for (const s of [-1, 1]) { world.add(boxAt(L, 20, 1, "clear", 0, 10, s * W / 2), boxAt(L, 1.5, 1.5, "steel", 0, 20, s * W / 2)); const c = s < 0 ? left : right; world.add(boxAt(2, 36, W, c, s * (L / 2 + 1), 18), boxAt(1, 42, W, "clear", s * (L / 2 + 1), 57), boxAt(2, 2, W, c, s * (L / 2 + 1), 78)); }
    (field.parts || []).forEach((p, n) => copies(p).forEach((c) => {
      let node;
      if (c.shape === "bar") { const at = ([x, y, z = 0]) => [X(x), z, Z(y)]; node = new T.Group(); node.add(rod(at(c.from), at(c.to), c.thick || 2, c.color || "steel")); }
      else { node = shape(c, c.color || "steel"); node.position.set(X(c.at[0]), c.z || 0, Z(c.at[1])); node.rotation.y = ((c.turn || 0) * Math.PI) / 180; if (c.mirrored) node.scale.x = -1; }
      node.userData = { delay: 0.12 + n * 0.09, base: node.position.y }; world.add(node);
      const top = c.top ?? (c.shape === "bar" ? Math.max(c.from[2] || 0, c.to[2] || 0) : (c.z || 0) + (c.shape === "zone" ? 0 : c.shape === "ring" ? 0 : c.size?.[2] || 0));
      const mid = c.shape === "bar" ? [(c.from[0] + c.to[0]) / 2, (c.from[1] + c.to[1]) / 2] : c.at;
      parts.push({ name: (c.name || "").toLowerCase(), side: c.side, node, top, at: mid, part: c });
    }));
    pile = pieces(g?.piece, field.pieces || []); if (pile) world.add(pile.mesh);
  }
  /** The part a place, a clip or a match period means: "hub", "red hub", "blue tower". */
  function find(name) {
    const m = String(name).toLowerCase().match(/^(red |blue )?(.*)$/), want = m[1]?.trim(), all = parts.filter((p) => p.name === m[2]);
    return (want ? all.find((p) => p.side === want) : all.find((p) => p.side === (field.left || "blue"))) ?? all[0] ?? null;
  }

  // --- Game pieces -----------------------------------------------------------------------------------------------------

  function pieces(piece, groups) {
    const spots = [];
    for (const gr of groups) for (const c of copies({ ...gr, twin: gr.twin })) {
      if (gr.points) { for (const pt of gr.points) for (const q of copies({ at: pt, twin: gr.twin })) spots.push([q.at[0], q.at[1], pt[2] || 0]); break; }
      const [dx, dy] = gr.area || [0, 0], n = gr.count || 1, step = Math.sqrt((dx * dy) / n) || 1, cols = Math.max(1, Math.round(dx / step)), rows = Math.ceil(n / cols);
      for (let i = 0; i < n; i++) { const a = i % cols, b = Math.floor(i / cols), j = ((i * 7919) % 13) / 13 - 0.5; spots.push([c.at[0] - dx / 2 + ((a + 0.5) * dx) / cols + j, c.at[1] - dy / 2 + ((b + 0.5) * dy) / rows + j * 0.7, gr.z || 0]); }
    }
    if (!piece) return null;
    const [s = 6, d = s, h = d] = [].concat(piece.size || 6), extra = 24; let geo, up = s / 2;
    if (piece.shape === "cube") { geo = new T.BoxGeometry(s, h, d); up = h / 2; } else if (piece.shape === "ring") { geo = new T.TorusGeometry((s - (d === s ? s / 6 : d)) / 2, (d === s ? s / 6 : d) / 2, 8, 22); geo.rotateX(Math.PI / 2); up = (d === s ? s / 6 : d) / 2; }
    else if (piece.shape === "tube") { geo = new T.CylinderGeometry(s / 2, s / 2, d, 16, 1, true); geo.rotateZ(Math.PI / 2); } else if (piece.shape === "cone") { geo = new T.ConeGeometry(s / 2, d, 18); up = d / 2; } else if (piece.shape === "disc") { geo = new T.CylinderGeometry(s / 2, s / 2, d, 22); up = d / 2; }
    else geo = new T.SphereGeometry(s / 2, 16, 12);
    const n = spots.length + extra, m = new T.InstancedMesh(geo, new T.MeshStandardMaterial({ color: hex(piece.color || "gold"), roughness: 0.6, side: T.DoubleSide }), n);
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    const home = spots.map(([x, y, z]) => new T.Vector3(X(x), z + up, Z(y))), at = [];
    for (let i = 0; i < n; i++) at.push(home[i] ? home[i].clone() : new T.Vector3(0, -999, 0));
    const it = { mesh: m, at, home, free: new Set(home.keys()), up, dirty: true, spare: spots.length, n };
    it.reset = () => { at.forEach((v, i) => (home[i] ? v.copy(home[i]) : v.set(0, -999, 0))); it.free = new Set(home.keys()); it.dirty = true; };
    const M = new T.Matrix4(); it.sync = () => { if (!it.dirty) return; at.forEach((v, i) => m.setMatrixAt(i, M.makeTranslation(v.x, v.y, v.z))); m.instanceMatrix.needsUpdate = true; it.dirty = false; };
    return it;
  }

  // --- Robots: a frame and bumpers, plus whatever mechanisms it has --------------------------------------------------------

  function robot(color, kinds = [], tallest = 30) {
    const g = new T.Group(), has = (k) => kinds.includes(k), spin = [], pose = {}, tall = has("low") ? Math.min(18, tallest) : Math.min(tallest, 42), add = (...n) => (g.add(...n), n[0]);
    for (const [w, d, x, z] of [[34, 3.4, 0, 15.3], [34, 3.4, 0, -15.3], [3.4, 34, 15.3, 0], [3.4, 34, -15.3, 0]]) add(boxAt(w, 5, d, color, x, 5, z));
    add(boxAt(27.4, 2, 27.4, "dark", 0, 4.6));
    const r = has("bigwheels") ? 4.2 : 2.4; for (const x of [-10, 10]) for (const z of [-11.5, 11.5]) { const w = mesh(new T.CylinderGeometry(r, r, 2, 16), "white", false); w.rotation.x = Math.PI / 2; w.position.set(x, r, z); add(w); spin.push([w, "y", 0.4]); }
    const roll = (x, y, rad = 2, len = 25, c = "gold", rate = 9) => { const w = mesh(new T.CylinderGeometry(rad, rad, len, 6), c); w.rotation.x = Math.PI / 2; w.position.set(x, y, 0); add(w); spin.push([w, "y", rate]); return w; };
    if (has("roller")) { for (const z of [-13.2, 13.2]) { const a = boxAt(17, 1.5, 0.8, "steel", 15, 9.6, z); a.rotation.z = -0.32; add(a); } roll(22.4, 6.8, 2.1, 26); roll(16.5, 10.4, 1.5, 26); }
    if (has("scoop")) { const s = boxAt(14, 1, 30, "gold", 23, 4.4); s.rotation.z = 0.42; add(s); }
    if (has("pusher")) { add(boxAt(2, 9, 34, "gold", 24, 6.5)); for (const z of [-9, 9]) add(boxAt(10, 1.6, 1.6, "steel", 18, 8.6, z)); }
    if (has("hopper") || has("funnel")) { const h = tall - 12, y = 7 + h / 2; for (const [w, d, x, z] of [[26, 0.7, 0, 13], [26, 0.7, 0, -13], [0.7, 26, 13, 0], [0.7, 26, -13, 0]]) add(boxAt(w, h, d, "clear", x, y, z), boxAt(w || 1, 0.9, d, "gold", x, 7 + h, z)); }
    if (has("funnel")) for (const [z, t] of [[15, 0.6], [-15, -0.6]]) { const f = boxAt(27, 0.8, 10, "gold", 0, tall - 1, z); f.rotation.x = t; add(f); }
    if (has("conveyor")) { const c = boxAt(25, 2, 9, "gold", 0, tall * 0.42); c.rotation.z = -0.62; add(c); }
    if (has("flywheel")) { const y = tall - 5; for (const z of [-6, 6]) add(boxAt(12, 9, 0.8, "steel", -8, y, z)); roll(-8, y, 4, 10, "gold", 16); }
    if (has("turret")) { const t = new T.Group(); t.position.set(-6, tall - 6, 0); t.add(mesh(new T.CylinderGeometry(7, 7, 2.4, 24), "steel", false)); const b = boxAt(13, 5, 7, "gold", 3, 4); b.rotation.z = 0.5; t.add(b); add(t); pose.turret = t; }
    const pivot = (x, y, ...n) => { const p = new T.Group(); p.position.set(x, y, 0); p.add(...n); add(p); return p; };
    if (has("catapult") || has("dumper")) { const n = [boxAt(24, 1.6, 2, "gold", 12, 0, -9), boxAt(24, 1.6, 2, "gold", 12, 0, 9)]; const w = has("dumper") ? 20 : 11; n.push(boxAt(w, 0.8, 22, "gold", 14, 1), boxAt(0.8, 7, 22, "gold", 14 - w / 2, 4), boxAt(0.8, 7, 22, "gold", 14 + w / 2, 4)); pose.fling = pivot(-13, has("dumper") ? tall * 0.55 : 9, ...n); }
    if (has("arm") || has("claw") || has("suction")) { add(boxAt(3, tall * 0.62, 3, "steel", -9, 6 + tall * 0.31, 5), boxAt(3, tall * 0.62, 3, "steel", -9, 6 + tall * 0.31, -5)); const n = [boxAt(30, 2.4, 3, "gold", 15, 0)]; if (has("suction")) n.push(mesh(new T.CylinderGeometry(3.4, 2.2, 3, 16), "white", false)); else n.push(boxAt(8, 1, 1.4, "white", 33, 0, 4), boxAt(8, 1, 1.4, "white", 33, 0, -4)); if (has("suction")) n.at(-1).position.set(31, -2, 0); pose.arm = pivot(-9, 5 + tall * 0.62, ...n); pose.arm.rotation.z = -0.45; }
    if (has("elevator")) { for (const z of [-9, 9]) add(boxAt(2, tall - 7, 2, "steel", 2, 6 + (tall - 7) / 2, z)); const c = new T.Group(); for (const z of [-7, 7]) c.add(boxAt(1.6, tall - 9, 1.6, "white", 2, (tall - 9) / 2, z)); c.add(boxAt(14, 1.6, 14, "gold", 10, 2)); c.position.y = 8; add(c); pose.lift = c; }
    if (has("winch") || has("ladder")) { const hook = (z) => { const h = new T.Group(); h.add(boxAt(1.8, tall - 8, 1.8, "steel", 0, (tall - 8) / 2), boxAt(6, 1.6, 1.8, "gold", 2, tall - 8), boxAt(1.6, 4, 1.8, "gold", 5, tall - 9.6)); h.position.set(-2, 7, z); add(h); return h; }; pose.hooks = has("ladder") ? [hook(-12.5), hook(12.5), hook(-8.5), hook(8.5)] : [hook(-12), hook(12)]; }
    if (!kinds.some((k) => !["low", "bigwheels", "swerve", "tank"].includes(k))) add(boxAt(18, tall - 12, 18, "steel", 0, 6 + (tall - 12) / 2));
    g.userData = { spin, pose, tall, color }; return g;
  }

  // --- Clips: what a robot does, acted out ---------------------------------------------------------------------------------

  let script = null, actors = null, flights = [], bubbles = [];
  const wait = function* (s) { for (let t = 0; t < s; ) t += yield; };
  const go = function* (s, fn) { for (let t = 0; t < s; ) { t += yield; fn(ease(clamp(t / s, 0, 1))); } };
  const fly = (i, to, dur, arc, then) => { pile.free.delete(i); flights.push({ i, a: pile.at[i].clone(), b: to, dur, arc, t: 0, then }); };
  const aim = (bot, x, z) => Math.atan2(-(z - bot.position.z), x - bot.position.x);
  function* turnTo(bot, a) { const from = bot.rotation.y; let d = ((a - from + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; if (Math.abs(d) > 0.05) yield* go(0.12 + Math.abs(d) * 0.16, (k) => (bot.rotation.y = from + d * k)); }
  function* drive(bot, x, z, others = []) {
    yield* turnTo(bot, aim(bot, x, z)); const a = bot.position.clone(), d = Math.hypot(x - a.x, z - a.z), off = others.map((o) => [o, o.position.clone().sub(a)]);
    yield* go(Math.max(0.35, d / 165), (k) => { bot.position.x = a.x + (x - a.x) * k; bot.position.z = a.z + (z - a.z) * k; bot.position.y = floorAt(bot.position.x, bot.position.z); off.forEach(([o, v]) => { o.position.x = bot.position.x + v.x; o.position.z = bot.position.z + v.z; }); if (bot.userData.sweep) sweep(bot); });
  }
  /** How high the floor is here: robots ride up and over a bump. */
  function floorAt(x, z) { for (const p of parts) if (p.part.shape === "bump") { const [a, b, h] = p.part.size, dx = Math.abs(x - X(p.at[0])), dz = Math.abs(z - Z(p.at[1])); if (dx < a / 2 + 8 && dz < b / 2) return h * clamp(1 - dx / (a / 2 + 8), 0, 1); } return 0; }
  const load = (bot, i) => { const s = bot.userData.load.length, cols = 4, r = pile.up * 2.05; bot.userData.load.push(i); return () => { const v = new T.Vector3(((s % cols) - 1.5) * r, 9 + pile.up + Math.floor(s / 16) * r * 0.86, ((Math.floor(s / cols) % cols) - 1.5) * r); return bot.localToWorld(v); }; };
  function take(bot, i, dur = 0.35) { const slot = load(bot, i); bot.userData.slots.push([i, slot]); fly(i, slot, dur, 8); }
  function sweep(bot) { const front = bot.localToWorld(new T.Vector3(20, 0, 0)); for (const i of [...pile.free]) if (pile.at[i].y < 14 && Math.hypot(pile.at[i].x - front.x, pile.at[i].z - front.z) < 20 && bot.userData.load.length < bot.userData.max) take(bot, i); }
  const spot = (a) => { const p = find(a); return p ? { x: X(p.at[0]), z: Z(p.at[1]), top: p.top, part: p } : null; };
  /** The words a clip is written in. Numbers are inches on the field. */
  function* perform(show, once) {
    const L0 = field.left || "blue", me = show.side || L0, tallest = game?.robot?.height || 30;
    for (;;) {
      actors && clear(actors); actors = new T.Group(); scene.add(actors); flights = []; pile?.reset(); bubbles.forEach((b) => b.el.remove()); bubbles = [];
      const make = (color, kinds, x, y, deg = 0) => { const r = robot(color, kinds, tallest); r.position.set(X(x), 0, Z(y)); r.position.y = floorAt(r.position.x, r.position.z); r.rotation.y = (deg * Math.PI) / 180; Object.assign(r.userData, { load: [], slots: [], max: 40 }); actors.add(r); return r; };
      const bot = make(me, show.robot, ...(show.start || [L / 4, W / 2])), rivals = [], mates = []; star = bot; eye = null;
      yield* wait(0.5);
      for (const cmd of show.do || []) {
        const [verb, ...rest] = String(cmd).trim().split(/\s+/), nums = rest.filter((r) => /^-?[\d.]+$/.test(r)).map(Number), name = rest.filter((r) => !/^-?[\d.]+$/.test(r)).join(" ");
        const to = name ? spot(name) : null, P = bot.userData.pose; eye = to && verb !== "feed" ? new T.Vector3(to.x, to.top, to.z) : null;
        if (verb === "drive") yield* drive(bot, X(nums[0]), Z(nums[1]));
        else if (verb === "sweep") { bot.userData.sweep = true; bot.userData.max = nums[2] || 40; yield* drive(bot, X(nums[0]), Z(nums[1])); bot.userData.sweep = false; }
        else if (verb === "grab" && pile) { const near = [...pile.free].sort((a, b) => pile.at[a].distanceToSquared(bot.position) - pile.at[b].distanceToSquared(bot.position)).slice(0, nums[0] || 1); if (P.arm) yield* go(0.3, (k) => (P.arm.rotation.z = -0.45 - 0.35 * k)); for (const i of near) { take(bot, i); yield* wait(Math.min(0.12, 1.6 / near.length)); } yield* wait(0.35); if (P.arm) yield* go(0.3, (k) => (P.arm.rotation.z = -0.8 + 0.35 * k)); }
        else if (verb === "start" && pile) { for (let n = 0; n < (nums[0] || 1); n++) { const i = pile.spare + (n % 24); pile.at[i].copy(bot.position); take(bot, i, 0.01); } }
        else if (verb === "shoot" && to && pile) {
          yield* turnTo(bot, aim(bot, to.x, to.z)); const shots = bot.userData.slots.splice(-(nums[0] || bot.userData.slots.length)); let hit = 0; const say = bubble(to.x, to.top + 14, to.z);
          for (const [i] of shots) { bot.userData.load.pop(); if (P.fling) P.fling.rotation.z = 1.2; pile.at[i].copy(bot.localToWorld(new T.Vector3(-4, bot.userData.tall, 0))); fly(i, new T.Vector3(to.x + (i % 5) - 2, to.top - pile.up, to.z + (i % 7) - 3), 0.75, 60 + to.top * 0.4, () => { hit += show.each ?? 1; say.textContent = `+${hit}`; pile.at[i].y = -999; pile.dirty = true; }); yield* wait(Math.max(0.06, Math.min(0.16, 2.4 / shots.length))); if (P.fling) P.fling.rotation.z *= 0.4; }
          yield* wait(0.95); if (P.fling) P.fling.rotation.z = 0;
        } else if (verb === "place" && to && pile) {
          const h = nums[0] ?? to.top; yield* turnTo(bot, aim(bot, to.x, to.z)); if (P.lift) yield* go(0.7, (k) => (P.lift.position.y = 8 + k * Math.max(0, h - 10))); if (P.arm) yield* go(0.6, (k) => (P.arm.rotation.z = -0.45 + k * clamp(h / 60, 0.2, 1.5)));
          const got = bot.userData.slots.pop(); if (got) { bot.userData.load.pop(); const say = bubble(to.x, h + 12, to.z); fly(got[0], new T.Vector3(to.x, h + pile.up, to.z), 0.4, 6, () => (say.textContent = `+${show.each ?? 1}`)); } yield* wait(0.7); if (P.lift) yield* go(0.5, (k) => (P.lift.position.y = 8 + (1 - k) * Math.max(0, h - 10))); if (P.arm) yield* go(0.4, (k) => (P.arm.rotation.z = -0.45 + (1 - k) * clamp(h / 60, 0.2, 1.5)));
        } else if (verb === "climb") {
          const h = nums[0] || 12, from = bot.position.y; if (to) yield* turnTo(bot, aim(bot, to.x, to.z)); const hooks = P.hooks || [];
          yield* go(0.6, (k) => hooks.forEach((q) => (q.position.y = 7 + k * 14))); yield* go(0.7 + h / 45, (k) => { bot.position.y = from + h * k; hooks.forEach((q, n) => (q.position.y = 7 + 14 * (hooks.length > 2 ? Math.abs(Math.sin(k * h * 0.16 + (n > 1 ? 1.57 : 0))) : 1 - k))); });
          const say = bubble(bot.position.x, h + bot.userData.tall + 14, bot.position.z); say.textContent = show.each ? `+${show.each}` : "Off the floor"; yield* wait(1);
        } else if (verb === "rival") rivals.push(make(SWAP[me], ["hopper", "flywheel"], nums[0], nums[1], nums[2] ?? 180));
        else if (verb === "partner") mates.push(make(me, ["hopper", "roller"], nums[0], nums[1], nums[2] ?? 0));
        else if (verb === "rivaldrive" && rivals[0]) yield* drive(rivals[0], X(nums[0]), Z(nums[1]));
        else if (verb === "push" && rivals[0]) yield* drive(bot, X(nums[0]), Z(nums[1]), [rivals[0]]);
        else if (verb === "block" && rivals[0]) { const a = bot.position.clone(), r = rivals[0], b = r.position.clone(); yield* go(nums[0] || 2.4, (k) => { const s = Math.sin(k * 12) * 26; r.position.z = b.z + s; bot.position.z = a.z + Math.sin(k * 12 - 0.35) * 26; }); }
        else if (verb === "feed" && pile) { const from = to || { x: X(6), z: Z(30), top: 30 }; for (let n = 0; n < (nums[0] || 6); n++) { const i = pile.spare + (n % 24); pile.at[i].set(from.x, from.top || 30, from.z); take(bot, i, 0.55); yield* wait(0.13); } yield* wait(0.5); }
        else if (verb === "wait") yield* wait(nums[0] || 1);
      }
      yield* wait(1.4); if (once) return;
    }
  }
  function bubble(x, y, z) { const el = document.createElement("b"); el.className = "bubble"; tags.append(el); bubbles.push({ el, at: new T.Vector3(x, y, z) }); return el; }
  function stop() { script = null; star = eye = null; flights = []; actors && clear(actors); actors = null; bubbles.forEach((b) => b.el.remove()); bubbles = []; pile?.reset(); }

  // --- Camera: drag to look around, wheel or pinch to come closer -----------------------------------------------------------

  const cam = { at: new T.Vector3(0, 10, 0), r: 760, a: -0.5, e: 0.72 }, want = { at: new T.Vector3(0, 10, 0), r: 760, a: -0.5, e: 0.72 };
  let drift = true, ride = null, mode = "";
  const look = (x, y, z, r, a = want.a, e = want.e, idle = true) => { ride = null; want.at.set(X(x), z, Z(y)); Object.assign(want, { r, a, e }); drift = idle; };
  const whole = () => look(L / 2, W / 2, -34, Math.max(L * 1.12, W * 2.1) / Math.min(1, camera.aspect / 1.55), -0.42, 0.66);
  /** Straight down, sitting a little high so the buttons underneath don't cover the carpet. */
  const above = () => look(L / 2, W * 0.46, 0, Math.max(L * 0.9, (L * 0.9 * 1.9) / Math.max(0.6, camera.aspect)), 0, Math.PI / 2 - 0.001, false);
  /** A clip's camera stays with the robot and leans toward whatever it's aiming at. */
  let star = null, eye = null;
  function frame(show) { const [x, y] = show.start || [L / 4, W / 2]; look(x, y, 18, ((show.far || 330) * clamp(2.1 / camera.aspect, 0.74, 1)) / Math.min(1, camera.aspect / 1.3), show.from ?? -0.45, 0.56); }
  const touch = new Map(); let pinch = 0, over = false;
  holder.addEventListener("pointerenter", () => { over = true; }); holder.addEventListener("pointerleave", () => { over = false; });
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); touch.set(e.pointerId, [e.clientX, e.clientY]); drift = false; if (onDown?.(e) === true) touch.set(e.pointerId, null); });
  canvas.addEventListener("pointermove", (e) => {
    const was = touch.get(e.pointerId); if (onMove?.(e) === true || !was) return; const dx = e.clientX - was[0], dy = e.clientY - was[1]; touch.set(e.pointerId, [e.clientX, e.clientY]); ride = null;
    if (touch.size === 2) { const [p, q] = [...touch.values()]; if (p && q) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (pinch) want.r = clamp(want.r * (pinch / d), 90, 2200); pinch = d; } }
    else if (e.buttons === 2 || e.shiftKey) { const s = want.r * 0.0011; want.at.x -= (dx * Math.cos(want.a) + dy * Math.sin(want.a) * 0) * s; want.at.z -= dy * Math.cos(want.a) * s - dx * Math.sin(want.a) * s; }
    else { want.a -= dx * 0.006; want.e = clamp(want.e + dy * 0.005, 0.06, 1.55); }
  });
  for (const ev of ["pointerup", "pointercancel"]) canvas.addEventListener(ev, (e) => { touch.delete(e.pointerId); pinch = 0; onUp?.(e); });
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); drift = false; want.r = clamp(want.r * (1 + e.deltaY * 0.0011), 90, 2200); }, { passive: false });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  let onDown = null, onMove = null, onUp = null;
  /** Where on the carpet the pointer is, in inches. */
  const ray = new T.Raycaster(), flat = new T.Plane(new T.Vector3(0, 1, 0), 0);
  function floor(e) { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera); const v = new T.Vector3(); return ray.ray.intersectPlane(flat, v) ? [v.x + L / 2, W / 2 - v.z] : null; }

  // --- Labels, lights and the loop ------------------------------------------------------------------------------------------

  let labels = [], last = 0, running = false, sitting = 0, slow = 0, poor = 0, frames = 0;
  const calm = matchMedia("(prefers-reduced-motion:reduce)").matches;
  function label(list) { labels.forEach((l) => l.el.remove()); labels = list.map(({ name, at, z = 0, pick }) => { const el = document.createElement(pick ? "button" : "span"); el.className = "tag"; el.textContent = name; if (pick) el.onclick = pick; tags.append(el); return { el, at: new T.Vector3(X(at[0]), z, Z(at[1])) }; }); }
  /** Light up some goals and dim the rest: which ones count right now. */
  function light(names) { for (const p of parts) p.node.traverse((n) => { if (!n.isMesh || n.material.transparent) return; n.material = n.userData.own ??= n.material; if (names && p.part.goal) { const on = names.includes(`${p.side} ${p.name}`.trim()) || names.includes(p.name); n.material = n.userData.own.clone(); if (on) { n.material.emissive.set(n.material.color); n.material.emissiveIntensity = 0.75; } else n.material.color.multiplyScalar(0.28); } }); }
  const v = new T.Vector3(), place = (el, at) => { v.copy(at).project(camera); const on = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05; el.style.display = on ? "" : "none"; if (on) el.style.transform = `translate(-50%,-50%) translate(${((v.x + 1) / 2) * canvas.clientWidth}px,${((1 - v.y) / 2) * canvas.clientHeight}px)`; };
  function tidy() {
    const taken = [];
    for (const l of labels) {
      place(l.el, l.at); if (l.el.style.display === "none") continue; l.w ??= l.el.offsetWidth; l.h ??= l.el.offsetHeight;
      const x = ((v.x + 1) / 2) * canvas.clientWidth; let y = ((1 - v.y) / 2) * canvas.clientHeight;
      for (let n = 0; n < 6 && taken.some(([a, b, w, h]) => Math.abs(a - x) < (w + l.w) / 2 + 4 && Math.abs(b - y) < (h + l.h) / 2 + 3); n++) y -= l.h + 4;
      taken.push([x, y, l.w, l.h]); l.el.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px)`;
    }
  }
  function draw(now) {
    if (!holder.isConnected || document.hidden) { running = false; return; }
    requestAnimationFrame(draw); const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    if (last && ++frames > 20) { slow += (now - last - slow) * 0.08; if (slow > 75 && poor < 2 && !api.fine) { poor++; frames = slow = 0; if (poor === 1) sun.castShadow = false; else size(); } } last = now;
    if (rise < 9) { rise += dt; world?.children.forEach((n) => { if (n.userData.delay === undefined) return; const k = calm ? 1 : clamp((rise - n.userData.delay) / 0.6, 0, 1), s = 1 - (1 - k) ** 3; n.scale.y = Math.max(0.001, s); n.position.y = n.userData.base * s; }); if (pile) pile.mesh.visible = rise > 0.9 || calm; }
    script?.next(dt);
    actors?.children.forEach((r) => r.userData.spin?.forEach(([w, ax, rate]) => (w.rotation[ax] += rate * dt)));
    for (const f of [...flights]) { f.t += dt; const k = clamp(f.t / f.dur, 0, 1), b = typeof f.b === "function" ? f.b() : f.b; pile.at[f.i].lerpVectors(f.a, b, k); pile.at[f.i].y += Math.sin(k * Math.PI) * f.arc; pile.dirty = true; if (k === 1) { flights.splice(flights.indexOf(f), 1); f.then?.(); } }
    const flying = new Set(flights.map((f) => f.i)); actors?.children.forEach((r) => r.userData.slots?.forEach(([i, slot]) => { if (!flying.has(i)) { pile.at[i].copy(slot()); pile.dirty = true; } }));
    pile?.sync();
    if (ride) ride(dt); else {
      if (star && mode === "clip") { v.copy(star.position); if (eye) v.lerp(eye, 0.42); want.at.set(v.x * 0.86, 16 + star.position.y * 0.8 + (eye ? eye.y * 0.3 : 0), v.z * 0.94); }
      if (drift && !over && !calm) want.a += dt * 0.05;
      const k = 1 - Math.exp(-dt * 4.5); cam.at.lerp(want.at, k); cam.r += (want.r - cam.r) * k; cam.a += (want.a - cam.a) * k; cam.e += (want.e - cam.e) * k;
      camera.up.set(0, 1, 0); camera.position.set(cam.at.x + cam.r * Math.cos(cam.e) * Math.sin(cam.a), cam.at.y + cam.r * Math.sin(cam.e), cam.at.z + cam.r * Math.cos(cam.e) * Math.cos(cam.a)); camera.lookAt(cam.at);
    }
    renderer.render(scene, camera); tidy(); bubbles.forEach((b) => place(b.el, b.at));
  }
  function size() { const w = holder.clientWidth, h = holder.clientHeight; if (!w || !h) return; renderer.setPixelRatio(poor > 1 ? 0.6 : Math.min(devicePixelRatio || 1, 2)); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  const seen = new ResizeObserver(() => { size(); if (mode === "whole") whole(); if (mode === "above") above(); }); seen.observe(holder);
  const wake = () => { if (!running && holder.isConnected) { running = true; last = performance.now(); requestAnimationFrame(draw); } };
  document.addEventListener("visibilitychange", wake);
  const jump = () => { cam.at.copy(want.at); cam.r = want.r; cam.a = want.a; cam.e = want.e; };

  // --- What the board asks for ------------------------------------------------------------------------------------------------

  const built = new Map(); // robots for the portraits, by what's on them
  const api = {
    el: holder, find, floor, wake, light, label, stop, get size() { return [L, W]; }, get left() { return field?.left || "blue"; },
    /** Slide the picture sideways, to leave room for words beside it. */
    shift(k) { const w = holder.clientWidth, h = holder.clientHeight; if (k && w > 800) camera.setViewOffset(w, h, -w * k, 0, w, h); else camera.clearViewOffset(); },
    on(d, m, u) { onDown = d; onMove = m; onUp = u; },
    /** Put this game's field on the stage. `fresh` makes it grow out of the floor. */
    show(g, fresh) { sitting++; build(g); size(); if (fresh) rise = 0; else rise = Math.max(rise, 8.9); wake(); },
    get flat() { return mode === "above"; },
    view(name) { mode = name; ride = null; if (name === "above") above(); else if (name === "driver") look(L * 0.42, W / 2, 20, L * 0.42 + 40, this.left ? -Math.PI / 2 : 0, 0.12, false); else whole(); },
    jump,
    goTo(name) { mode = "place"; const p = find(name); if (!p) return whole(); const s = p.part.size || [40, 40, 40], big = Math.max(s[0], s[1], p.top); look(p.at[0], p.at[1], p.top * 0.45, big * 2.1 + 130, p.at[0] < L / 2 ? 0.75 : -0.75, 0.42); },
    clip(show, once) { mode = "clip"; stop(); size(); frame(show); if (!pile && (show.do || []).length === 0) return; script = perform(show, once); script.next(0); wake(); },
    /** Ride on a robot's nose around the field. */
    ride(path, kinds) {
      stop(); mode = "ride"; const bot = robot(this.left, kinds || ["roller", "hopper"], 24); actors = new T.Group(); actors.add(bot); scene.add(actors); Object.assign(bot.userData, { load: [], slots: [], max: 24, sweep: !!pile }); bot.position.set(X(path[0][0]), 0, Z(path[0][1]));
      const loop = function* () { for (let n = 1; ; n++) { const p = path[n % path.length]; if (n % path.length === 0) { pile?.reset(); bot.userData.load = []; bot.userData.slots = []; } yield* drive(bot, X(p[0]), Z(p[1])); } }; script = loop(); script.next(0); let a = bot.rotation.y;
      ride = (dt) => { a += (((bot.rotation.y - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) * Math.min(1, dt * 5); const dx = Math.cos(a), dz = -Math.sin(a), p = bot.position; camera.position.set(p.x - dx * 46, p.y + 46, p.z - dz * 46); camera.lookAt(p.x + dx * 90, p.y + 14, p.z + dz * 90); }; wake();
    },
    /** Robots standing on the field that people can drag about. */
    pawns(list) { stop(); mode = "above"; actors = new T.Group(); scene.add(actors); const all = list.map(({ side, kinds, at, turn = 0 }) => { const r = robot(side, kinds, 24); Object.assign(r.userData, { load: [], slots: [] }); r.position.set(X(at[0]), 0, Z(at[1])); r.rotation.y = turn; actors.add(r); return r; }); wake(); return { move(i, x, y) { const r = all[i], nx = X(x), nz = Z(y); if (Math.hypot(nx - r.position.x, nz - r.position.z) > 2) r.rotation.y = aim(r, nx, nz); r.position.set(nx, floorAt(nx, nz), nz); }, near(x, y) { let best = -1, d = 34; all.forEach((r, i) => { const q = Math.hypot(r.position.x - X(x), r.position.z - Z(y)); if (q < d) { d = q; best = i; } }); return best; } }; },
    /** Lines drawn on the carpet, as a list of [x, y] points. */
    lines(list) { this._ink && clear(this._ink); const g = new T.Group(); for (const ln of list) if (ln.length > 1) { const curve = new T.CatmullRomCurve3(ln.map(([x, y]) => new T.Vector3(X(x), 2.4, Z(y)))); g.add(new T.Mesh(new T.TubeGeometry(curve, Math.min(240, ln.length * 3), 1.9, 6), new T.MeshBasicMaterial({ color: 0xffe08a }))); } this._ink = g; scene.add(g); wake(); },
    /** Pictures of robots, turning slowly, drawn into ordinary canvases. */
    portraits(list) {
      const mine = ++sitting; stop();
      const s2 = new T.Scene(), c2 = new T.PerspectiveCamera(30, 1.6, 1, 900), l2 = sun.clone(); l2.castShadow = false; s2.add(sky.clone(), l2);
      if (built.size > 250) { for (const r of built.values()) clear(r); built.clear(); }
      const bots = list.map(({ side, kinds, height }) => { const key = `${side || "red"} ${height || 30} ${kinds}`; if (!built.has(key)) built.set(key, robot(side || "red", kinds, height || 30)); return built.get(key); }), disc = mesh(new T.CylinderGeometry(33, 33, 1, 48), "dark", false); disc.position.y = -0.5; s2.add(disc);
      let t = 0, tick = 0, turn = 0; const step = (now) => {
        if (mine !== sitting || !list.some((l) => l.canvas.isConnected)) return; requestAnimationFrame(step); if (now - tick < 55) return; const dt = (now - tick) / 1000; tick = now; t = calm ? 0 : now / 2000; turn++; const many = Math.ceil(list.length / 6); // a wall of robots takes turns, six at a time
        list.forEach(({ canvas: c }, i) => { if (i % many !== turn % many) return; const w = c.clientWidth, h = c.clientHeight; if (!w || !h || !c.isConnected) return; const pr = Math.min(devicePixelRatio || 1, 2); if (c.width !== Math.round(w * pr)) { c.width = Math.round(w * pr); c.height = Math.round(h * pr); } renderer.setPixelRatio(1); renderer.setSize(c.width, c.height, false); c2.aspect = w / h; c2.updateProjectionMatrix(); const r = 118 / Math.min(1, c2.aspect / 1.2); c2.position.set(Math.sin(t + i * 0.3) * r * 0.86, 52, Math.cos(t + i * 0.3) * r * 0.86); c2.lookAt(0, 13, 0); bots[i].userData.spin.forEach(([q, ax, rate]) => (q.rotation[ax] += rate * 0.05)); s2.add(bots[i]); renderer.shadowMap.enabled = false; renderer.render(s2, c2); renderer.shadowMap.enabled = true; s2.remove(bots[i]); c.getContext("2d").clearRect(0, 0, c.width, c.height); c.getContext("2d").drawImage(canvas, 0, 0); });
      }; requestAnimationFrame(step);
    },
  };
  holder.world = api; // for looking at it from the console
  return api;
})();
