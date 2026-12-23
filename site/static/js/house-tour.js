// The 3D house in /blog/rebuilding-with-ai/.
//
// Nothing here loads until someone presses the button on the poster: then three.js
// (vendored in static/vendor/three/) and static/model/house.glb are fetched.
// The model has a few merged meshes (upper, lower, ceilings, their glass) and an
// invisible "collider" of walls, floors and furniture boxes that keeps walkers
// on the floor and out of the walls. Units are metres, y is up.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';

const EYE = 1.55;
const RADIUS = 0.2;
const STEP_UP = 0.35;
const SPEED = 1.9;
const TURN = 1.6;

// Where each room button puts you: [x, floor height, z] and the point you face.
const ROOMS = {
  living: { at: [2.9, 2.56, 0.6], face: [5.4, 3.6, 1.5] },
  kitchen: { at: [3.6, 2.56, 0.35], face: [1.9, 3.7, -2.9] },
  office: { at: [-0.75, 2.56, 1.75], face: [-3.0, 3.4, 2.9] },
  bedroom: { at: [-0.65, 2.56, -0.25], face: [-3.0, 3.3, -2.2] },
  bath: { at: [0.75, 2.56, -0.05], face: [0.6, 3.5, -2.2] },
  entry: { at: [1.0, 1.18, 3.25], face: [0.75, 2.5, 0.4] },
  flex: { at: [2.35, 0, 0.55], face: [5.8, 1.0, 1.9] },
  guest: { at: [3.3, 0, -0.65], face: [5.0, 0.9, -2.1] },
};

export async function openTour(root) {
  const canvas = root.querySelector('canvas');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;

  const scene = new THREE.Scene();
  const orbitCam = new THREE.PerspectiveCamera(38, 1, 0.5, 80);
  const walkCam = new THREE.PerspectiveCamera(68, 1, 0.05, 60);
  walkCam.rotation.order = 'YXZ';

  scene.add(new THREE.HemisphereLight(0xffffff, 0xe6ddd0, 2.2));
  const sun = new THREE.DirectionalLight(0xfff2dd, 1.5);
  sun.position.set(4, 9, 6);
  const fill = new THREE.DirectionalLight(0xdfeaff, 0.55);
  fill.position.set(-7, 3, -4);
  scene.add(sun, fill);

  const gltf = await new GLTFLoader().loadAsync(root.dataset.model);
  const part = {};
  for (const mesh of [...gltf.scene.children]) part[mesh.name] = mesh;
  const collider = part.collider;
  delete part.collider;
  collider.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  collider.updateMatrixWorld(true);

  const lineMat = new THREE.LineBasicMaterial({ color: 0x2b2a28, transparent: true, opacity: 0.38 });
  for (const [name, mesh] of Object.entries(part)) {
    if (name.endsWith('_glass')) {
      mesh.material = new THREE.MeshStandardMaterial({
        vertexColors: true, transparent: true, opacity: 0.3, roughness: 0.2, side: THREE.DoubleSide, depthWrite: false,
      });
    } else {
      mesh.material = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.9, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      });
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 40), lineMat));
    }
    scene.add(mesh);
  }

  const orbit = new OrbitControls(orbitCam, canvas);
  orbit.enableDamping = false;
  orbit.enablePan = false;
  orbit.minDistance = 7;
  orbit.maxDistance = 30;
  orbit.maxPolarAngle = 1.35;
  orbit.addEventListener('change', () => draw());

  let mode = 'upstairs';
  let feet = 0;
  let yaw = 0;
  let pitch = 0;
  let target = null; // floor point a tap asked to walk to
  const held = new Set();

  // ── drawing, only when something changed ─────────────────────────────────
  let queued = false;
  let last = 0;
  function draw() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(frame);
  }
  function frame(now) {
    queued = false;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const moving = mode === 'walk' && walk(dt);
    renderer.render(scene, mode === 'walk' ? walkCam : orbitCam);
    if (moving) draw();
  }
  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    for (const cam of [orbitCam, walkCam]) {
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
    // Keep the whole house in frame on a tall phone screen.
    orbitCam.fov = w / h < 1 ? 47 : 38;
    walkCam.fov = w / h < 1 ? 80 : 66;
    orbitCam.updateProjectionMatrix();
    walkCam.updateProjectionMatrix();
    draw();
  }
  new ResizeObserver(resize).observe(canvas);

  const dark = matchMedia('(prefers-color-scheme: dark)');
  function sky() {
    scene.background = new THREE.Color(getComputedStyle(root).getPropertyValue('--tour-sky').trim() || '#dfe6ea');
    draw();
  }
  dark.addEventListener('change', sky);

  // ── walking ──────────────────────────────────────────────────────────────
  const ray = new THREE.Raycaster();
  const from = new THREE.Vector3();
  const DOWN = new THREE.Vector3(0, -1, 0);

  function floorAt(x, z) {
    ray.set(from.set(x, feet + STEP_UP + 0.05, z), DOWN);
    ray.far = 1.2;
    const hit = ray.intersectObject(collider, false)[0];
    return hit ? hit.point.y : null;
  }
  // Collider triangles with their bounds, so a step only tests the few nearby.
  const tris = [];
  {
    const pos = collider.geometry.attributes.position;
    const idx = collider.geometry.index;
    for (let i = 0; i < idx.count; i += 3) {
      const t = new THREE.Triangle(...[0, 1, 2].map((k) =>
        new THREE.Vector3().fromBufferAttribute(pos, idx.getX(i + k)).applyMatrix4(collider.matrixWorld)));
      tris.push({ t, box: new THREE.Box3().setFromPoints([t.a, t.b, t.c]).expandByScalar(RADIUS) });
    }
  }
  const body = new THREE.Vector3();
  const near = new THREE.Vector3();
  // The walker is three stacked balls. Any wall inside one pushes it back out,
  // which is also what makes you slide along walls and railings.
  function pushOut(p) {
    for (let pass = 0; pass < 4; pass++) {
      let clear = true;
      for (const h of [STEP_UP + RADIUS + 0.05, 1.05, 1.5]) {
        for (const { t, box } of tris) {
          body.set(p.x, feet + h, p.z);
          if (!box.containsPoint(body)) continue;
          t.closestPointToPoint(body, near);
          const gap = body.distanceTo(near);
          const dx = body.x - near.x;
          const dz = body.z - near.z;
          const flat = Math.hypot(dx, dz);
          if (gap >= RADIUS || flat < 1e-5) continue;
          p.x += (dx / flat) * (RADIUS - gap + 1e-4);
          p.z += (dz / flat) * (RADIUS - gap + 1e-4);
          clear = false;
        }
      }
      if (clear) return true;
    }
    return false;
  }
  function tryMove(dx, dz) {
    const p = { x: walkCam.position.x + dx, z: walkCam.position.z + dz };
    if (!pushOut(p)) return false;
    const floor = floorAt(p.x, p.z);
    if (floor === null) return false;
    const gone = Math.hypot(p.x - walkCam.position.x, p.z - walkCam.position.z);
    walkCam.position.x = p.x;
    walkCam.position.z = p.z;
    feet = floor;
    return gone > Math.hypot(dx, dz) * 0.15;
  }
  function walk(dt) {
    const on = (a) => (held.has(a) ? 1 : 0);
    const turn = on('left') - on('right');
    const ahead = on('ahead') - on('back');
    const side = on('sideRight') - on('sideLeft');
    yaw += turn * TURN * dt;
    let dx = 0;
    let dz = 0;
    if (ahead || side) {
      target = null;
      dx = (-Math.sin(yaw) * ahead + Math.cos(yaw) * side) * SPEED * dt;
      dz = (-Math.cos(yaw) * ahead - Math.sin(yaw) * side) * SPEED * dt;
    } else if (target) {
      dx = target.x - walkCam.position.x;
      dz = target.z - walkCam.position.z;
      const left = Math.hypot(dx, dz);
      const go = reduced ? 0.15 : SPEED * dt;
      if (left < 0.08) target = null;
      else if (left > go) { dx *= go / left; dz *= go / left; }
    }
    if (dx || dz) {
      if (!tryMove(dx, dz)) target = null;
    }
    const y = feet + EYE;
    walkCam.position.y += (y - walkCam.position.y) * Math.min(1, dt * 12);
    const settling = Math.abs(y - walkCam.position.y) > 0.004;
    if (!settling) walkCam.position.y = y;
    walkCam.rotation.set(pitch, yaw, 0);
    return Boolean(turn || ahead || side || target || settling);
  }

  // ── pointer: drag to look, tap the floor to walk there ───────────────────
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (mode !== 'walk' || drag) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw, pitch, moved: 0 };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const k = (walkCam.fov * Math.PI) / 180 / canvas.clientHeight;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
    if (drag.moved < 6) return;
    yaw = drag.yaw + dx * k;
    pitch = Math.max(-1.2, Math.min(1.2, drag.pitch + dy * k));
    draw();
  });
  const drop = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const tapped = e.type === 'pointerup' && drag.moved < 6;
    drag = null;
    if (!tapped) return;
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2),
      walkCam,
    );
    ray.far = 14;
    const hit = ray.intersectObject(collider, false)[0];
    if (!hit) return;
    target = hit.point.clone();
    last = performance.now();
    draw();
  };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);

  // ── keys and on-screen buttons ───────────────────────────────────────────
  const KEYS = {
    ArrowUp: 'ahead', ArrowDown: 'back', ArrowLeft: 'left', ArrowRight: 'right',
    KeyW: 'ahead', KeyS: 'back', KeyA: 'sideLeft', KeyD: 'sideRight', KeyQ: 'left', KeyE: 'right',
  };
  const hold = (what) => { held.add(what); last = performance.now(); draw(); };
  canvas.addEventListener('keydown', (e) => {
    const what = KEYS[e.code];
    if (!what || mode !== 'walk' || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (!e.repeat) hold(what);
  });
  addEventListener('keyup', (e) => held.delete(KEYS[e.code]));
  addEventListener('blur', () => held.clear());
  for (const b of root.querySelectorAll('[data-move]')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); hold(b.dataset.move); });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => held.delete(b.dataset.move));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    // Enter and Space press the button without a pointer: one short step.
    b.addEventListener('click', (e) => {
      if (e.detail) return;
      hold(b.dataset.move);
      setTimeout(() => held.delete(b.dataset.move), 250);
    });
  }

  // ── views ────────────────────────────────────────────────────────────────
  function show(view) {
    held.clear();
    target = null;
    const room = ROOMS[view];
    mode = room ? 'walk' : view;
    root.dataset.mode = mode;
    for (const b of root.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view));
    const upstairs = mode !== 'downstairs';
    for (const [name, mesh] of Object.entries(part)) {
      if (name.startsWith('ceiling')) mesh.visible = mode === 'walk';
      else if (name.startsWith('upper')) mesh.visible = upstairs;
    }
    orbit.enabled = !room;
    if (room) {
      const [x, y, z] = room.at;
      feet = y;
      walkCam.position.set(x, y + EYE, z);
      const [fx, fy, fz] = room.face;
      yaw = Math.atan2(x - fx, z - fz);
      pitch = Math.atan2(fy - y - EYE, Math.hypot(fx - x, fz - z));
      walkCam.rotation.set(pitch, yaw, 0);
    } else {
      orbit.target.set(-0.2, upstairs ? 1.1 : 0.4, 0.9);
      orbitCam.position.set(-9.5, upstairs ? 15 : 14, 14);
      orbit.update();
    }
    draw();
  }
  for (const b of root.querySelectorAll('[data-view]')) b.addEventListener('click', () => show(b.dataset.view));

  resize();
  sky();
  show('upstairs');
  return {
    show, hold, held,
    face: (y) => { yaw = y; draw(); },
    state: () => ({ mode, feet, yaw, at: walkCam.position.toArray() }),
  };
}
