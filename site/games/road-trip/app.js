// Road Trip games: the code shared by /games/road-trip/trivia/, /photo/ and
// /categories/ (/homes/ only forwards to /trivia/, which took its game over). Each page sets <body data-game="..."> and carries only its own
// markup; the parts for other games are simply never wired up.
//
// PRIVACY RULE: a player's location must never be visible to anyone else.
// The position goes from the browser straight to OpenStreetMap (Nominatim,
// OSRM) and Wikimedia, and is kept only in memory. Nothing about places goes
// into localStorage (past games keep a date and a score) or to mouro.ai.
// Town Trivia loads its state's file of home values from mouro.ai
// (homes/data/values/CO.json), which tells mouro.ai the state, never the
// position, and keeps nothing about it. For homes for sale it sends mouro.ai
// a square of the map the car is in (about 35 miles across, down to about 8
// in busy areas), never the position; mouro.ai gets that square's homes from RentCast and records
// nothing about who asked (server/src/homes.js). The
// only thing that uses our realtime server is Categories (car screen +
// remotes), whose room holds the word game alone: letter, category, timer,
// names, scores. The rules in games/road-trip/ reject any other field. Never
// put a town, county, photo or position in a room.
//
// The map and photo services are free and keyless and ask for light use, so
// requests are queued per host and spaced out (Nominatim and OSRM at most one
// a second). Many players would need keyed or self-hosted services.

(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode: play on without saving */ } },
  };
  const textOf = (html) => new DOMParser().parseFromString(html || "", "text/html").body.textContent.trim();

  // ── Polite fetching ─────────────────────────────────────────────────────
  // One queue per host, with a gap after each request. Nominatim and the OSRM
  // demo server both ask for no more than one request a second.
  const GAP = { "nominatim.openstreetmap.org": 1100, "router.project-osrm.org": 1100, "commons.wikimedia.org": 400, "query.wikidata.org": 1000, "en.wikipedia.org": 300 };
  const chains = {};
  function getJSON(url) {
    const host = new URL(url).host;
    const run = (chains[host] || Promise.resolve()).then(async () => {
      // A stuck request would hold up the whole queue for its host, so give up after 15 s.
      const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout?.(15000) });
      if (!res.ok) throw new Error(`${host} answered ${res.status}`);
      return res.json();
    });
    chains[host] = run.catch(() => {}).then(() => sleep(GAP[host] || 150));
    return run;
  }
  const qs = (o) => new URLSearchParams(o).toString();
  const NOMINATIM = "https://nominatim.openstreetmap.org";
  const WIKIDATA = "https://www.wikidata.org/w/api.php";

  // ── Geometry ([lon, lat] everywhere, like GeoJSON) ───────────────────────
  const rad = (d) => d * Math.PI / 180;
  function dist(a, b) {
    const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
    const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  // Compass bearing from a to b, in degrees (0 north, 90 east).
  function bearing(a, b) {
    const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
    const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  // The point m metres from p in the direction deg.
  function offset(p, deg, m) {
    const d = m / 6371000, la1 = rad(p[1]), lo1 = rad(p[0]);
    const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(rad(deg)));
    const lo2 = lo1 + Math.atan2(Math.sin(rad(deg)) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
    return [lo2 * 180 / Math.PI, la2 * 180 / Math.PI];
  }
  function projSeg(p, a, b) {
    const k = Math.cos(rad(p[1]));
    const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
    const L = dx * dx + dy * dy;
    let t = L ? (((p[0] - a[0]) * k) * dx + (p[1] - a[1]) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    return { t, d: dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) };
  }

  // A route is the OSRM polyline plus running totals of time and distance.
  function makeRoute(osrm) {
    const r = osrm.routes[0];
    const coords = r.geometry.coordinates;
    const segDur = [], segDist = [];
    for (const leg of r.legs) { segDur.push(...leg.annotation.duration); segDist.push(...leg.annotation.distance); }
    const cumDur = [0], cumDist = [0];
    for (let i = 0; i < segDur.length; i++) { cumDur.push(cumDur[i] + segDur[i]); cumDist.push(cumDist[i] + segDist[i]); }
    return { coords, segDur, segDist, cumDur, cumDist, n: coords.length, duration: cumDur[cumDur.length - 1], distance: cumDist[cumDist.length - 1] };
  }
  // Nearest point on the route: search near the last match first, the whole route if that fails.
  function snap(route, p, hint = 0) {
    let best = { d: Infinity, i: 0, t: 0 };
    const scan = (lo, hi) => {
      for (let i = Math.max(0, lo); i <= Math.min(route.n - 2, hi); i++) {
        const r = projSeg(p, route.coords[i], route.coords[i + 1]);
        if (r.d < best.d) best = { d: r.d, i, t: r.t };
      }
    };
    scan(hint - 40, hint + 800);
    if (best.d > 300) scan(0, route.n - 2);
    best.time = route.cumDur[best.i] + route.segDur[best.i] * best.t;
    best.meters = route.cumDist[best.i] + route.segDist[best.i] * best.t;
    return best;
  }
  function pointAtTime(route, t) {
    t = Math.max(0, Math.min(route.duration, t));
    let lo = 0, hi = route.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (route.cumDur[m] <= t) lo = m; else hi = m; }
    const seg = route.segDur[lo] || 1, f = Math.min(1, (t - route.cumDur[lo]) / seg);
    const a = route.coords[lo], b = route.coords[Math.min(lo + 1, route.n - 1)];
    return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], i: lo };
  }

  // ── Services ────────────────────────────────────────────────────────────
  async function geocode(text) {
    const hits = await getJSON(`${NOMINATIM}/search?${qs({ q: text, format: "jsonv2", limit: 1, "accept-language": "en" })}`);
    if (!hits.length) throw new Error(`Couldn’t find “${text}”.`);
    return { p: [+hits[0].lon, +hits[0].lat], name: hits[0].name || text };
  }
  async function fetchRoute(from, to) {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.join(",")};${to.join(",")}?${qs({ overview: "full", geometries: "geojson", annotations: "duration,distance" })}`;
    const data = await getJSON(url);
    if (data.code !== "Ok" || !data.routes?.length) throw new Error("No driving route between those places.");
    return makeRoute(data);
  }
  const reverse = (p, zoom) => getJSON(`${NOMINATIM}/reverse?${qs({ lat: p[1], lon: p[0], zoom, format: "jsonv2", extratags: 1, addressdetails: 1, "accept-language": "en" })}`);
  function myPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(new Error("This browser can’t share its location."));
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve([pos.coords.longitude, pos.coords.latitude]),
        (err) => reject(new Error(err.code === 1 ? "Location is turned off for this page. Allow it in the browser’s settings, or try the demo drive." : "Couldn’t get a GPS fix. Try again in a moment.")),
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
    });
  }

  // ── Trip state ──────────────────────────────────────────────────────────
  let trip = null;

  function tripClock() {
    if (!trip) return 0;
    return trip.demo ? trip.vtime : (Date.now() - trip.startedAt) / 1000;
  }
  const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; const ss = String(s % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`; };
  const minutes = (s) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
  const miles = (m) => trip?.imperial ? `${(m / 1609.34).toFixed(m < 16093 ? 1 : 0)} mi` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;

  function addScore(n) { trip.score += n; $("score").textContent = trip.score; }

  // Each page is one game: <body data-game="trivia|photo|categories">.
  const GAME = document.body.dataset.game;
  const has = (id) => !!document.getElementById(id);
  const DEMO_FROM = "Boulder, Colorado", DEMO_TO = "Colorado Springs, Colorado";

  // No destination, ever: live, a game just follows the phone and looks at
  // what is around the car. Only the demo drive has a route, a fixed one.
  async function startTrip(demo) {
    const msg = $("setupMsg");
    msg.className = "msg"; msg.textContent = demo ? "Planning the demo drive…" : "Getting your location…";
    $("start").disabled = true; $("demo").disabled = true;
    try {
      let route = null, dest = null, from, destName = "";
      if (demo) {
        // A page can offer other demo routes: <select id="demoRoute"> with "From|To" values.
        const [demoFrom, demoTo] = has("demoRoute") ? $("demoRoute").value.split("|") : [DEMO_FROM, DEMO_TO];
        from = (await geocode(demoFrom)).p;
        msg.textContent = "Finding the route…";
        dest = await geocode(demoTo); destName = demoTo;
      } else {
        from = await myPosition();
      }
      if (dest) {
        route = await fetchRoute(from, dest.p);
      }
      trip = {
        demo, route, dest, destName, score: 0, startedAt: Date.now(),
        vtime: 0, speed: +$("speed").value, paused: false,
        pos: from, snap: route ? snap(route, from) : null, heading: null, headFrom: null, headingAt: 0,
        // Town Trivia is the trivia and the home prices in one game.
        imperial: false, trivia: GAME === "trivia", homes: GAME === "trivia", photo: GAME === "photo", state: null,
        jokesUsed: new Set(), kindsAt: {}, townQid: null, lastPriced: null, lastLine: "", squares: new Map(),
        town: undefined, county: undefined, queue: [], showing: null, triviaTypes: [], seenPlaces: new Set(), places: 0,
        round: null, usedPhotos: new Set(), photoSearching: false, photoRetryAt: 0,
        lastPoll: 0, lastPollPos: null, polling: false, timers: [], watch: null, done: false,
        answered: 0, correct: 0, photos: 0,
      };
      trip.people = trip.trivia ? startPeople(demo) : null;
      msg.textContent = "";
      showTrip();
      if (demo) {
        trip.timers.push(setInterval(demoTick, 500));
      } else {
        trip.watch = navigator.geolocation.watchPosition(
          (pos) => onFix([pos.coords.longitude, pos.coords.latitude]),
          (err) => { if (err.code === 1) say("Location was turned off, so the game can’t follow you any more.", true); },
          { enableHighAccuracy: true, maximumAge: 5000 });
      }
      trip.timers.push(setInterval(tick, 1000));
      keepAwake();
      onFix(from);
      tick();
    } catch (err) {
      msg.className = "msg err"; msg.textContent = err.message || String(err);
      trip = null;
    } finally {
      $("demo").disabled = false; updateStartButton();
    }
  }

  function showTrip() {
    $("setup").hidden = true; $("pastCard").hidden = true;
    $("trip").hidden = false; $("pause").hidden = !trip.demo; $("pause").textContent = "Pause";
    $("end").textContent = "End";
    $("score").textContent = "0"; $("tripMsg").textContent = trip.demo ? `Demo drive at ${trip.speed}× speed. Trip time runs ${trip.speed}× faster too.` : "";
    if (trip.trivia) $("where").textContent = "Finding where we are…";
    else if (trip.route) { $("where").innerHTML = "Demo drive to <em></em>"; $("where").querySelector("em").textContent = trip.destName; }
    else $("where").textContent = `Photos from within ${far(PHOTO_KM)} of the car`;
    $("progress").hidden = !trip.route;
    $("leftLabel").textContent = trip.route ? "To go" : trip.photo ? "Photos" : "Places";
    if (trip.trivia) { $("triviaCard").hidden = false; setTriviaIdle("The first question arrives as soon as we know which town we’re in."); }
    if (trip.homes) { $("nearbyCard").hidden = false; $("nearby-title").textContent = "Finding homes for sale near you…"; $("nearbyTiers").textContent = ""; $("nearbyAll").textContent = ""; $("nearbyMore").hidden = true; $("nearbyNote").textContent = ""; }
    if (trip.photo) { $("photoCard").hidden = false; resetPhotoCard("Looking for a photo of something near the car…"); }
    if (has("scoreLabel")) $("scoreLabel").textContent = "Score";
    renderPeople();
    window.scrollTo({ top: 0 });
  }

  function say(text, bad = false) { const m = $("tripMsg"); m.textContent = text; m.className = bad ? "msg err" : "msg"; }

  // Demo: the car drives the route by itself, at route speed times the multiplier.
  function demoTick() {
    if (!trip || trip.paused || trip.done) return;
    trip.vtime = Math.min(trip.route.duration, trip.vtime + 0.5 * trip.speed);
    onFix(pointAtTime(trip.route, trip.vtime).p);
  }

  function onFix(p) {
    if (!trip || trip.done) return;
    trip.pos = p;
    // Direction of travel: from the last fix at least 40 m back.
    if (!trip.headFrom) trip.headFrom = p;
    else if (dist(trip.headFrom, p) >= 40) { trip.heading = bearing(trip.headFrom, p); trip.headFrom = p; trip.headingAt = Date.now(); }
    if (trip.homes) updateNearby();
    if (p[1] > 18 && p[1] < 72 && p[0] < -50) trip.imperial = true; // US, as far as distances go
    if (trip.route) {
      const s = snap(trip.route, p, trip.snap.i);
      if (s.time >= trip.snap.time - 30) trip.snap = s;
    }
    if (trip.trivia) pollPlace();
    if (trip.route && trip.route.duration - trip.snap.time < 45) arrive();
  }
  // Which way the car is going, or null when it has stood still for two minutes.
  const heading = () => (trip.heading != null && (trip.demo || Date.now() - trip.headingAt < 120000) ? trip.heading : null);

  function tick() {
    if (!trip || trip.done) return;
    $("clock").textContent = mmss(tripClock());
    if (trip.route) {
      $("left").textContent = minutes(trip.route.duration - trip.snap.time);
      $("left").title = miles(trip.route.distance - trip.snap.meters);
      $("bar").style.width = `${Math.min(100, 100 * trip.snap.time / trip.route.duration).toFixed(1)}%`;
    } else $("left").textContent = trip.photo ? trip.photos : trip.places;
    if (trip.photo && !trip.round && !trip.photoSearching && tripClock() >= trip.photoRetryAt) findPhoto();
  }

  function summary() {
    return trip.people ? `${standings(trip.people)}.` : trip.trivia
      ? `${trip.correct} of ${trip.answered} right, ${trip.score} points.`
      : `${trip.correct} of ${trip.photos} photo${trip.photos === 1 ? "" : "s"} right, ${trip.score} points.`;
  }

  function arrive() {
    if (trip.done) return;
    trip.done = true;
    $("where").innerHTML = `Arrived in <em></em>`; $("where").querySelector("em").textContent = trip.destName;
    say(`Trip over. ${summary()}`);
    $("end").textContent = "Done";
    $("left").textContent = "0 min"; $("bar").style.width = "100%";
    if (trip.photo) { trip.round = null; resetPhotoCard("Demo drive over. No more photos."); }
    $("pause").hidden = true;
    saveHistory();
    stopTimers();
  }

  function stopTimers() {
    if (!trip) return;
    stopNotifications();
    trip.timers.forEach(clearInterval); trip.timers = [];
    if (trip.watch != null) navigator.geolocation.clearWatch(trip.watch);
    trip.watch = null;
    releaseAwake();
  }

  function endTrip() {
    if (!trip) return;
    if (!trip.done) { saveHistory(); stopTimers(); }
    // End is what finishes a drive: its saved scores go with it.
    if (trip.people && !trip.demo) store.set(DRIVE, null);
    trip = null;
    $("trip").hidden = true;
    if (has("triviaCard")) $("triviaCard").hidden = true;
    if (has("photoCard")) $("photoCard").hidden = true;
    if (has("nearbyCard")) $("nearbyCard").hidden = true;
    $("setup").hidden = false;
    updateStartButton();
    renderHistory();
    renderDrive();
  }

  // Past games keep only a date and a score (and, when people's names were
  // typed, their names and points): no places, so nobody else using
  // this phone can see where it has been.
  const HISTORY = `roadtrip.history.${GAME}`;
  function saveHistory() {
    // A drive carried on after a reload counts even if nothing was answered since.
    if (!trip || trip.saved || (trip.answered === 0 && trip.photos === 0 && !trip.people?.some((p) => p.asked))) return;
    trip.saved = true;
    const list = store.get(HISTORY) || [];
    list.unshift({ demo: trip.demo, score: trip.score, date: new Date().toISOString().slice(0, 10), ...(trip.people ? { who: standings(trip.people) } : {}) });
    store.set(HISTORY, list.slice(0, 8));
  }
  function renderHistory() {
    if (!has("pastCard")) return;
    const list = store.get(HISTORY) || [];
    $("pastCard").hidden = !list.length;
    const box = $("history"); box.textContent = "";
    for (const h of list) {
      const row = document.createElement("div");
      const name = document.createElement("span"); name.textContent = `${h.date}${h.demo ? " · demo drive" : ""}`;
      const pts = document.createElement("strong"); pts.textContent = h.who || `${h.score} pts`;
      row.append(name, pts); box.append(row);
    }
  }

  // Keep the screen on during a trip: without it the phone sleeps and GPS stops.
  let wake = null;
  async function keepAwake() { try { wake = await navigator.wakeLock?.request("screen"); } catch { /* not supported or refused */ } }
  function releaseAwake() { try { wake?.release(); } catch { /* already gone */ } wake = null; }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && ((trip && !trip.done) || cat)) keepAwake(); });

  // ── Town trivia ─────────────────────────────────────────────────────────
  // Each place gets a trivia question, then a guess at what homes cost there.
  const ASKS = ["trivia", "price"];
  const SETTLEMENT = new Set(["city", "town", "village", "hamlet", "municipality", "borough", "suburb"]);

  async function pollPlace() {
    const realGap = trip.demo ? 4000 : 30000;
    if (trip.polling || Date.now() - trip.lastPoll < realGap) return;
    if (!trip.demo && trip.lastPollPos && dist(trip.lastPollPos, trip.pos) < 300) return;
    trip.polling = true; trip.lastPoll = Date.now(); trip.lastPollPos = trip.pos;
    const here = trip.pos, t = trip;
    try {
      const r = await reverse(here, 10);
      if (trip !== t) return;
      const a = r.address || {};
      const town = a.city || a.town || a.village || a.hamlet || a.municipality || null;
      const county = a.county || a.state_district || null;
      const iso = a["ISO3166-2-lvl4"] || "";
      if (/^US-[A-Z]{2}$/.test(iso)) trip.state = iso.slice(3);
      const townQid = SETTLEMENT.has(r.addresstype) && r.name === town ? r.extratags?.wikidata : null;
      const firstFix = trip.town === undefined;
      const newCounty = county && county !== trip.county;
      const newTown = town && town !== trip.town;
      if (newTown || newCounty) trip.places += (newTown ? 1 : 0) + (newCounty ? 1 : 0);
      trip.town = town; trip.county = county;
      if (newTown) trip.townQid = townQid;
      renderWhere();
      if (newCounty) {
        const c = await reverse(here, 8);
        if (trip !== t) return;
        const qid = c.addresstype === "county" || c.name === county ? c.extratags?.wikidata : null;
        trip.countyQid = qid;
        // The town is the better subject (and has homes for sale), so a county
        // only gets questions where there is no town.
        if (!town) for (const ask of ASKS) enqueue({ kind: "county", name: county, qid, firstFix, ask });
      }
      if (newTown) for (const ask of ASKS) enqueue({ kind: "town", name: town, qid: townQid, county, firstFix, ask });
      // A quiet stretch with no new town: more about this town if there is
      // more, otherwise a town nearby.
      const quiet = tripClock() - (t.lastAsked ?? 0) > 4 * 60;
      if (quiet && !t.queue.length && !t.showing && !moreAbout(t)) queueNearby();
    } catch { /* offline for a moment: the next fix tries again */ }
    finally { t.polling = false; }
  }

  // Places people live within 25 km in the current county, nearest first:
  // cities and towns, and unincorporated communities and census-designated
  // places too. The position is
  // rounded to about a kilometre before it goes to Wikidata.
  // Human settlement, unincorporated community (US), census-designated place,
  // US town/city, city, town, village, hamlet, municipality, big city.
  const PLACE_TYPES = "wd:Q486972 wd:Q17343829 wd:Q498162 wd:Q15127012 wd:Q1093829 wd:Q515 wd:Q3957 wd:Q532 wd:Q5084 wd:Q2154459 wd:Q1549591";
  async function nearbyTowns(pos, countyQid, km = 25) {
    const lon = pos[0].toFixed(2), lat = pos[1].toFixed(2);
    const inCounty = countyQid && /^Q\d+$/.test(countyQid) ? `?p wdt:P131 wd:${countyQid}.` : "";
    const rows = await sparql(`SELECT ?p ?dist WHERE {
      SERVICE wikibase:around { ?p wdt:P625 ?loc. bd:serviceParam wikibase:center "Point(${lon} ${lat})"^^geo:wktLiteral; wikibase:radius "${km}"; wikibase:distance ?dist. }
      ${inCounty}
      ?p wdt:P31 ?type. VALUES ?type { ${PLACE_TYPES} }
      ?p wikibase:sitelinks ?links. FILTER(?links >= 2)
    } ORDER BY ?dist LIMIT 20`);
    const seen = new Set(), list = [];
    for (const row of rows) if (/^Q\d+$/.test(row.p) && !seen.has(row.p)) { seen.add(row.p); list.push({ qid: row.p, km: +row.dist }); }
    if (!list.length) return [];
    const ents = await entities(list.map((x) => x.qid), "labels|descriptions");
    // Towns, not the county itself, metro areas or census areas.
    return list.map((x) => ({ ...x, name: ents[x.qid]?.labels?.en?.value?.split(",")[0], desc: ents[x.qid]?.descriptions?.en?.value || "" }))
      .filter((x) => x.name && !/\b(metropolitan|statistical area|census tract|region)\b/i.test(x.desc) && !/^county\b/i.test(x.desc));
  }

  // Only what is around the car: 5 miles in this county, then 10, 15 and at
  // most 25 miles anywhere. The card says how far it's looking, and the
  // question says how far away the town is.
  const SEARCH = [[8, true], [16, false], [25, false], [40, false]];
  const far = (km) => trip?.imperial ? `${Math.max(1, Math.round(km / 1.609))} mi` : `${Math.max(1, Math.round(km))} km`;
  async function queueNearby() {
    const t = trip;
    if (!t || t.nearbyBusy) return;
    t.nearbyBusy = true;
    const unseen = (list) => list.find((x) => !t.seenPlaces.has(`town:${x.qid}:trivia`) && x.name !== t.town);
    try {
      let next = null;
      for (const [km, inCounty] of SEARCH) {
        if (trip !== t) return;
        if (!t.showing) $("triviaWait").textContent = `Looking for a town within ${far(km)}…`;
        const key = `${km}:${inCounty ? t.countyQid : ""}`;
        // Reuse a search until we've moved 8 km.
        if (!t.nearbyCache || dist(t.nearbyAt, t.pos) > 8000) { t.nearbyCache = {}; t.nearbyAt = t.pos; }
        t.nearbyCache[key] ??= await nearbyTowns(t.pos, inCounty ? t.countyQid : null, km);
        next = unseen(t.nearbyCache[key]);
        if (next) break;
      }
      if (trip !== t) return;
      if (next) for (const ask of ASKS) enqueue({ kind: "town", name: next.name, qid: next.qid, nearby: next.km, ask });
      else {
        t.lastAsked = tripClock(); // nothing new close by: wait another quiet stretch
        if (!t.showing) $("triviaWait").textContent = `No towns we haven’t asked about within ${far(40)}. Next question at the next town.`;
      }
    } catch { /* try again on a later fix */ }
    finally { t.nearbyBusy = false; }
  }

  function renderWhere() {
    const w = $("where");
    if (!trip.town && !trip.county) { w.textContent = "Somewhere along the road"; return; }
    w.innerHTML = "";
    const em = document.createElement("em"); em.textContent = trip.town || trip.county;
    w.append(trip.town ? "In " : "Crossing ", em);
    if (trip.town && trip.county) w.append(` · ${trip.county}`);
  }

  function enqueue(item) {
    const key = item.key || `${item.kind}:${item.qid || item.name}:${item.ask}`;
    if (trip.seenPlaces.has(key)) return;
    item.state ??= trip.state;
    trip.seenPlaces.add(key);
    // Busy stretches of road cross a lot of boundaries: keep the newest few.
    trip.queue.push(item);
    while (trip.queue.length > 6) trip.queue.shift();
    if (!trip.showing) nextTrivia();
    else if (trip.currentQ?.done) $("triviaNext").hidden = false;
  }

  async function nextTrivia() {
    const t = trip;
    while (trip === t && trip.queue.length) {
      const item = trip.queue.shift();
      trip.showing = item; trip.lastTried = item;
      setTriviaIdle(item.ask === "price" ? `Looking up what homes cost in ${item.name}…` : item.nearby != null ? `Looking up ${item.name}, nearby…` : item.more ? `One more about ${item.name}…` : `Crossing into ${item.name}. Looking it up…`);
      let q = null;
      try { q = await (item.ask === "price" ? buildHomes(item) : buildTrivia(item)); } catch { q = null; }
      if (trip !== t) return;
      if (q) { if (item.nearby != null) trip.nearbyMisses = 0; showTrivia(q); return; }
    }
    if (trip === t) {
      trip.showing = null; setTriviaIdle("Next question when we cross into a new town or county.");
      if (t.lastTried?.nearby != null && (t.nearbyMisses = (t.nearbyMisses || 0) + 1) <= 3) queueNearby();
    }
  }

  // ── Making any town's question funny ────────────────────────────────────
  // Nothing here is written for a particular town: the same jokes work
  // anywhere. Each question built from Wikidata gets one silly wrong answer
  // (DECOY) and a line after the reveal (QUIP), picked by the kind of
  // question; {p} is the town. A joke is used once a trip, so they don't wear
  // out, and when a kind's jokes run out its questions go back to plain.
  const DECOY = {
    population: ["Twelve, and they all know each other", "Nobody is sure. They keep moving", "It depends whether you count the cows", "Everyone you saw at the gas station, plus two"],
    elevation: ["High enough to ruin a cake recipe", "Sea level, if the sea were very lost", "Higher than it looks from the car"],
    area: ["About one long walk", "Smaller than its parking lots suggest", "Three stoplights by two stoplights"],
    born: ["Nobody. Everyone here moved from somewhere else", "A very famous dog", "The person who invented the rest stop"],
    filmed: ["{p}: The Movie (straight to video)", "A car commercial, probably", "Every scene where someone says “we’re not lost”"],
    twin: ["Atlantis", "Another {p}, to save on signs", "The Moon, pending paperwork"],
    event: ["The Great Parking Dispute", "The day the only stoplight turned green", "The first annual argument about the name"],
    landmark: ["The world’s most photographed gas station", "A bench with a truly excellent view", "The World’s Largest Something"],
    building: ["A very ambitious shed", "The town’s first, and last, skyscraper", "A bank that became a brewery, naturally"],
    namesake: ["A man named {p}, presumably", "A typo that nobody fixed", "The founder’s horse"],
    near: ["Narnia", "The middle of nowhere, officially", "That place we passed an hour ago"],
    county: ["Its own county, out of spite", "No county would take it", "Whichever one has lower taxes"],
    story: ["The mayor lost a footrace to a goat, and the goat got the job", "The whole town moved one mile east to settle a bet", "Residents voted to secede over a parking ticket"],
    truth: ["It has more roundabouts than residents", "It is legally a very large village", "Its official bird is the plastic flamingo"],
    nickname: ["The town with the nice gas station", "Whichever one we just passed", "All of them. The nickname gets passed around"],
  };
  const QUIP = {
    born: ["They left, as famous people tend to.", "The welcome sign probably mentions it. Twice.", "Somewhere in town there’s a plaque nobody reads."],
    filmed: ["The town has been dining out on it ever since.", "Somewhere here there’s a diner with a signed photo on the wall.", "Locals will still tell you where the catering truck parked."],
    twin: ["Sister cities: the pen pals of geography.", "The two mayors have almost certainly swapped a plaque.", "Nobody in either town could find the other on a map."],
    event: ["There is almost certainly a plaque.", "The locals have an opinion about it. Don’t ask unless you have time."],
    landmark: ["Worth a look, if it’s on your side of the car.", "Whoever is driving doesn’t get to look."],
    building: ["Somebody’s grandparents probably got married there.", "It has been at least three other things since."],
    namesake: ["Towns get named after somebody, and usually it’s a man with a beard.", "Good luck getting a town named after you these days."],
    near: ["Close enough to wave at.", "They probably share a rivalry and a high school football schedule."],
    county: ["County lines: where the road suddenly gets better or worse.", "The county seat gets the courthouse and the good diner."],
    nickname: ["Every town has a nickname. Most of them picked it themselves."],
  };
  function joke(pool, place) {
    const left = (pool || []).filter((x) => !trip.jokesUsed.has(x));
    if (!left.length) return "";
    const pick = left[Math.floor(Math.random() * left.length)];
    trip.jokesUsed.add(pick);
    return pick.replaceAll("{p}", place);
  }
  // Swap one wrong answer for a silly one, and add a line for after the reveal.
  function funnyUp(q, kind, place) {
    const decoy = joke(DECOY[kind], place);
    if (decoy && q.options?.length === 4) {
      const wrong = [0, 1, 2, 3].filter((i) => i !== q.answer);
      q.options = q.options.slice();
      q.options[wrong[Math.floor(Math.random() * wrong.length)]] = decoy;
    }
    q.punch ??= joke(QUIP[kind], place);
    return q;
  }
  // Lines worked out from the number itself, for the number questions.
  const NUMBER_QUIP = {
    population(n) {
      if (n < 1500) return "You could meet all of them before lunch.";
      const miles = Math.round(n * 1.5 / 1609.34);
      return n > 60000 && Math.random() < 0.5
        ? `That’s about ${(n / 65000).toFixed(1)} sold-out football stadiums.`
        : `If they all held hands along the highway, the line would run about ${nf(Math.max(1, miles))} miles.`;
    },
    elevation(metres) {
      const ft = metres / 0.3048;
      return ft >= 2500 ? `Water boils at about ${Math.round(212 - ft / 500)}°F up here instead of 212°F, so pasta takes a little longer.` : "Low enough that nobody gets to blame the altitude.";
    },
    area(km2) { return `That’s about ${nf(Math.round(km2 * 247.1 / 1.32))} football fields, if anyone offers to mow it.`; },
  };

  // On a quiet stretch: another question about the town we're still in, of a
  // kind it hasn't had yet. Three a town at most.
  function moreAbout(t) {
    const used = t.kindsAt[t.townQid];
    if (!t.town || !t.townQid || !used || used.size >= 3) return false;
    const key = `more:${t.townQid}:${used.size}`;
    if (t.seenPlaces.has(key)) return false;
    enqueue({ kind: "town", name: t.town, qid: t.townQid, ask: "trivia", more: true, key });
    return true;
  }

  // A different line every time somebody answers.
  const RIGHT = ["Right!", "Correct. Somebody has been reading the plaques.", "Yes! Treat yourself at the next gas station.", "Right. The back seat is impressed.", "Correct, and without asking the driver.", "Nailed it.", "Right! That one goes on the fridge.", "Yes. Suspiciously fast, too.", "Correct. Were you here before?", "Right. Show-off."];
  const WRONG = ["Not quite.", "Nope, but it was said with confidence.", "No. A bold guess, though.", "Wrong, but the scenery is nice.", "Not this time.", "No, and the town heard that.", "Incorrect. Blame the altitude.", "Nope. Ask for a recount at the next exit.", "No. The driver would have got it.", "Wrong. Nobody tell the locals."];
  let lastReact = "";
  function react(right) {
    const pool = (right ? RIGHT : WRONG).filter((x) => x !== lastReact);
    return (lastReact = pool[Math.floor(Math.random() * pool.length)]);
  }

  function setTriviaIdle(text) {
    $("trivia-title").textContent = "Waiting for the next town";
    $("triviaQ").textContent = ""; $("triviaOpts").textContent = "";
    $("triviaAfter").hidden = true; $("triviaWait").textContent = text;
    $("triviaPhoto").hidden = true;
  }

  async function entities(ids, props) {
    const data = await getJSON(`${WIKIDATA}?${qs({ action: "wbgetentities", ids: ids.join("|"), props, languages: "en", sitefilter: "enwiki", format: "json", origin: "*" })}`);
    return data.entities || {};
  }
  function bestClaim(claims, p) {
    const list = (claims?.[p] || []).filter((c) => c.rank !== "deprecated" && c.mainsnak?.datavalue);
    if (!list.length) return null;
    const preferred = list.filter((c) => c.rank === "preferred");
    const pool = preferred.length ? preferred : list;
    const year = (c) => { const v = c.qualifiers?.P585?.[0]?.datavalue?.value?.time; return v ? parseInt(v.slice(1, 5), 10) : 0; };
    return pool.slice().sort((a, b) => year(b) - year(a))[0].mainsnak.datavalue.value;
  }
  // Two significant figures, so the options read as "about" numbers.
  const round2 = (n) => { if (n <= 0) return 0; const p = 10 ** (Math.floor(Math.log10(n)) - 1); return Math.round(n / p) * p; };
  function numberChoices(value, mults, fmt) {
    const truth = round2(value), seen = new Set([truth]), wrong = [];
    for (const m of shuffle(mults.slice())) {
      const x = round2(value * m);
      if (x > 0 && !seen.has(x)) { seen.add(x); wrong.push(x); }
      if (wrong.length === 3) break;
    }
    return choices(fmt(truth), wrong.map(fmt));
  }
  function choices(right, wrong) {
    const options = shuffle([right, ...wrong.slice(0, 3)]);
    return { options, answer: options.indexOf(right) };
  }
  const nf = (n) => n.toLocaleString("en-US");

  async function buildTrivia(item) {
    if (!item.qid) return null;
    const ents = await entities([item.qid], "claims|sitelinks|labels");
    const e = ents[item.qid];
    if (!e || e.missing !== undefined) return null;
    const c = e.claims || {};
    const label = e.labels?.en?.value || item.name;
    const kinds = [];

    const pop = bestClaim(c, "P1082");
    if (pop && +pop.amount >= 50) kinds.push(["population", () => ({
      question: `About how many people live in ${label}?`, punch: NUMBER_QUIP.population(+pop.amount),
      ...numberChoices(+pop.amount, [0.2, 0.35, 0.55, 1.9, 3, 4.5], (n) => nf(n)),
    })]);

    const elev = bestClaim(c, "P2044");
    if (elev) {
      const metres = elev.unit?.endsWith("Q3710") ? +elev.amount * 0.3048 : +elev.amount;
      const imperial = trip.imperial, v = imperial ? metres / 0.3048 : metres;
      if (v >= (imperial ? 300 : 100)) kinds.push(["elevation", () => ({
        question: `How high above sea level is ${label}?`, punch: NUMBER_QUIP.elevation(metres),
        ...numberChoices(v, [0.3, 0.5, 0.7, 1.5, 2, 2.8], (n) => `${nf(n)} ${imperial ? "ft" : "m"}`),
      })]);
    }

    const area = bestClaim(c, "P2046");
    if (area) {
      const km2 = area.unit?.endsWith("Q232291") ? +area.amount * 2.58999 : area.unit?.endsWith("Q712226") ? +area.amount : NaN;
      const imperial = trip.imperial, v = imperial ? km2 / 2.58999 : km2;
      if (v >= 1) kinds.push(["area", () => ({
        question: `How much land does ${label} cover?`, punch: NUMBER_QUIP.area(km2),
        ...numberChoices(v, [0.25, 0.4, 0.6, 1.7, 2.5, 4], (n) => `${nf(n)} ${imperial ? "sq mi" : "km²"}`),
      })]);
    }


    // The plain numbers above are the last resort. First come events and
    // notable buildings (what happened here, what is this building), then
    // famous people, films, nicknames, namesakes and sister cities, with wrong
    // answers taken from the towns nearby. No guessing years: not much fun.
    const title = e.sitelinks?.enwiki?.title;
    let article = null;
    if (title) { try { article = await readArticle(title); } catch { article = null; } }
    const exciting = await excitingKinds(item, e, label, article);
    const recent = trip.triviaTypes.slice(-3);
    const fresh = (list) => [...shuffle(list.filter(([k]) => !recent.includes(k))), ...shuffle(list.filter(([k]) => recent.includes(k)))];
    const PRIME = ["building", "event", "story", "landmark"];
    const known = exciting.filter(([k]) => k === "known");
    // Number questions are the last resort, and don't repeat: elevation and
    // area at most once a trip, population at most twice.
    const asked = (k) => trip.triviaTypes.filter((x) => x === k).length;
    const numbers = kinds.filter(([k]) => (k === "population" ? asked(k) < 2 : asked(k) < 1));
    // Variety: the kinds asked least this trip come first (events and
    // buildings win ties), and never the same kind twice in a row.
    const last = trip.triviaTypes[trip.triviaTypes.length - 1];
    const rank = ([k]) => asked(k) * 10 + (PRIME.includes(k) ? 0 : 1) + (k === last ? 100 : 0) + Math.random();
    const varied = exciting.filter(([k]) => k !== "known").map((x) => [rank(x), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
    // A second or third question about the same town is never of a kind it has had.
    const usedHere = (trip.kindsAt[item.qid] ??= new Set());
    const pick = [...known, ...varied, ...fresh(numbers)].filter(([k]) => !usedHere.has(k));
    if (!pick.length) return null;
    let q = null, kind = null;
    for (const [k, make] of pick.slice(0, 10)) {
      try { q = await make(); } catch { q = null; }
      if (q) { kind = k; break; }
    }
    if (!q) return null;
    trip.triviaTypes.push(kind);
    usedHere.add(kind);
    funnyUp(q, kind, label.split(",")[0]);

    const link = q.storyLink || (title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}` : "");
    // Never repeat the sentence the question was built from; a story question's fact is the story.
    let fact = q.storyFact || (article ? pickFew(article.lively.filter((x) => x !== q.source), 1, 3)[0] || "" : "");
    const lately = article?.recent.find((x) => x !== q.source) || "";
    if (title) {
      if (!fact) {
        try {
          const sum = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`);
          fact = trimFact(sum.extract || "");
        } catch { /* the question still works without the fact */ }
      }
    }
    return { ...q, title: label, kind: item.kind, questionKind: kind, fact, lately, link, firstFix: item.firstFix, nearby: item.nearby, more: item.more };
  }

  // ── Exciting trivia from Wikidata's query service ──────────────────────
  // The planner hint keeps these quick (well under two seconds even for a big
  // city); without it some take a minute.
  const WDQS = "https://query.wikidata.org/sparql";
  async function sparql(query) {
    const d = await getJSON(`${WDQS}?${qs({ query, format: "json" })}`);
    const ENTITY = "http://www.wikidata.org/entity/";
    return (d.results?.bindings || []).map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value.startsWith(ENTITY) ? v.value.slice(ENTITY.length) : v.value])));
  }
  // Populated places within 40 km of a town, biggest first: never places
  // inside it, the county or metro area around it, or anything centred within
  // 3 km (Denver County is Denver), or a wrong answer could be right too.
  async function nearbyPlaces(qid, km = 40) {
    const rows = await sparql(`SELECT ?p ?pop WHERE {
      wd:${qid} wdt:P625 ?c.
      SERVICE wikibase:around { ?p wdt:P625 ?loc. bd:serviceParam wikibase:center ?c; wikibase:radius "${km}"; wikibase:distance ?dist. }
      FILTER(?dist > 3)
      OPTIONAL { ?p schema:description ?d. FILTER(LANG(?d) = "en") }
      FILTER(!BOUND(?d) || !REGEX(?d, "metropolitan|urban|corridor|diocese|region|statistical", "i"))
      ?p wdt:P1082 ?pop. FILTER(?pop >= 2000 && ?p != wd:${qid})
      FILTER NOT EXISTS { ?p wdt:P131 wd:${qid} }
      FILTER NOT EXISTS { wd:${qid} wdt:P131 ?p }
      FILTER NOT EXISTS { wd:${qid} wdt:P361 ?p }
    } ORDER BY DESC(?pop) LIMIT 24`);
    return [...new Set(rows.map((r) => r.p))].filter((id) => /^Q\d+$/.test(id));
  }
  // Rivers, creeks, peaks, lakes, reservoirs, passes, forests, parks… between
  // `from` and `to` km of a place, best documented first. The planner hint
  // makes it start from the places nearby, not from every river on Earth.
  const FEATURE_TYPES = "wd:Q4022, wd:Q47521, wd:Q8502, wd:Q207326, wd:Q23397, wd:Q131681, wd:Q133056, wd:Q612741, wd:Q35509, wd:Q34038, wd:Q1437459, wd:Q46169";
  async function naturalFeatures(qid, from, to) {
    const rows = await sparql(`SELECT ?x ?dist ?links WHERE {
      hint:Query hint:optimizer "None".
      wd:${qid} wdt:P625 ?c.
      SERVICE wikibase:around { ?x wdt:P625 ?loc. bd:serviceParam wikibase:center ?c; wikibase:radius "${to}"; wikibase:distance ?dist. }
      FILTER(?dist >= ${from})
      ?x wikibase:sitelinks ?links. FILTER(?links >= 2)
      ?x wdt:P31 ?t. FILTER(?t IN (${FEATURE_TYPES}))
    } ORDER BY DESC(?links) LIMIT 15`);
    const seen = new Set(), out = [];
    for (const row of rows) if (/^Q\d+$/.test(row.x) && !seen.has(row.x)) { seen.add(row.x); out.push({ id: row.x, km: +row.dist }); }
    return out;
  }
  // For one relation, everything linked to this place and to its neighbours,
  // most famous first (by number of Wikipedia languages).
  const POOLS = {
    born: { pattern: "?x wdt:P19 ?p.", min: 12 },
    filmed: { pattern: "?x wdt:P915 ?p.", min: 8 },
    landmark: { pattern: "?x wdt:P131 ?p. FILTER NOT EXISTS { ?x wdt:P1082 [] } FILTER NOT EXISTS { ?x wdt:P31 wd:Q5 } FILTER NOT EXISTS { ?x wdt:P31 ?settlement. VALUES ?settlement { PLACE_TYPES } } OPTIONAL { ?x wdt:P18 ?img }", min: 6 },
    namesake: { pattern: "?p wdt:P138 ?x.", min: 5 },
    twin: { pattern: "?p wdt:P190 ?x.", min: 5 },
    event: { pattern: "?x wdt:P276 ?p. ?x wdt:P585|wdt:P580 [].", min: 3 },
  };
  async function pool(kind, here, near) {
    const { min } = POOLS[kind];
    const pattern = POOLS[kind].pattern.replace("PLACE_TYPES", PLACE_TYPES);
    const places = [here, ...near].map((id) => `wd:${id}`).join(" ");
    const rows = await sparql(`SELECT ?p ?x ?links ${kind === "landmark" ? "?img" : ""} WHERE {
      hint:Query hint:optimizer "None".
      VALUES ?p { ${places} } ${pattern}
      ?x wikibase:sitelinks ?links. FILTER(?links >= ${min})
    } ORDER BY DESC(?links) LIMIT 150`);
    const mine = [...new Set(rows.filter((r) => r.p === here).map((r) => r.x))];
    const theirs = [...new Set(rows.filter((r) => r.p !== here && !mine.includes(r.x)).map((r) => r.x))];
    const placeOf = {}, imageOf = {};
    for (const row of rows) { placeOf[row.x] ??= row.p; if (row.img) imageOf[row.x] ??= row.img; }
    return { mine, theirs, placeOf, imageOf };
  }
  // Labels and one-line descriptions, dropping any that give the answer away
  // (a landmark called "Boulder Creek" in a question about Boulder).
  async function named(ids, giveaway) {
    const ents = await entities(ids, "labels|descriptions");
    const out = {};
    for (const id of ids) {
      const name = ents[id]?.labels?.en?.value;
      if (!name || /^Q\d+$/.test(name) || name.length > 60) continue;
      if (giveaway && name.toLowerCase().includes(giveaway.toLowerCase())) continue;
      out[id] = { name, desc: ents[id]?.descriptions?.en?.value || "" };
    }
    return out;
  }
  const personish = (desc) => /\b(1[5-9]\d\d|20\d\d)\b|\b(politician|president|general|explorer|officer|governor|senator|soldier|chief|missionary|settler|pioneer|businessman|businesswoman|merchant|surveyor|judge|inventor|writer|activist|leader|founder)\b/i.test(desc);
  const pickFew = (list, n, top) => shuffle(list.slice(0, top)).slice(0, n);
  const lead = (desc) => (desc ? `, ${desc}` : "");

  // A Commons picture, sized for a phone, with its credit (CC licences need one).
  async function commonsPicture(filePathUrl) {
    const file = decodeURIComponent(filePathUrl.split("/Special:FilePath/")[1] || "");
    if (!file || /\.(svg|tif|tiff|pdf|gif)$/i.test(file)) return null;
    const d = await getJSON(`https://commons.wikimedia.org/w/api.php?${qs({ action: "query", titles: `File:${file}`, prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: 900, iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl", format: "json", formatversion: 2, origin: "*" })}`);
    const info = d.query?.pages?.[0]?.imageinfo?.[0];
    if (!info?.thumburl) return null;
    const m = info.extmetadata || {};
    return { src: info.thumburl, page: info.descriptionurl, author: textOf(m.Artist?.value).slice(0, 80) || "Unknown author", license: m.LicenseShortName?.value || "see file page", licenseUrl: m.LicenseUrl?.value || info.descriptionurl };
  }
  // "The town" in place of a town's own name, so a history sentence doesn't give itself away.
  function withoutName(text, name) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const stand = /county$/i.test(name) ? "the county" : "the town";
    let out = text
      .replace(new RegExp(`\\b(the )?(town|city|village|community|county) of ${esc}\\b`, "gi"), stand)
      .replace(new RegExp(`\\b${esc}'s\\b`, "gi"), `${stand}'s`)
      // Not when it's part of a longer name ("Boulder Creek", "STEM School Highlands Ranch").
      .replace(new RegExp(`(?<!\\b[A-Z][\\w.]* )\\b${esc}\\b(?! [A-Z])`, "g"), stand);
    out = out.replace(/\b(the|a|new|old) the (town|county)\b/gi, "$1 $2")
      .replace(/\b(many|most|some|several|all|few|other) the (town|county)\b/gi, "$1 local");
    return out.charAt(0).toUpperCase() + out.slice(1);
  }

  // ── "What is X known for?" ─────────────────────────────────────────────
  // Articles that link to the town's article and are stories (crimes,
  // disasters, legends, films, festivals…) that name the town in their opening
  // lines, most read first. That's how Granby gets Marvin Heemeyer and his
  // bulldozer, which no database lists as an event.
  const STORY = /\b(incident|rampage|attack|shooting|murder|murders|killing|heist|robbery|crash|disaster|fire|flood|floods|explosion|scandal|hoax|legend|ghost|UFO|mystery|massacre|battle|strike|riot|outlaw|gunfighter|criminal|serial killer|bombing|kidnapping|escape|manhunt|film|documentary|novel|song|festival|tradition|haunted|treasure|meteorite|monster|bigfoot|record|cult|commune|gold rush|stampede|derailment|avalanche|eruption|tornado|blizzard|plane crash|hijacking)\b/i;
  const NOT_STORY = /\b(census|unincorporated|town in|city in|county in|county seat|neighborhood|school district|high school|elementary|middle school|radio station|television station|highway|state route|road|river in|creek|mountain in|lake in|reservoir|politician|member of the|American football|baseball|basketball|ice hockey|soccer|athlete)\b/i;
  const storyCache = new Map();
  async function townStories(title, short) {
    if (storyCache.has(title)) return storyCache.get(title);
    const wiki = (params) => getJSON(`https://en.wikipedia.org/w/api.php?${qs({ format: "json", formatversion: 2, origin: "*", ...params })}`);
    const links = await wiki({ action: "query", generator: "backlinks", gbltitle: title, gblnamespace: 0, gbllimit: 500, gblfilterredir: "nonredirects", prop: "description" });
    const linking = new Set((links.query?.pages || []).map((pg) => pg.title));
    const candidates = (links.query?.pages || []).filter((pg) => STORY.test(pg.description || "") && !NOT_STORY.test(pg.description || "")).slice(0, 20);
    let stories = [];
    if (candidates.length) {
      const info = await wiki({ action: "query", titles: candidates.map((pg) => pg.title).join("|"), prop: "extracts|pageviews|description", exintro: 1, explaintext: 1, exsentences: 3, exlimit: 20, pvipdays: 30 });
      const views = (pg) => Object.values(pg.pageviews || {}).reduce((a, b) => a + (b || 0), 0);
      stories = (info.query?.pages || [])
        .filter((pg) => pg.description && (pg.extract || "").toLowerCase().includes(short.toLowerCase()))
        .map((pg) => ({ title: pg.title, desc: pg.description, intro: pg.extract, views: views(pg) }))
        .sort((a, b) => b.views - a.views);
    }
    const out = { stories, linking };
    storyCache.set(title, out);
    return out;
  }
  // A story as an answer option: "Marvin Heemeyer: American known for
  // bulldozer rampage". The title's disambiguation ("(film)") and state
  // ("…, Colorado"), the description's life dates, and the town itself are
  // left out.
  function storyOption(story, town) {
    const esc = town.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const title = story.title.replace(/ \([^)]*\)$/, "").replace(/, [A-Z][a-z]+( [A-Z][a-z]+)?$/, "");
    const desc = story.desc
      .replace(/ ?\(\d{3,4}\s*[–-]\s*\d{0,4}\)/g, "")
      .replace(new RegExp(`,? (in|near|at) ${esc}(, [A-Z][\\w .]+)*`, "g"), "");
    const text = `${title}: ${desc}`.replace(new RegExp(`\\b${esc}\\b`, "g"), "the town").trim();
    return text.length > 95 ? `${text.slice(0, 92).replace(/\s+\S*$/, "")}…` : text;
  }

  async function excitingKinds(item, e, label, article) {
    let near = null;
    // For a county, the neighbours are the counties next door (anything
    // inside the county would make a wrong answer right).
    const nextDoor = (e.claims?.P47 || []).map((x) => x.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const nearby = async () => (near ??= item.kind === "county" && nextDoor.length >= 2 ? nextDoor.slice(0, 16) : await nearbyPlaces(e.id));
    const short = label.split(",")[0];
    // One relation, as a question: the right answer belongs to this place, the wrong ones to neighbours.
    const fromPool = (kind, ask, explain) => async () => {
      const { mine, theirs, placeOf } = await pool(kind, e.id, (await nearby()).slice(0, 16));
      if (!mine.length || theirs.length < 3) return null;
      const right = pickFew(mine, 1, 3), wrong = pickFew(theirs, 6, 14);
      const names = await named([...right, ...wrong], kind === "namesake" || kind === "twin" || kind === "event" ? null : short);
      // Events are often named after their town ("2021 Boulder shooting"):
      // drop each option's own town from its name so none gives itself away.
      if (kind === "event") {
        const places = await entities([...new Set([...right, ...wrong].map((id) => placeOf[id]))], "labels");
        for (const id of [...right, ...wrong]) {
          const town = places[placeOf[id]]?.labels?.en?.value?.split(",")[0];
          if (names[id] && town) {
            names[id].full = names[id].name;
            names[id].name = names[id].name.replace(new RegExp(town.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "").replace(/\s{2,}/g, " ").replace(/\s+([,:)])/g, "$1").trim();
          }
        }
      }
      const answer = names[right[0]];
      let others = wrong.map((id) => names[id]).filter((n) => n && n.name !== answer?.name);
      // Named after a person? Then the wrong answers should be people too, not places.
      if (answer && kind === "namesake") {
        const alike = others.filter((n) => personish(n.desc) === personish(answer.desc));
        if (alike.length >= 3) others = alike;
      }
      others = others.map((n) => n.name);
      if (!answer || others.length < 3) return null;
      return { question: ask, ...choices(answer.name, [...new Set(others)].slice(0, 3)), detail: explain(answer) };
    };
    const out = [];
    if (item.kind === "town") {
      out.push(["born", fromPool("born", `Which of these famous people was born in ${short}?`, (a) => `${a.name}${lead(a.desc)}, was born here.`)]);
      out.push(["filmed", fromPool("filmed", `Which of these was filmed in ${short}?`, (a) => `${a.name}${lead(a.desc)}, was filmed here.`)]);
      out.push(["twin", fromPool("twin", `Which of these is a sister city of ${short}?`, (a) => `${a.name}${lead(a.desc)}, is ${short}’s sister city.`)]);
    }
    const enTitle = e.sitelinks?.enwiki?.title;
    if (enTitle) out.push(["known", async () => {
      const mine = await townStories(enTitle, short);
      if (!mine.stories.length) return null;
      const story = mine.stories[0]; // the most-read one
      // Wrong answers: the best-known story of each of a few nearby places,
      // as long as it isn't about this town too. Look close first, then wider
      // (40, 120, 250 km): out in the country the nearest towns can be far.
      const others = [], tried = new Set();
      for (const km of [40, 120, 250]) {
        if (others.length >= 3) break;
        const ring = item.kind === "county" && km === 40 ? await nearby() : await nearbyPlaces(e.id, km);
        const ids = ring.filter((id) => !tried.has(id)).slice(0, 8);
        ids.forEach((id) => tried.add(id));
        if (!ids.length) continue;
        const ents = await entities(ids, "sitelinks|labels");
        for (const id of ids) {
          if (others.length >= 3) break;
          const t = ents[id]?.sitelinks?.enwiki?.title, name = ents[id]?.labels?.en?.value?.split(",")[0];
          if (!t || !name) continue;
          try {
            const theirs = await townStories(t, name);
            const s = theirs.stories.find((x) => !mine.linking.has(x.title) && x.title !== story.title && !x.intro.toLowerCase().includes(short.toLowerCase()));
            if (s) others.push(storyOption(s, name));
          } catch { /* try the next town */ }
        }
      }
      const answer = storyOption(story, short);
      const wrong = [...new Set(others)].filter((o) => o !== answer);
      if (wrong.length < 3) return null;
      const intro = story.intro.split(/(?<=[a-z0-9)\]"”’][.!?])(?<!\b(?:St|Mt|Ft|Dr|Jr|Sr|Mr|Mrs|Ms|Gen|Gov|Rev|Lt|Col|Capt|Sgt|Co|Inc|Ltd|vs|No)\.)\s+(?=[A-Z“"])/).slice(0, 2).join(" ");
      return {
        question: `What is ${short} known for?`, ...choices(answer, wrong.slice(0, 3)),
        detail: `It’s ${story.title}: ${story.desc}.`,
        storyFact: intro, storyLink: `https://en.wikipedia.org/wiki/${encodeURIComponent(story.title.replace(/ /g, "_"))}`,
      };
    }]);
    out.push(["event", fromPool("event", `Which of these happened in ${short}?`, (a) => `It was the ${a.full || a.name}${lead(a.desc)}.`)]);
    // "What is this building?": a photo of a landmark here; wrong answers are landmarks nearby.
    out.push(["building", async () => {
      const { mine, theirs, imageOf } = await pool("landmark", e.id, (await nearby()).slice(0, 16));
      const pictured = mine.filter((id) => imageOf[id]);
      if (!pictured.length || theirs.length < 3) return null;
      const right = pickFew(pictured, 1, 4), wrong = pickFew(theirs, 6, 14);
      const names = await named([...right, ...wrong], short);
      const answer = names[right[0]];
      const others = [...new Set(wrong.map((id) => names[id]?.name).filter((n) => n && n !== answer?.name))].slice(0, 3);
      if (!answer || others.length < 3) return null;
      const picture = await commonsPicture(imageOf[right[0]]);
      if (!picture) return null;
      return { question: `This is in ${short}. What is it?`, ...choices(answer.name, others), detail: `It’s ${answer.name}${lead(answer.desc)}.`, picture };
    }]);
    // "Which of these is from X's history?": one sentence from this place's
    // History section, three from nearby towns' articles, all with their own
    // town's name swapped for "the town".
    // One line from each of a few nearby towns' articles, its town's name
    // swapped for "the town", never one that mentions this place.
    const neighbourLines = async (choose) => {
      const ids = (await nearby()).slice(0, 14);
      const ents = await entities(ids, "sitelinks|labels|descriptions");
      const towns = ids.map((id) => ents[id]).filter((x) => x?.sitelinks?.enwiki && !/\b(metropolitan|statistical|region)\b/i.test(x.descriptions?.en?.value || "") && (item.kind === "county" || !/\bcounty\b/i.test(x.labels?.en?.value || "")));
      const lines = [];
      for (const town of shuffle(towns.slice(0, 8)).slice(0, 5)) {
        if (lines.length >= 3) break;
        const name = town.labels?.en?.value?.split(",")[0];
        try {
          const line = choose(await readArticle(town.sitelinks.enwiki.title), name);
          // Still naming its own town after the swap ("Highlands Ranch Mansion")? It would give itself away.
          if (line && name && !line.toLowerCase().includes(short.toLowerCase()) && !withoutName(line, name).includes(name)) lines.push(withoutName(line, name));
        } catch { /* try another town */ }
      }
      return lines;
    };
    if (article?.history.length) out.push(["story", async () => {
      const others = await neighbourLines((a, name) => pickFew(a.history.filter((h) => !withoutName(h.source, name).includes(name)), 1, 4)[0]?.source);
      const right = pickFew(article.history.filter((h) => !withoutName(h.source, short).includes(short)), 1, 4)[0];
      if (!right || others.length < 3) return null;
      return { question: `Which of these is from ${short}’s history?`, ...choices(withoutName(right.source, short), others), detail: `That one’s from ${short}’s history.`, source: right.source };
    }]);
    // "Which of these is true about X?": any good sentence from the article, so
    // small places with no History section get something too.
    if (article?.plain.length) out.push(["truth", async () => {
      const right = pickFew(article.plain.filter((x) => !withoutName(x, short).includes(short)), 1, 5)[0];
      const others = await neighbourLines((a, name) => pickFew(a.plain.filter((x) => !withoutName(x, name).includes(name)), 1, 5)[0]);
      if (!right || others.length < 3) return null;
      return { question: `Which of these is true about ${short}?`, ...choices(withoutName(right, short), others), detail: `That one’s about ${short}.`, source: right };
    }]);
    // "Which of these is near X?": a river, peak, lake, pass or forest close by
    // (8, then 15, then 25 km), against ones 60 to 150 km away.
    if (item.kind === "town") out.push(["near", async () => {
      let mine = [];
      for (const km of [8, 15, 25]) { mine = await naturalFeatures(e.id, 0, km); if (mine.length) break; }
      if (!mine.length) return null;
      const farAway = (await naturalFeatures(e.id, 60, 150)).filter((x) => !mine.some((m) => m.id === x.id));
      const right = pickFew(mine, 1, 3)[0], wrong = pickFew(farAway, 6, 10);
      const names = await named([right.id, ...wrong.map((w) => w.id)], short);
      const answer = names[right.id];
      const others = [...new Set(wrong.map((w) => names[w.id]?.name).filter((n) => n && n !== answer?.name))].slice(0, 3);
      if (!answer || others.length < 3) return null;
      return { question: `Which of these is near ${short}?`, ...choices(answer.name, others), detail: `${answer.name}${lead(answer.desc)}, is about ${far(right.km)} away.` };
    }]);
    // "Which county is X in?": wrong answers are the counties next door.
    if (item.kind === "town" && e.claims?.P131) out.push(["county", async () => {
      const inside = e.claims.P131.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0, 5);
      const ents = await entities(inside, "labels|claims");
      const county = inside.map((id) => ents[id]).find((x) => /\bcounty\b/i.test(x?.labels?.en?.value || ""));
      const nextDoor = (county?.claims?.P47 || []).map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0, 12);
      if (!county || nextDoor.length < 3) return null;
      const names = await entities(nextDoor, "labels");
      const wrong = pickFew(nextDoor.map((id) => names[id]?.labels?.en?.value?.split(",")[0]).filter((n) => n && /\bcounty\b/i.test(n)), 3, 12);
      const name = county.labels.en.value.split(",")[0];
      if (wrong.length < 3) return null;
      return { question: `Which county is ${short} in?`, ...choices(name, wrong), detail: `${short} is in ${name}.` };
    }]);
    out.push(["landmark", fromPool("landmark", `Which of these is in ${short}?`, (a) => `${a.name}${lead(a.desc)}, is here.`)]);
    if (e.claims?.P138) out.push(["namesake", fromPool("namesake", `Who or what is ${short} named after?`, (a) => `${short} is named after ${a.name}${lead(a.desc)}.`)]);
    const nick = (e.claims?.P1449 || []).map((c) => c.mainsnak?.datavalue?.value).find((v) => v?.language === "en" && v.text.length <= 50);
    if (nick && item.kind === "town") out.push(["nickname", async () => {
      // Wrong answers: other towns nearby (by their descriptions, not counties or metro areas).
      const ents = await entities((await nearby()).slice(0, 20), "labels|descriptions");
      const towns = Object.values(ents)
        .filter((x) => /\b(city|town|village|municipality|borough|capital)\b/i.test(x.descriptions?.en?.value || "") && !/\b(county|metropolitan|area|region|district|census)\b/i.test(x.descriptions?.en?.value || ""))
        .map((x) => x.labels?.en?.value?.split(",")[0]).filter((n) => n && n !== short);
      const wrong = pickFew([...new Set(towns)], 3, 8);
      if (wrong.length < 3) return null;
      return { question: `Which of these places is nicknamed “${nick.text}”?`, ...choices(short, wrong), detail: `${short} is nicknamed “${nick.text}”.` };
    }]);
    return out;
  }

  // ── Facts and history from the Wikipedia article ───────────────────────
  // "Did you know?" is the liveliest sentence, preferring the History section;
  // "Lately" is one about the last few years (the nearest thing to news that
  // needs no news service); "Which of these is from X's history?" comes from History.
  // Crimes, disasters and the like are allowed: they're often a town's most
  // memorable history (the owner said so).
  const LIVELY = /\b(first|only|oldest|largest|biggest|highest|longest|tallest|smallest|deepest|world'?s?|famous|famously|known as|nicknamed|home to|birthplace|invented|record|filmed|named (?:after|for)|legend|legendary|haunted|gold rush|gold|silver|discovered|nation'?s|America'?s|unique|claim to fame|best known|inspired|ghost|outlaw|dinosaur|olympic|president|movie|film|song|hollywood|rodeo|festival|museum|railroad|railway|treaty|founded|stagecoach|pioneer|homestead|fort|mine|mining|brewery|opened|built|visited|celebrated|won|champion|championship|hosted)\b/gi;
  const DULL = /\b(census|median|household|per capita|percent|%|square mile|km2|population density|racial|makeup|income|poverty|ZIP|area code|school district|elected|council|mayor|commissioner|Köppen|precipitation|average temperature|vote|votes|voted|election|Democratic|Republican|regulation|ordinance|zoning|budget|tax|homeowners|Biden|Trump|Obama|Harris|Clinton|Romney|McCain|swung|swing|margin|carried|presidential election|Community Survey|labor force|employed|unemployed|funding|grant|granted|USDOT|plan|plans|planned|proposal|proposed)\b/i;
  const ORPHAN = /^(He|She|They|These|Those|This|That|His|Her|Their|It was|But|And|However|Also|Instead|Construction|Later|Afterward|Afterwards|Subsequent|Subsequently|Following|Meanwhile|At the time|During this|In response|As a result|The (campus|building|park|school|church|team|company|station|museum|site|house|mine|bridge|lake|dam|hotel|store|club|event|race|festival|show|band|film|song|book|game|amendment|turnpike|line|road|wreckage|crash|accident|aircraft|plane|body|bodies|attack|fire|victim|victims|suspect|trial|case))\b/;
  const YEAR = /\b(1[5-9]\d\d|20[0-3]\d)\b/g;
  const splitSentences = (text) => text.split(/\n+/)
    .flatMap((para) => para.split(/(?<=[a-z0-9)\]"”’][.!?])(?<!\b(?:St|Mt|Ft|Dr|Jr|Sr|Mr|Mrs|Ms|Gen|Gov|Rev|Lt|Col|Capt|Sgt|Co|Inc|Ltd|vs|No)\.)\s+(?=[A-Z“"])/))
    .map((x) => x.trim()).filter((x) => x.length >= 60 && x.length <= 240 && /[.!?]$/.test(x) && !/^=/.test(x) && !/\b(St|Mt|Ft|Dr|Jr|Sr|Co|Inc|Ltd|Gen|Gov|Rev|Lt|Col|Capt)\.$/.test(x));
  const liveliness = (x) => (x.match(LIVELY) || []).length * 3 - (DULL.test(x) ? 10 : 0) - (ORPHAN.test(x) ? 6 : 0) + (/\b1[5-9]\d\d\b/.test(x) ? 1 : 0);

  async function readArticle(title) {
    const d = await getJSON(`https://en.wikipedia.org/w/api.php?${qs({ action: "query", prop: "extracts", explaintext: 1, exsectionformat: "wiki", redirects: 1, titles: title, format: "json", formatversion: 2, origin: "*" })}`);
    const text = (d.query?.pages?.[0]?.extract || "").slice(0, 150000);
    // Top-level sections; History keeps its subsections.
    const sections = text.split(/\n(?===[^=])/);
    const historyText = sections.filter((x) => /^==\s*History\b/i.test(x)).join("\n").replace(/^=+.*=+\s*$/gm, "");
    const allText = text.replace(/^=+.*=+\s*$/gm, "");
    const now = new Date().getFullYear();

    const historySentences = splitSentences(historyText);
    // Short, self-contained History sentences: answer options for "which of these is from X's history?".
    const history = historySentences
      .filter((x) => !ORPHAN.test(x) && x.length <= 170 && !DULL.test(x))
      .map((x) => ({ source: x, score: liveliness(x) }))
      .filter((h) => h.score >= 3)
      .sort((a, b) => b.score - a.score);

    const lively = [...historySentences.map((x) => ({ x, score: liveliness(x) + 3 })),
                    ...splitSentences(allText).map((x) => ({ x, score: liveliness(x) }))]
      .filter((c) => c.score > 2.5).sort((a, b) => b.score - a.score)
      .map((c) => c.x).filter((x, i, all) => all.indexOf(x) === i);

    const recent = splitSentences(allText)
      .filter((x) => [...x.matchAll(YEAR)].some((m) => +m[1] >= now - 3) && !DULL.test(x) && !ORPHAN.test(x) && liveliness(x) >= 3)
      .sort((a, b) => liveliness(b) - liveliness(a));

    // Short sentences for "which of these is true about X?": ones that name
    // the place stand on their own, so they come first; the article's
    // "X is a town in Y" opener is too dull (and gives itself away).
    const name = title.split(",")[0].toLowerCase();
    const DEFINITION = /\b(is|was) (a|an|the) [\w\s-]*\b(county|city|town|village|community|place|municipality|borough|suburb|neighborhood)\b|located in the U\.?S\.? state/i;
    const plain = splitSentences(allText)
      .filter((x) => !ORPHAN.test(x) && !DULL.test(x) && !DEFINITION.test(x) && x.length <= 170)
      .sort((a, b) => (b.toLowerCase().includes(name) ? 5 : 0) + liveliness(b) - (a.toLowerCase().includes(name) ? 5 : 0) - liveliness(a));

    return { history, lively, recent, plain };
  }

  // Two or three sentences from the Wikipedia summary, skipping the bare "X is a town in Y" opener when there's more.
  function trimFact(text) {
    // Split after ". " only when a lowercase letter or digit ends the sentence, so "U.S. Senator" and "Stephen A. Douglas" stay whole.
    const sentences = text.split(/(?<=[a-z0-9)\]"”’][.!?])(?<!\b(?:St|Mt|Ft|Dr|Jr|Sr|Mr|Mrs|Ms|Gen|Gov|Rev|Lt|Col|Capt|Sgt|Co|Inc|Ltd|vs|No)\.)\s+(?=[A-Z“"])/);
    let pick = sentences.map((s) => s.trim()).filter(Boolean);
    if (pick.length > 2 && pick[0].length < 140) pick = pick.slice(1);
    let out = "";
    for (const s of pick) { if ((out + " " + s).length > 340 && out) break; out = out ? `${out} ${s}` : s; }
    return out;
  }

  // ── Trip notifications ─────────────────────────────────────────────────
  // Opt-in per trip: "Notify me" during a Town Trivia trip; ending the trip
  // switches them off and clears any still showing, and the next trip starts
  // with them off. Each new question arrives as a teaser built from one of
  // its options ("Did Marvin Heemeyer's bulldozer rampage happen in Granby?"),
  // right or wrong at random, so the only way to know is to tap and answer.
  // The phone shows them itself (no server). The service worker beside the
  // trivia page only opens the game when one is tapped; it caches nothing.
  // A web page only runs while the phone lets it: a notification can arrive
  // while the game is in the background, but a locked phone may pause it.
  const canNotify = "Notification" in window && "serviceWorker" in navigator;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  async function toggleNotifications() {
    if (!trip) return;
    if (trip.notify) { stopNotifications(); say("Notifications off for this trip."); return; }
    if (!canNotify) {
      say(isIOS ? "On iPhone, add this page to your Home Screen (Share, then Add to Home Screen) and open it from there to get notifications." : "This browser can’t show notifications.", true);
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== "granted") { say("Notifications are blocked for this site. Allow them in the browser’s settings to use this.", true); return; }
    try {
      await navigator.serviceWorker.register("/games/road-trip/trivia/sw.js", { scope: "/games/road-trip/trivia/" });
      trip.notifyReg = await navigator.serviceWorker.ready;
    } catch { say("Couldn’t turn on notifications in this browser.", true); return; }
    if (!trip) return;
    trip.notify = true;
    $("notify").textContent = "Notifications on";
    $("notify").setAttribute("aria-pressed", "true");
    say("Notifications on for this trip, while the game is open in the background. A locked phone may pause it. They stop when the trip ends.");
  }

  function stopNotifications() {
    if (!trip) return;
    trip.notify = false;
    trip.notifyReg?.getNotifications({ tag: "roadtrip-trivia" }).then((list) => list.forEach((n) => n.close())).catch(() => {});
    if (has("notify")) { $("notify").textContent = "Notify me"; $("notify").setAttribute("aria-pressed", "false"); }
  }

  // One of the options, as a yes-or-no question.
  function teaser(q) {
    const place = q.title.split(",")[0];
    const opt = q.options[Math.floor(Math.random() * q.options.length)];
    switch (q.questionKind) {
      case "known": { const [title, ...rest] = opt.split(": "); return `Is ${place} known for ${title}${rest.length ? ` (${rest.join(": ")})` : ""}?`; }
      case "event": return `Did the ${opt} happen in ${place}?`;
      case "story": return `Did this happen in ${place}? “${opt}”`;
      case "born": return `Was ${opt} born in ${place}?`;
      case "filmed": return `Was ${opt} filmed in ${place}?`;
      case "landmark": return `Is ${opt} in ${place}?`;
      case "building": return `Is this ${opt}?`;
      case "truth": return `Is this true about ${place}? “${opt}”`;
      case "near": return `Is ${opt} near ${place}?`;
      case "county": return `Is ${place} in ${opt}?`;
      case "twin": return `Is ${opt} ${place}’s sister city?`;
      case "namesake": return `Is ${place} named after ${opt}?`;
      case "nickname": return `Is ${opt} the one nicknamed ${q.question.match(/“[^”]+”/)?.[0] || "that"}?`;
      default: return q.question;
    }
  }

  function notifyQuestion(q, heading) {
    if (!trip?.notify || !trip.notifyReg || document.visibilityState === "visible") return;
    trip.notifyReg.showNotification(heading, {
      body: `${teaser(q)} Tap to answer.`,
      tag: "roadtrip-trivia", renotify: true,
      icon: "/games/road-trip/trivia/icons/icon-192.png",
      ...(q.picture ? { image: q.picture.src } : {}),
    }).catch(() => {});
  }

  // ── Everyone in the car ─────────────────────────────────────────────────
  // Optional: with two or more names typed on the start card, Town Trivia
  // keeps a score for each person over the whole drive. It is played on one
  // phone: whoever holds it taps each name under the answer that person
  // picked, then Reveal. The names and points are saved on the phone until
  // End is tapped, so a reload or a locked phone doesn't lose the drive.
  // Names and points only: never a place.
  const DRIVE = "roadtrip.drive", NAMES = "roadtrip.names";
  const parseNames = (text) => [...new Set((text || "").split(/[,\n]/).map((x) => x.trim().slice(0, 16)).filter(Boolean))].slice(0, 8);
  const standings = (people) => people.slice().sort((a, b) => b.pts - a.pts).map((p) => `${p.name} ${p.pts}`).join(" · ");
  function startPeople(demo) {
    const names = has("people") ? parseNames($("people").value) : [];
    store.set(NAMES, names);
    if (names.length < 2) return null;
    // The same people as the drive in progress: carry on with their scores.
    // A demo drive neither reads nor touches a real drive.
    const saved = demo ? null : store.get(DRIVE);
    const same = saved?.people?.length === names.length && saved.people.every((p, i) => p.name === names[i]);
    return names.map((name, i) => ({ name, pts: same ? +saved.people[i].pts || 0 : 0, right: same ? +saved.people[i].right || 0 : 0, asked: same ? +saved.people[i].asked || 0 : 0 }));
  }
  function savePeople() {
    if (trip?.people && !trip.demo) store.set(DRIVE, { date: new Date().toISOString().slice(0, 10), people: trip.people });
  }
  function renderPeople() {
    if (!has("peopleCard")) return;
    $("peopleCard").hidden = !trip?.people;
    if (!trip?.people) return;
    const box = $("peopleList"); box.textContent = "";
    for (const p of trip.people.slice().sort((a, b) => b.pts - a.pts)) {
      const row = document.createElement("div");
      const name = document.createElement("span"); name.textContent = `${p.name} · ${p.right} of ${p.asked} right`;
      const pts = document.createElement("strong"); pts.textContent = `${p.pts} pts`;
      row.append(name, pts); box.append(row);
    }
    // The dash shows whoever is ahead.
    trip.score = Math.max(...trip.people.map((p) => p.pts));
    $("score").textContent = trip.score;
    if (has("scoreLabel")) $("scoreLabel").textContent = "Top score";
  }
  // The start card: the names typed last time, and a drive that is still going.
  function renderDrive() {
    if (!has("people")) return;
    const saved = store.get(DRIVE);
    if (!$("people").value) $("people").value = (saved?.people?.map((p) => p.name) || store.get(NAMES) || []).join(", ");
    $("driveNote").hidden = !saved?.people;
    if (saved?.people) $("driveText").textContent = `Drive in progress: ${standings(saved.people)}. Start carries on with these scores, for the same names.`;
  }
  // One row per answer: the answer, then a button for each person.
  function renderVotes(q) {
    const box = $("triviaOpts"); box.textContent = "";
    q.options.forEach((text, i) => {
      const row = document.createElement("div"); row.className = "vote";
      const opt = document.createElement("p"); opt.className = "opt"; opt.textContent = text;
      const chips = document.createElement("div"); chips.className = "chips";
      trip.people.forEach((p, k) => {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = p.name;
        b.setAttribute("aria-pressed", String(q.votes[k] === i));
        b.setAttribute("aria-label", `${p.name} says ${text}`);
        if (q.votes[k] === i) b.classList.add("on");
        b.addEventListener("click", () => {
          if (q.done) return;
          if (q.votes[k] === i) delete q.votes[k]; else q.votes[k] = i;
          renderVotes(q);
        });
        chips.append(b);
      });
      row.append(opt, chips); box.append(row);
    });
    const n = Object.keys(q.votes).length, all = trip.people.length;
    $("triviaReveal").hidden = false; $("triviaReveal").disabled = !n;
    $("triviaReveal").textContent = n === all ? "Reveal the answer" : n ? `Reveal (${n} of ${all} have answered)` : "Tap each name under their answer";
  }
  // Reveal: ten points to everyone who picked the right answer.
  function scoreVotes(q) {
    $("triviaReveal").hidden = true;
    const got = [], missed = [];
    trip.people.forEach((p, k) => {
      if (!(k in q.votes)) return; // sat this one out
      p.asked++;
      if (q.votes[k] === q.answer) { p.right++; p.pts += 10; got.push(p.name); } else missed.push(p.name);
    });
    [...$("triviaOpts").children].forEach((row, j) => {
      if (j === q.answer) row.querySelector(".opt").classList.add("right");
      row.querySelectorAll("button").forEach((b) => { b.disabled = true; if (b.classList.contains("on")) b.classList.add(j === q.answer ? "ok" : "no"); });
    });
    savePeople(); renderPeople();
    return {
      right: got.length > 0,
      line: !missed.length ? "Everyone got it. +10 points each." : !got.length ? `${react(false)} Nobody got it.` : `Right: ${got.join(", ")} (+10 each). Not this time: ${missed.join(", ")}.`,
    };
  }

  function showTrivia(q) {
    trip.awaitingAnswer = true; trip.currentQ = q;
    if (trip.homes) updateNearby();
    const card = $("triviaCard");
    card.classList.remove("pop"); void card.offsetWidth; card.classList.add("pop");
    navigator.vibrate?.(60);
    trip.lastAsked = tripClock();
    const away = q.nearby == null ? "" : trip.imperial ? `${Math.max(1, Math.round(q.nearby / 1.609))} mi away` : `${Math.max(1, Math.round(q.nearby))} km away`;
    const place = q.title.split(",")[0];
    const heading = q.nearby != null ? `Nearby: ${place}, ${away}` : q.more ? `More about ${place}` : q.questionKind === "homes" ? `What homes cost in ${place}` : q.firstFix ? `Starting in ${q.title}` : `Welcome to ${q.title}`;
    $("trivia-title").textContent = heading;
    notifyQuestion(q, heading);
    $("triviaQ").textContent = q.question;
    $("triviaPhoto").hidden = !q.picture;
    if (q.picture) {
      $("triviaImg").src = q.picture.src;
      const credit = $("triviaCredit"); credit.textContent = `Photo: ${q.picture.author} · `;
      const lic = document.createElement("a");
      lic.textContent = q.picture.license; lic.href = q.picture.licenseUrl; lic.target = "_blank"; lic.rel = "noreferrer";
      credit.append(lic, " · Wikimedia Commons");
    }
    $("triviaWait").textContent = "";
    $("triviaAfter").hidden = true;
    const box = $("triviaOpts"); box.textContent = "";
    $("triviaReveal").hidden = true;
    // Two or more people: a vote each. Otherwise tap the answer.
    if (trip.people) { q.votes = {}; renderVotes(q); return; }
    q.options.forEach((text, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = text;
      b.addEventListener("click", () => answerTrivia(q, i));
      box.append(b);
    });
  }

  function answerTrivia(q, i) {
    if (!trip || q.done) return;
    q.done = true;
    let right, line;
    if (trip.people) ({ right, line } = scoreVotes(q));
    else {
      const buttons = [...$("triviaOpts").children];
      buttons.forEach((b, j) => { b.disabled = true; if (j === q.answer) b.classList.add("right"); else if (j === i) b.classList.add("wrong"); });
      right = i === q.answer;
      if (right) addScore(10);
      line = [react(right), right ? "+10 points." : ""].filter(Boolean).join(" ");
    }
    trip.answered++;
    if (right) trip.correct++;
    const why = q.detail || `It’s ${q.options[q.answer]}.`;
    $("triviaResult").textContent = `${line} ${why}`;
    // The joke for this kind of question, then a fact from Wikipedia.
    const fact = [q.punch, q.fact ? `Did you know? ${q.fact}` : ""].filter(Boolean).join(" ");
    $("triviaFact").textContent = fact;
    $("triviaFact").hidden = !fact;
    $("triviaLately").textContent = q.lately ? `Lately: ${q.lately}` : "";
    $("triviaLately").hidden = !q.lately;
    $("triviaLink").href = q.link; $("triviaLink").hidden = !q.link;
    $("triviaLink").textContent = q.questionKind === "homes" ? "This town on Zillow" : "Read more on Wikipedia";
    if (q.questionKind === "homes") renderListings(q); else $("listings").textContent = "";
    $("triviaNext").hidden = !trip.queue.length;
    $("triviaAfter").hidden = false;
    trip.awaitingAnswer = false;
    updateNearby(true);
    const t = trip;
    // Leave the answer up a while, then move on to anything waiting.
    setTimeout(() => advanceTrivia(t, q), q.questionKind === "homes" ? 45000 : 25000);
  }
  // On to the next question: after a while, or when Next is tapped.
  function advanceTrivia(t, q) {
    if (trip !== t || t.currentQ !== q || !q.done || !t.showing) return;
    t.showing = null; t.currentQ = null;
    if (t.queue.length) nextTrivia();
    else { $("triviaNext").hidden = true; $("triviaWait").textContent = "Next question when we cross into a new town or county."; }
  }

  // ── Home price guess ────────────────────────────────────────────────────
  // The answer is Zillow's typical home value (ZHVI) for the town, or its
  // county when Zillow has no figure for the town; that covers the whole US.
  // Homes for sale near the car come from mouro.ai's RentCast lookup (see
  // liveHomes), with a dated snapshot of Zillow listings for the Front Range
  // and the Phoenix to Boulder drive as the fallback. The two files are made by
  // scripts/home-values.mjs and scripts/home-listings.mjs.
  const HOMES_DATA = "/games/road-trip/homes/data";
  const homeFiles = {};
  function loadHomes(path) {
    homeFiles[path] ??= fetch(`${HOMES_DATA}/${path}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => { homeFiles[path] = undefined; return null; }); // offline: try again next town
    return homeFiles[path];
  }
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const monthName = (ym) => { const [y, m] = (ym || "").split("-"); return m ? `${MONTHS[+m - 1]} ${y}` : ""; };
  const dateName = (ymd) => { const [y, m, d] = (ymd || "").split("-"); return d ? `${MONTHS[+m - 1]} ${+d}, ${y}` : ""; };
  // $940K, $1.3M: short enough for a button.
  const money = (n) => n >= 1e6 ? `$${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, "")}M` : `$${Math.round(n / 1000)}K`;
  const dollars = (n) => `$${nf(n)}`;
  const HOME_TYPE = { singleFamily: "House", townhome: "Townhome", condo: "Condo", manufactured: "Manufactured home", multiFamily: "Multi-family", apartment: "Apartment" };
  const plainTown = (name) => name.replace(/^(City|Town|Village) of /i, "").trim();

  function lookupValue(values, item) {
    if (!values) return null;
    const name = plainTown(item.name);
    if (item.kind === "county") {
      const place = values.counties[name] ? name : values.counties[`${name} County`] ? `${name} County` : null;
      return place ? { value: values.counties[place], place } : null;
    }
    if (values.towns[name]) return { value: values.towns[name], place: name };
    // No figure for a small town: use its county, and say so.
    const county = item.county && values.counties[item.county] ? item.county : null;
    return county ? { value: values.counties[county], place: county, fallback: true } : null;
  }

  async function buildHomes(item) {
    const st = item.state;
    if (!st) return null; // outside the US: Zillow has no figures there
    const [values, listings] = await Promise.all([loadHomes(`values/${st}.json`), loadHomes("listings.json")]);
    const hit = lookupValue(values, item);
    if (!hit) return null;
    if (has("zhviMonth")) $("zhviMonth").textContent = monthName(values.month);
    if (listings && has("snapDate")) $("snapDate").textContent = dateName(listings.asOf);
    const town = plainTown(item.name);
    const where = hit.fallback ? `${hit.place}, where ${town} is` : hit.place;
    const { options, answer } = numberChoices(hit.value, [0.5, 0.62, 0.75, 1.3, 1.55, 1.9, 2.4], money);
    const forSale = item.kind === "town" ? listings?.towns?.[`${town}, ${st}`] || null : null;
    const punch = priceLines(hit, values.us);
    trip.lastPriced = hit;
    return {
      punch,
      questionKind: "homes", title: `${town}, ${st}`, nearby: item.nearby, firstFix: item.firstFix,
      question: `What’s the typical home value in ${where}?`,
      options, answer, forSale, asOf: listings?.asOf, town, isCounty: item.kind === "county",
      detail: `Zillow’s typical home value for ${hit.place} is ${dollars(hit.value)} (${monthName(values.month)}).`,
      link: `https://www.zillow.com/${`${town} ${st}`.toLowerCase().replace(/[^a-z0-9]+/g, "-")}/`,
    };
  }

  // Something to say about a price: against the whole country, against the
  // last place we priced, and one silly yardstick.
  function priceLines(hit, us) {
    const v = hit.value, lines = [];
    if (us) {
      const x = v / us;
      lines.push(x >= 1.15 ? `That’s ${x.toFixed(1)} times the typical US home (${dollars(us)}).`
        : x <= 0.87 ? `That’s ${Math.round((1 - x) * 100)}% less than the typical US home (${dollars(us)}).`
          : `That’s about the same as the typical US home (${dollars(us)}).`);
    }
    const last = trip.lastPriced;
    if (last && last.place !== hit.place && Math.abs(v - last.value) > 5000) lines.push(`${dollars(Math.abs(v - last.value))} ${v > last.value ? "more" : "less"} than ${last.place}, the last place we priced.`);
    const silly = [
      `In one-dollar bills laid end to end, it would stretch about ${nf(Math.round(v * 0.156 / 1609.34))} miles down the highway.`,
      `Skip a $6 coffee every single day and you’d have it in about ${nf(Math.round(v / (6 * 365)))} years.`,
      `On $20 a week of pocket money, that’s about ${nf(Math.round(v / 1040))} years of saving.`,
      `Or roughly ${nf(Math.round(v / 2))} gas station hot dogs at $2 each.`,
      `Or about ${nf(Math.round(v / 60))} tanks of gas, if you’d rather keep driving.`,
    ].filter((x) => x !== trip.lastLine);
    lines.push(trip.lastLine = silly[Math.floor(Math.random() * silly.length)]);
    return lines.join(" ");
  }

  function renderListings(q) {
    const box = $("listings"); box.textContent = "";
    if (q.isCounty) return;
    const line = document.createElement("p"); line.className = "small";
    line.textContent = q.forSale
      ? `${nf(q.forSale)} homes were for sale in ${q.town} on ${dateName(q.asOf)}. The ones nearest you are below.`
      : "Homes for sale nearest you are below.";
    box.append(line);
  }

  // ── Homes for sale near you ─────────────────────────────────────────────
  // Always on screen during a trip, except while a price question is waiting
  // for its answer (the prices would give it away). The page has the whole snapshot
  // and picks the homes nearest the car itself: the position never leaves the
  // phone for this.
  // Homes within 10 km (6 miles); where those are few, the nearest two dozen
  // out to 40 km (25 miles). Nothing further than that is "near".
  const NEAR_M = 10000, NEAR_MIN = 24, NEAR_MAX = 90, FAR_M = 40000;
  async function snapshotHomes() {
    const d = await loadHomes("listings.json");
    if (!d) return null;
    d.objs ??= d.homes.map((r) => ({ lat: r[0], lng: r[1], p: r[2], bd: r[3], ba: r[4], sf: r[5], t: r[6], a: r[7], z: r[8], c: r[9], u: d.urlPrefix + r[10] }));
    return d;
  }

  // Homes from mouro.ai's lookup (server/src/homes.js), which gets them from
  // RentCast and keeps them for 90 days. The page sends a square of the map
  // the car is in, never the position: half a degree across (about 35 miles),
  // and where the server says that square was too busy to be complete
  // (`more`), the quarter-degree and then the eighth-degree square inside it
  // (about 8 miles). Each square is asked for once a trip. The lookups are
  // rationed (RentCast's free plan), so a demo drive only reads what the
  // server already has (spend=0).
  const HOME_SIZES = [0.5, 0.25, 0.125];
  const squareOf = (pos, size) => `${(Math.floor(pos[1] / size) * size).toFixed(3)},${(Math.floor(pos[0] / size) * size).toFixed(3)}`;
  async function liveHomes(t, pos) {
    for (const size of HOME_SIZES) {
      const square = squareOf(pos, size), id = `${size}:${square}`;
      if (!t.squares.has(id)) {
        t.squares.set(id, { homes: [], more: false });
        try {
          const res = await fetch(`/rt/homes?cell=${square}&size=${size}&spend=${t.demo ? 0 : 1}`, { headers: { "X-Road-Trip": "1" }, signal: AbortSignal.timeout?.(40000) });
          const data = res.ok ? await res.json() : null;
          // No listing page comes with these, so a tap looks the address up on Zillow.
          for (const c of data?.cells || []) {
            t.squares.set(`${c.size}:${c.cell}`, {
              more: c.more,
              homes: c.homes.map((r) => ({
                lat: r[0], lng: r[1], p: r[2], bd: r[3], ba: r[4], sf: r[5], t: r[6], a: r[7], z: r[8], c: r[9], asOf: c.asOf,
                u: `https://www.zillow.com/homes/${encodeURIComponent(`${r[7]}, ${r[9]}, ${r[10]} ${r[8]}`)}_rb/`,
              })),
            });
          }
        } catch { t.squares.delete(id); break; /* offline: ask again at the next refresh */ }
      }
      if (trip !== t || !t.squares.get(id)?.more) break;
    }
    // A home can be in a square and in the bigger one around it.
    const byAddress = new Map();
    for (const sq of t.squares.values()) for (const h of sq.homes) byAddress.set(`${h.a}|${h.z}`, h);
    return [...byAddress.values()];
  }

  function updateNearby(force = false) {
    if (!trip?.homes || !has("nearbyCard") || !trip.pos) return;
    // Always there, except while a price question is waiting for its answer:
    // the asking prices would give it away.
    const hide = !!trip.awaitingAnswer && trip.currentQ?.questionKind === "homes";
    $("nearbyCard").hidden = hide;
    if (hide) return;
    // Refresh every 2 km, but not while someone is reading the full list.
    if (!force && trip.nearbyAt && (dist(trip.nearbyAt, trip.pos) < 2000 || trip.nearbyOpen)) return;
    trip.nearbyAt = trip.pos;
    renderNearby(trip, trip.pos);
  }

  function homeCard(home, m) {
    const a = document.createElement("a"); a.className = "home"; a.href = home.u; a.target = "_blank"; a.rel = "noreferrer";
    const top = document.createElement("div"); top.className = "top";
    const price = document.createElement("strong"); price.textContent = dollars(home.p);
    const away = document.createElement("span"); away.className = "away"; away.textContent = `${miles(m)} away`;
    top.append(price, away);
    const facts = document.createElement("p"); facts.className = "small";
    facts.textContent = [HOME_TYPE[home.t] || "Home", home.bd != null && `${home.bd} bd`, home.ba != null && `${home.ba} ba`, home.sf && `${nf(home.sf)} sq ft`].filter(Boolean).join(" · ");
    const addr = document.createElement("span"); addr.className = "addr"; addr.textContent = `${home.a}, ${home.c}`;
    a.append(top, facts, addr);
    return a;
  }

  async function renderNearby(t, pos) {
    const [live, d] = await Promise.all([liveHomes(t, pos), snapshotHomes()]);
    if (trip !== t) return;
    const within = (objs) => objs.map((h) => ({ h, m: dist(pos, [h.lng, h.lat]) })).filter((x) => x.m <= FAR_M).sort((x, y) => x.m - y.m);
    // The lookup works anywhere in the US. Where it has nothing (no signal, or
    // this month's lookups are used up), the saved Zillow list, where it reaches.
    let all = within(live), asOf = all[0]?.h.asOf, from = "RentCast";
    if (!all.length && d) { all = within(d.objs); asOf = d.asOf; from = "Zillow"; }
    let near = all.filter((x) => x.m <= NEAR_M);
    if (near.length < NEAR_MIN) near = all.slice(0, NEAR_MIN);
    near = near.slice(0, NEAR_MAX);
    if (!near.length) {
      $("nearby-title").textContent = `No homes for sale within ${far(FAR_M / 1000)}`;
      $("nearbyNote").textContent = t.demo ? "A demo drive only shows homes that have already been looked up. A real trip looks them up as it goes."
        : "Either nothing is for sale this close to the car, or this month’s lookups are used up.";
      $("nearbyTiers").textContent = ""; $("nearbyAll").textContent = ""; $("nearbyMore").hidden = true; $("nearbySnap").textContent = "";
      return;
    }
    const radius = near.at(-1).m;
    const towns = [...new Set(near.slice(0, 12).map((x) => x.h.c))].slice(0, 3);
    $("nearby-title").textContent = `Around ${t.town && towns.includes(t.town) ? t.town : towns[0]}`;
    $("nearbyNote").textContent = `${near.length} homes for sale within ${miles(radius)}, in ${towns.join(", ")}. Updates as you drive.`;
    const byPrice = near.slice().sort((x, y) => x.h.p - y.h.p);
    const box = $("nearbyTiers"); box.textContent = "";
    ["Low end", "Middle", "High end"].forEach((label, k) => {
      const tier = byPrice.slice(Math.floor(byPrice.length * k / 3), Math.floor(byPrice.length * (k + 1) / 3));
      if (!tier.length) return;
      const sec = document.createElement("div"); sec.className = `tier t${k}`;
      const h = document.createElement("h3"); h.textContent = label;
      const range = document.createElement("span"); range.textContent = `${money(tier[0].h.p)} – ${money(tier.at(-1).h.p)}`;
      h.append(range); sec.append(h);
      // The two nearest homes in this price range.
      for (const x of tier.slice().sort((p, q) => p.m - q.m).slice(0, 2)) sec.append(homeCard(x.h, x.m));
      box.append(sec);
    });
    const list = $("nearbyAll"); list.textContent = "";
    for (const x of byPrice) list.append(homeCard(x.h, x.m));
    list.hidden = !t.nearbyOpen;
    $("nearbyMore").hidden = false;
    $("nearbyMore").textContent = t.nearbyOpen ? "Hide the full list" : `Show all ${near.length}, cheapest first`;
    // Either list is meant to be no more than three months old. The lookup
    // only says which month it is from (see server/src/homes.js for why).
    const looked = from === "RentCast";
    const old = (Date.now() - Date.parse(looked ? `${asOf}-01` : asOf)) / 864e5 > (looked ? 123 : 92);
    $("nearbySnap").textContent = `${looked ? `For sale in ${monthName(asOf)}, from RentCast. Tap a home to look it up on Zillow.` : `Listed on Zillow on ${dateName(asOf)}.`} Some may have sold since.${old ? " This list is more than three months old." : ""}`;
    if (d && has("snapDate")) $("snapDate").textContent = dateName(d.asOf);
  }

  function toggleNearbyList() {
    if (!trip) return;
    trip.nearbyOpen = !trip.nearbyOpen;
    $("nearbyAll").hidden = !trip.nearbyOpen;
    $("nearbyMore").textContent = trip.nearbyOpen ? "Hide the full list" : `Show all ${$("nearbyAll").children.length}, cheapest first`;
    if (!trip.nearbyOpen) updateNearby(true); // catch up with where the car is now
  }


  // ── Photo guess ─────────────────────────────────────────────────────────
  // A photo taken within about six miles of the car, from Wikimedia Commons.
  // No route and no destination: while the car is moving the question is
  // which way the spot is from the car; standing still (no direction of travel
  // yet), how far away it is. Both are judged at the moment of the tap, from
  // where the car is then.
  const SKIP_TITLE = /\b(map|maps|logo|seal|flag|diagram|plan|chart|coat of arms|interior|inside|menu|document|screenshot)\b/i;
  const CAMERA_NAME = /^(PXL|IMG|DSC[NF]?|GOPR|MVI|P\d{5,}|\d{6,})\b/i;
  // "File:Flatirons - panoramio (3).jpg" → "Flatirons"
  const photoName = (title) => title.replace(/^File:/, "").replace(/\.[a-z]+$/i, "").replace(/_/g, " ").replace(/\s*\(\d+\)\s*$/, "").replace(/\s*-\s*panoramio\s*$/i, "").trim();
  const PHOTO_KM = 10;
  const WAYS = ["Ahead of us", "On the right", "Behind us", "On the left"];
  const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  // "Under 1 mile" … in the units the trip uses.
  function farBands() {
    const u = trip.imperial ? "mile" : "km", cuts = trip.imperial ? [1, 2.5, 4.5] : [1.5, 4, 7];
    const s = (n) => (trip.imperial && n !== 1 ? `${n} ${u}s` : `${n} ${u}`);
    return [[cuts[0], `Under ${s(cuts[0])}`], [cuts[1], `${cuts[0]} to ${s(cuts[1])}`], [cuts[2], `${cuts[1]} to ${s(cuts[2])}`], [Infinity, `More than ${s(cuts[2])}`]];
  }

  async function commonsNear(p, radius) {
    const data = await getJSON(`https://commons.wikimedia.org/w/api.php?${qs({
      action: "query", generator: "geosearch", ggscoord: `${p[1]}|${p[0]}`, ggsradius: radius, ggsnamespace: 6, ggslimit: 30,
      prop: "imageinfo|coordinates", iiprop: "url|mime|size|extmetadata", iiurlwidth: 1024,
      iiextmetadatafilter: "Artist|LicenseShortName|LicenseUrl|ObjectName", format: "json", formatversion: 2, origin: "*",
    })}`);
    return data.query?.pages || [];
  }

  async function findPhoto() {
    const t = trip;
    trip.photoSearching = true;
    resetPhotoCard("Looking for a photo of something near the car…");
    try {
      const h = heading();
      // A few spots 2 to 8 km out (ahead and to the sides when we know which
      // way that is), so it isn't always the thing right next to the road;
      // then everything around the car itself.
      const spots = [0, 1, 2, 3].map(() => [offset(t.pos, h != null ? h + Math.random() * 240 - 120 : Math.random() * 360, 2000 + Math.random() * 6000), 2500]);
      spots.push([t.pos, PHOTO_KM * 1000]);
      for (const [p, radius] of spots) {
        if (trip !== t) return;
        const candidates = [];
        for (const page of await commonsNear(p, radius)) {
          const info = page.imageinfo?.[0], at = page.coordinates?.[0];
          if (!info || !at || info.mime !== "image/jpeg" || info.width < 800 || info.width < info.height * 0.9) continue;
          if (SKIP_TITLE.test(page.title) || t.usedPhotos.has(page.title)) continue;
          // The name is the answer's punchline, so skip camera file names ("PXL 20211230 183451").
          if (CAMERA_NAME.test(photoName(page.title)) || (photoName(page.title).match(/[A-Za-z]{3,}/g) || []).length < 2) continue;
          const coord = [at.lon, at.lat], m = dist(t.pos, coord);
          if (m < 300 || m > PHOTO_KM * 1000) continue;
          candidates.push({ page, info, coord });
        }
        if (trip !== t) return;
        if (!candidates.length) continue;
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        t.usedPhotos.add(pick.page.title);
        startRound(pick);
        return;
      }
      resetPhotoCard(`No photos from within ${far(PHOTO_KM)} of here. Looking again in a few minutes.`);
      trip.photoRetryAt = tripClock() + 3 * 60;
    } catch {
      if (trip === t) { resetPhotoCard("Couldn’t reach Wikimedia Commons. Trying again shortly."); trip.photoRetryAt = tripClock() + 90; }
    } finally { t.photoSearching = false; }
  }

  function resetPhotoCard(status) {
    $("photo-title").textContent = "What’s near the car?";
    $("photoStatus").textContent = status;
    $("photoBox").hidden = true; $("photoOpts").textContent = ""; $("skip").hidden = true;
    $("photoReveal").hidden = true; $("nextPhoto").hidden = true;
  }

  function startRound({ page, info, coord }) {
    const m = info.extmetadata || {};
    const h = heading();
    // Something very close swings past too quickly to ask which way it is.
    const kind = h != null && dist(trip.pos, coord) > 600 ? "way" : "far";
    const r = trip.round = {
      title: photoName(page.title),
      pageUrl: info.descriptionurl, coord, kind, h0: h, answered: false,
      options: kind === "way" ? WAYS : farBands().map(([, label]) => label),
    };
    $("photo-title").textContent = kind === "way" ? "Which way is this from the car?" : "How far from the car is this?";
    $("photoStatus").textContent = `Taken within ${far(PHOTO_KM)} of where we are right now.`;
    $("photoImg").src = info.thumburl || info.url;
    const credit = $("photoCredit"); credit.textContent = "";
    const author = textOf(m.Artist?.value) || "Unknown author";
    const lic = m.LicenseShortName?.value || "see file page";
    credit.append(`Photo: ${author.slice(0, 80)} · `);
    const a = document.createElement("a");
    a.textContent = lic; a.target = "_blank"; a.rel = "noreferrer";
    a.href = m.LicenseUrl?.value || info.descriptionurl;
    credit.append(a, " · Wikimedia Commons");
    $("photoBox").hidden = false;
    const box = $("photoOpts"); box.textContent = "";
    r.options.forEach((text, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = text;
      b.addEventListener("click", () => answerPhoto(r, i));
      box.append(b);
    });
    $("skip").hidden = false;
    navigator.vibrate?.(60);
  }

  function answerPhoto(r, i) {
    if (!trip || trip.round !== r || r.answered) return;
    r.answered = true;
    const m = dist(trip.pos, r.coord), brg = bearing(trip.pos, r.coord), h = heading() ?? r.h0;
    let ok, where;
    if (r.kind === "way") {
      // 0 is dead ahead, 90 is to the right. Near a diagonal, either side counts.
      const rel = (brg - h + 360) % 360;
      ok = [0, 1, 2, 3].map((k) => angle(rel, k * 90) <= 57);
      const fore = ok[0] ? "ahead" : ok[2] ? "behind us" : "", side = ok[1] ? "on the right" : ok[3] ? "on the left" : "";
      where = `${miles(m)} away, ${[fore, side].filter(Boolean).join(" ")}`;
    } else {
      const units = trip.imperial ? m / 1609.34 : m / 1000;
      const band = farBands().findIndex(([max]) => units < max);
      ok = [0, 1, 2, 3].map((k) => k === band);
      where = `${miles(m)} away, to the ${COMPASS[Math.round(brg / 45) % 8]}`;
    }
    [...$("photoOpts").children].forEach((b, k) => { b.disabled = true; if (ok[k]) b.classList.add("right"); else if (k === i) b.classList.add("wrong"); });
    trip.photos++;
    if (ok[i]) { trip.correct++; addScore(10); }
    $("skip").hidden = true;
    const el = $("photoReveal"); el.hidden = false; el.className = "reveal big"; el.textContent = "";
    const name = document.createElement("strong"); name.textContent = r.title;
    el.append(`${react(ok[i])}${ok[i] ? " +10 points." : ""} It’s ${where}: `, name, ". ");
    const link = document.createElement("a");
    link.href = r.pageUrl; link.target = "_blank"; link.rel = "noreferrer"; link.textContent = "About this photo";
    el.append(link);
    $("photoStatus").textContent = "Look out the window.";
    $("nextPhoto").hidden = false;
    const t = trip;
    setTimeout(() => { if (trip === t && t.round === r) nextPhoto(); }, 25000);
  }

  function cancelRound(why) {
    if (!trip) return;
    trip.round = null; trip.photoRetryAt = 0;
    resetPhotoCard(why);
  }

  function nextPhoto() { if (!trip || trip.done) return; trip.round = null; trip.photoRetryAt = 0; tick(); }

  // ── Categories ──────────────────────────────────────────────────────────
  // A turn-taking word game. The state is one plain object and every change is
  // a pure function of it (catAct), so the same code runs on one phone or in a
  // room, where a transaction applies it. A room holds this game only: letter,
  // category, timer, names and scores. Never a location.
  const LETTERS = "ABCDEFGHIJKLMNOPRSTW", HARD_LETTERS = "QUVYZ";
  const CATEGORIES = [
    "Things in a kitchen", "Animals", "Foods", "Things at the beach", "Countries", "Cities", "First names", "Sports",
    "Things with wheels", "Things that are cold", "Things in a backpack", "Fruits", "Vegetables", "Things you see on a road trip",
    "Movies", "TV shows", "Songs", "Bands or singers", "Things in a bathroom", "Things that fly", "Board games", "Desserts",
    "Breakfast foods", "Jobs", "Things in a toolbox", "Clothes", "Car brands", "Things that are round", "Things in the sky",
    "Famous people", "Cartoon characters", "Things at a zoo", "Things at a party", "Things in a park", "Pizza toppings",
    "Ice cream flavours", "Musical instruments", "Body parts", "Things in a classroom", "School subjects", "Superheroes",
    "Things that are sticky", "Things that are loud", "Things you plug in", "Hobbies", "Insects", "Birds", "Sea creatures",
    "Trees and plants", "Flowers", "Things in a garden", "Places in a town", "Shops", "Snacks", "Drinks", "Sweets and candy",
    "Things you can read", "Things with buttons", "Things that open and close", "Things in a bedroom", "Furniture",
    "Weather words", "Things on a farm", "Pets", "Dog breeds", "Things that bounce", "Things people collect",
    "Rivers, lakes and seas", "States or provinces", "Holidays", "Things in winter", "Things in summer", "Camping gear",
    "Things in a car", "Things that are green", "Things that are red", "Things that are soft", "Things that smell good",
    "Halloween costumes", "Video games", "Book characters", "Famous landmarks", "Languages", "Things in a fridge",
    "Excuses for being late", "Things that are scary", "Things to do on a rainy day", "Presents", "Things in a wallet",
    "Office supplies", "Things made of wood", "Things made of metal", "Things with a tail", "Things that grow",
    "Things that melt", "Verbs", "Words that describe a person", "Things in a hospital", "Things at a wedding",
    "Things in space", "Things with stripes", "Things you find in a forest", "Things in a city", "Things you can throw",
  ];
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  function catSpin(s) {
    let used = (s.used || "").split(",").filter(Boolean).map(Number);
    let free = CATEGORIES.map((_, i) => i).filter((i) => !used.includes(i));
    if (!free.length) { free = CATEGORIES.map((_, i) => i); used = []; }
    const ci = pick(free);
    const letter = pick((LETTERS + (s.hard ? HARD_LETTERS : "")).split(""));
    const next = { ...s, phase: "spun", letter, category: CATEGORIES[ci], used: [...used, ci].slice(-60).join(","),
      round: (s.round || 0) + 1, answers: 0, alive: s.players.map(() => true), turn: s.starter || 0, deadline: 0 };
    delete next.event;
    return next;
  }
  const nextAlive = (s, from) => { const n = s.players.length; for (let k = 1; k <= n; k++) { const i = (from + k) % n; if (s.alive[i]) return i; } return from; };

  // Every action returns the next state, or undefined to leave it alone. `step`
  // guards against stale taps: a "Got one" meant for an earlier turn is ignored.
  function catAct(s, a, now) {
    const limit = (s?.limit || 8) * 1000;
    const bump = (n) => ({ ...n, step: (s?.step || 0) + 1 });
    switch (a.type) {
      case "start": {
        const old = new Map((s?.players || []).map((p) => [p.name, p.score]));
        const players = a.names.map((name) => ({ name, score: old.get(name) || 0 }));
        return bump(catSpin({ ...(s || {}), players, starter: 0, limit: a.limit, hard: a.hard, voice: a.voice }));
      }
      case "respin": return s?.phase === "spun" ? bump(catSpin(s)) : undefined;
      case "go": return s?.phase === "spun" ? bump({ ...s, phase: "turn", turn: s.starter % s.players.length, deadline: now + limit }) : undefined;
      case "got":
        if (s?.phase !== "turn" || s.step !== a.step) return undefined;
        return bump({ ...s, answers: s.answers + 1, turn: nextAlive(s, s.turn), deadline: now + limit });
      case "out": {
        if (s?.phase !== "turn" || s.step !== a.step) return undefined;
        const id = (s.step || 0) + 1;
        const alive = s.alive.slice(); alive[s.turn] = false;
        const players = s.players.map((p) => ({ ...p }));
        const left = alive.filter(Boolean).length;
        if (players.length === 1) {
          players[0].score = Math.max(players[0].score, s.answers);
          return bump({ ...s, alive, players, phase: "roundover", event: { kind: "solo", who: 0, n: s.answers, id } });
        }
        if (left <= 1) {
          const who = alive.indexOf(true);
          players[who].score += 1;
          return bump({ ...s, alive, players, phase: "roundover", starter: (s.starter + 1) % players.length, event: { kind: "win", who, n: s.answers, id } });
        }
        // A short grace after someone is knocked out, so the announcement doesn't eat the next turn.
        return bump({ ...s, alive, turn: nextAlive({ ...s, alive }, s.turn), deadline: now + limit + 2500, event: { kind: "out", who: s.turn, id } });
      }
      case "next": return s?.phase === "roundover" ? bump(catSpin(s)) : undefined;
      case "edit": return s ? bump({ ...s, phase: "setup" }) : undefined;
      default: return undefined;
    }
  }

  // ── Realtime client ─────────────────────────────────────────────────────
  // Just enough of the mouro.ai realtime protocol (the one @mouro/realtime
  // speaks) for one room: hello, get, set, update, txn, sub. This page has no
  // build step, so it can't import the TypeScript package.
  function realtime(database) {
    const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/rt`;
    const TOKEN = "roadtrip.rt.token";
    const pending = new Map(), subs = new Map();
    let ws = null, open = false, closed = false, nextId = 1, backoff = 500, onReady;
    let ready = new Promise((r) => { onReady = r; });
    const api = { uid: null, offset: 0, onstatus: null };
    const send = (o) => { if (open) ws.send(JSON.stringify(o)); };
    function connect() {
      ws = new WebSocket(url);
      ws.onopen = () => { let token = null; try { token = localStorage.getItem(TOKEN); } catch { /* none */ } ws.send(JSON.stringify({ op: "hello", db: database, token })); };
      ws.onmessage = (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m.op === "welcome") {
          api.uid = m.uid; api.offset = m.now - Date.now(); open = true; backoff = 500;
          try { localStorage.setItem(TOKEN, m.token); } catch { /* private mode: a new identity next time */ }
          for (const [sid, sub] of subs) send({ op: "sub", sid, path: sub.path });
          for (const p of pending.values()) ws.send(p.body);
          onReady(); api.onstatus?.(true);
        } else if (m.op === "value") subs.get(m.sid)?.cb(m.value ?? null);
        else if (m.op === "cancel") { const sub = subs.get(m.sid); subs.delete(m.sid); sub?.onCancel?.(m.code); }
        else if (m.id !== undefined) { const p = pending.get(m.id); if (p) { pending.delete(m.id); p.resolve(m); } }
      };
      ws.onclose = () => {
        if (open) { open = false; ready = new Promise((r) => { onReady = r; }); api.onstatus?.(false); }
        if (!closed) setTimeout(connect, backoff = Math.min(backoff * 2, 8000));
      };
    }
    async function request(op, fields) {
      await ready;
      const id = nextId++, body = JSON.stringify({ id, op, ...fields });
      return new Promise((resolve) => { pending.set(id, { body, resolve }); if (open) ws.send(body); });
    }
    async function call(op, fields) {
      const r = await request(op, fields);
      if (!r.ok) { const err = new Error(r.error || r.code); err.code = r.code; throw err; }
      return r.value;
    }
    api.ready = () => ready;
    api.get = (path) => call("get", { path });
    api.set = (path, value) => call("set", { path, value });
    api.update = (path, values) => call("update", { path, values });
    api.txn = async (path, fn) => {
      let base = await api.get(path);
      for (let i = 0; i < 12; i++) {
        const next = fn(base);
        if (next === undefined) return base;
        const r = await request("txn", { path, base, value: next });
        if (r.ok) return r.value;
        if (r.code !== "stale") { const err = new Error(r.error || r.code); err.code = r.code; throw err; }
        base = r.value ?? null;
      }
      throw new Error("Too busy, try again.");
    };
    api.sub = (path, cb, onCancel) => {
      const sid = `s${nextId++}`;
      subs.set(sid, { path, cb, onCancel });
      send({ op: "sub", sid, path });
      return () => { subs.delete(sid); send({ op: "unsub", sid }); };
    };
    api.close = () => { closed = true; ws?.close(); };
    connect();
    return api;
  }
  const SERVER_NOW = { ".sv": "timestamp" };
  const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

  // ── Categories: sound ───────────────────────────────────────────────────
  let audio = null;
  function unlockSound() {
    try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch { audio = null; }
    // iOS only speaks after speech has been started from a tap once.
    try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch { /* no speech */ }
  }
  function beep(freq = 880, ms = 120, vol = 0.15) {
    if (!audio) return;
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = freq; g.gain.value = vol;
    o.connect(g); g.connect(audio.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + ms / 1000); o.stop(audio.currentTime + ms / 1000 + 0.02);
  }
  function speak(text) {
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.05; u.lang = "en-US";
      speechSynthesis.speak(u);
    } catch { /* no speech on this device */ }
  }

  // ── Categories: session ─────────────────────────────────────────────────
  // role: "local" (one phone, no room), "screen" (the car screen: a room host
  // that shows big, speaks, and has a few big buttons) or "remote" (a
  // passenger's phone joined by code: same buttons, silent).
  let cat = null;

  function catMsg(text, bad = false) { const m = $("catMsg"); m.textContent = text; m.className = bad ? "msg err" : "msg"; }
  function catStatus(text, bad = false) { const m = $("catStatus"); m.textContent = text; m.className = bad ? "msg err" : "msg"; }

  async function openCat(role, code) {
    if (cat) closeCat();
    unlockSound();
    cat = { role, code: null, state: null, client: null, unsubs: [], tick: null, seenRound: null, seenEvent: null, seenStep: null, timedOut: null, lastTouch: 0, spinning: false, lastBeep: null };
    const c = cat;
    if (role !== "local") {
      catMsg(role === "screen" ? "Opening a car screen…" : "Joining…");
      c.client = realtime("road-trip");
      c.client.onstatus = (up) => { if (cat === c) catStatus(up ? "" : "Lost the connection. Reconnecting…", !up); };
      try {
        await Promise.race([c.client.ready(), sleep(10000).then(() => { throw new Error("Couldn’t reach the game server. Check the signal and try again."); })]);
        if (role === "screen") {
          for (let i = 0; i < 6 && !c.code; i++) {
            const tryCode = Array.from({ length: 5 }, () => pick(CODE_CHARS.split(""))).join("");
            const now = Date.now() + c.client.offset;
            try { await c.client.set(`rooms/${tryCode}`, { meta: { host: c.client.uid, createdAt: now, updatedAt: now } }); c.code = tryCode; }
            catch (err) { if (err.code !== "permission_denied") throw err; }
          }
          if (!c.code) throw new Error("Couldn’t open a room. Try again.");
        } else {
          c.code = code;
          try { await c.client.set(`rooms/${code}/members/${c.client.uid}`, SERVER_NOW); }
          catch (err) { throw new Error(err.code === "permission_denied" ? `No car screen with the code ${code}. Check it and try again.` : err.message); }
        }
      } catch (err) {
        c.client.close(); if (cat === c) cat = null;
        catMsg(err.message || String(err), true);
        return;
      }
      if (cat !== c) { c.client.close(); return; }
      c.unsubs.push(c.client.sub(`rooms/${c.code}/state`, (v) => onCatState(c, v), () => roomGone(c)));
      if (role === "screen") c.unsubs.push(c.client.sub(`rooms/${c.code}/members`, (m) => { c.members = m ? Object.keys(m).length : 0; renderCat(); }));
    }
    catMsg("");
    document.body.classList.toggle("screen-mode", role === "screen");
    $("catIntro").hidden = true;
    $("cat").hidden = false;
    $("catCode").hidden = role === "local"; $("catCode").textContent = c.code || "";
    $("cat-title").textContent = role === "screen" ? "Car screen" : role === "remote" ? "Remote" : "Categories";
    c.tick = setInterval(() => catTick(c), 100);
    keepAwake();
    if (role === "local") onCatState(c, null);
    if (location.search) history.replaceState(null, "", location.pathname);
    $("cat").scrollIntoView({ block: "start" });
  }

  function roomGone(c) {
    if (cat !== c) return;
    closeCat();
    catMsg("The car screen closed the game.");
  }

  function closeCat() {
    const c = cat;
    if (!c) return;
    cat = null;
    clearInterval(c.tick);
    c.unsubs.forEach((u) => u());
    if (c.client) {
      const path = c.role === "screen" ? `rooms/${c.code}` : `rooms/${c.code}/members/${c.client.uid}`;
      c.client.set(path, null).catch(() => {}).finally(() => c.client.close());
    }
    try { speechSynthesis.cancel(); } catch { /* none */ }
    document.body.classList.remove("screen-mode");
    $("cat").hidden = true;
    $("catIntro").hidden = false;
    releaseAwake();
  }

  const catNow = (c) => Date.now() + (c.client ? c.client.offset : 0);

  async function catDo(action) {
    const c = cat;
    if (!c) return;
    if (c.role === "local") {
      const next = catAct(c.state, action, catNow(c));
      if (next) onCatState(c, { ...next, version: (c.state?.version || 0) + 1, by: "local" });
      return;
    }
    try {
      await c.client.txn(`rooms/${c.code}/state`, (cur) => {
        const next = catAct(cur, action, catNow(c));
        return next ? { ...next, version: (cur?.version || 0) + 1, by: c.client.uid } : undefined;
      });
      // Keep the room from looking idle to the reaper on a long drive.
      if (Date.now() - c.lastTouch > 10 * 60000) { c.lastTouch = Date.now(); c.client.update(`rooms/${c.code}/meta`, { updatedAt: SERVER_NOW }).catch(() => {}); }
    } catch (err) {
      if (cat === c) catStatus(err.code === "permission_denied" ? "That game is closed." : "Couldn’t send that. Try again.", true);
    }
  }

  function onCatState(c, s) {
    if (cat !== c) return;
    const prev = c.state;
    c.state = s;
    const speaks = c.role !== "remote" && s?.voice !== false;
    if (s && (s.phase === "spun") && s.round !== c.seenRound) {
      c.seenRound = s.round;
      spinAnimation(c, s, speaks);
    }
    if (s?.event && s.event.id !== c.seenEvent) {
      c.seenEvent = s.event.id;
      const name = s.players[s.event.who]?.name || "Someone";
      const text = s.event.kind === "out" ? `${name} is out.` : s.event.kind === "win" ? `${name} wins the round!` : `${s.event.n} answer${s.event.n === 1 ? "" : "s"}. ${s.event.n >= (s.players[0]?.score || 0) && s.event.n > 0 ? "Your best yet." : ""}`;
      if (c.role !== "remote") { beep(220, 380, 0.2); navigator.vibrate?.(200); }
      if (speaks) setTimeout(() => { if (cat === c) speak(s.event.kind === "out" ? `${text} ${s.players[s.turn]?.name || ""}, go.` : text); }, 350);
    } else if (s?.phase === "turn" && s.step !== c.seenStep && prev?.phase === "turn" && s.players.length > 1) {
      if (speaks) speak(s.players[s.turn].name);
      if (c.role !== "remote") beep(660, 70, 0.1);
    } else if (s?.phase === "turn" && prev?.phase === "spun" && speaks) {
      speak(`${s.players[s.turn].name}, go.`);
    }
    c.seenStep = s?.step;
    renderCat();
  }

  function spinAnimation(c, s, speaks) {
    c.spinning = true;
    $("spinBox").classList.add("spinning");
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (cat !== c) return clearInterval(iv);
      $("catLetter").textContent = pick(LETTERS.split(""));
      $("catCategory").textContent = pick(CATEGORIES);
      if (c.role !== "remote") beep(1200 + Math.random() * 400, 25, 0.05);
      if (Date.now() - t0 > 1100) {
        clearInterval(iv);
        c.spinning = false;
        $("spinBox").classList.remove("spinning");
        renderCat();
        if (speaks) speak(`${s.letter}. ${s.category}.`);
      }
    }, 70);
  }

  function catTick(c) {
    if (cat !== c || !c.state || c.state.phase !== "turn") return;
    const s = c.state, left = s.deadline - catNow(c);
    const secs = Math.max(0, Math.ceil(left / 1000));
    $("catTime").textContent = secs;
    $("ring").style.setProperty("--p", Math.max(0, Math.min(1, left / (s.limit * 1000))).toFixed(3));
    $("ring").classList.toggle("low", secs <= 3);
    if (c.role !== "remote" && secs <= 3 && secs > 0 && c.lastBeep !== `${s.step}:${secs}`) { c.lastBeep = `${s.step}:${secs}`; beep(990, 90, 0.12); }
    // Time's up. The screen (or the one phone) calls it; remotes only step in
    // if the screen has gone quiet. `step` makes sure it is called once.
    const grace = c.role === "remote" ? 1500 : 150;
    if (left < -grace && c.timedOut !== s.step) { c.timedOut = s.step; catDo({ type: "out", step: s.step }); }
  }

  // Answers from the built-in list that start with the letter (ignoring
  // accents and a leading "The"), in alphabetical order.
  function answersFor(category, letter) {
    const all = (window.CATEGORY_ANSWERS?.[category] || "").split(",").map((w) => w.trim()).filter(Boolean);
    const plain = (w) => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
    return all.filter((w) => plain(w).startsWith(letter) || plain(w).replace(/^THE /, "").startsWith(letter))
      .sort((a, b) => a.localeCompare(b));
  }

  function renderCat() {
    const c = cat;
    if (!c) return;
    const s = c.state, controls = true;
    const setup = !s || s.phase === "setup";
    if (c.role === "screen" && !$("catStatus").classList.contains("err")) {
      const joined = c.members ? `${c.members} remote${c.members === 1 ? "" : "s"} connected.` : "";
      catStatus(setup ? `${joined} Set up here, or join from another phone: mouro.ai/games/road-trip/categories, code ${c.code}.`.trim() : joined);
    }
    $("catSetup").hidden = !(setup && controls);
    $("catBoard").hidden = setup && controls;
    // Once a round is over the timer has nothing to show: give its room to the answers.
    $("turnline").hidden = setup || s?.phase === "roundover";
    $("catBoard").dataset.phase = s?.phase || "setup";
    if (setup) {
      if (!$("names").children.length) fillNames(s?.players?.map((p) => p.name));
      return;
    }
    if (!c.spinning) { $("catLetter").textContent = s.letter; $("catCategory").textContent = s.category; }
    const cur = s.players[s.turn]?.name || "";
    $("whoLabel").textContent = s.phase === "turn" ? "Turn" : s.phase === "spun" ? "First up" : "Round over";
    $("catWho").textContent = s.phase === "roundover" ? "" : cur;
    $("catCount").textContent = s.phase === "spun" ? "" : `${s.answers} answer${s.answers === 1 ? "" : "s"} so far`;
    if (s.phase !== "turn") { $("catTime").textContent = s.phase === "spun" ? s.limit : "–"; $("ring").style.setProperty("--p", 1); $("ring").classList.remove("low"); }
    const chips = $("chips"); chips.textContent = "";
    s.players.forEach((p, i) => {
      const el = document.createElement("span");
      el.textContent = s.players.length > 1 ? `${p.name} · ${p.score}` : `${p.name} · best ${p.score}`;
      if (s.phase === "turn" && i === s.turn) el.className = "now";
      else if (s.phase !== "spun" && s.alive && !s.alive[i]) el.className = "out";
      chips.append(el);
    });
    const ev = $("catEvent");
    if (s.event) {
      const name = s.players[s.event.who]?.name || "Someone";
      ev.textContent = s.event.kind === "out" ? `${name} stalled and is out.` : s.event.kind === "win" ? `${name} wins the round! ${s.event.n} answer${s.event.n === 1 ? "" : "s"} in all.` : `Round over: ${s.event.n} answer${s.event.n === 1 ? "" : "s"}.`;
      ev.hidden = false;
    } else ev.hidden = true;
    // Round over: ideas from the built-in list (categories/answers.js).
    const ideas = s.phase === "roundover" ? answersFor(s.category, s.letter) : null;
    $("catIdeas").hidden = !ideas;
    if (ideas) {
      $("ideasTitle").textContent = `Possible answers: ${s.letter} · ${s.category}`;
      const box = $("ideasList"); box.textContent = "";
      for (const word of ideas.slice(0, c.role === "screen" ? 10 : 24)) {
        const el = document.createElement("span"); el.textContent = word; box.append(el);
      }
      $("ideasNone").hidden = ideas.length > 0;
    }
    const turn = s.phase === "turn";
    $("gotOne").hidden = !(controls && turn); $("stuck").hidden = !(controls && turn);
    $("spunRow").hidden = !(controls && s.phase === "spun");
    $("overRow").hidden = !(controls && s.phase === "roundover");
  }

  function fillNames(list) {
    const saved = list?.length ? list : ["Player 1", "Player 2"];
    $("names").textContent = "";
    saved.forEach((n) => addNameRow(n));
  }
  function addNameRow(value = "") {
    const box = $("names");
    if (box.children.length >= 8) return;
    const row = document.createElement("div"); row.className = "row";
    const input = document.createElement("input");
    input.type = "text"; input.maxLength = 24; input.value = value; input.placeholder = `Player ${box.children.length + 1}`;
    input.setAttribute("aria-label", "Player name");
    const del = document.createElement("button");
    del.type = "button"; del.className = "btn alt small"; del.textContent = "✕"; del.setAttribute("aria-label", "Remove player");
    del.addEventListener("click", () => { if (box.children.length > 1) row.remove(); });
    row.append(input, del); box.append(row);
  }
  function startCatGame() {
    const names = [...$("names").querySelectorAll("input")].map((i, k) => i.value.trim().slice(0, 24) || `Player ${k + 1}`);
    const unique = names.map((n, i) => (names.indexOf(n) === i ? n : `${n} ${i + 1}`.slice(0, 24)));
    catDo({ type: "start", names: unique, limit: +$("limit").value, hard: $("hard").checked, voice: $("voice").checked });
  }

  // ── Wiring ──────────────────────────────────────────────────────────────
  function updateStartButton() { $("start").disabled = !!trip; }
  if (GAME === "trivia" || GAME === "photo") {
    $("start").addEventListener("click", () => startTrip(false));
    $("demo").addEventListener("click", () => startTrip(true));
    $("end").addEventListener("click", endTrip);
    if (has("notify")) $("notify").addEventListener("click", toggleNotifications);
    $("pause").addEventListener("click", () => {
      if (!trip) return;
      trip.paused = !trip.paused;
      $("pause").textContent = trip.paused ? "Resume" : "Pause";
    });
    renderHistory();
  }
  if (GAME === "trivia") {
    $("nearbyMore").addEventListener("click", toggleNearbyList);
    $("triviaNext").addEventListener("click", () => { if (trip?.currentQ) advanceTrivia(trip, trip.currentQ); });
    $("triviaReveal").addEventListener("click", () => { const q = trip?.currentQ; if (q && !q.done && trip.people) answerTrivia(q, -1); });
    $("driveReset").addEventListener("click", () => { store.set(DRIVE, null); renderDrive(); });
    renderDrive();
  }
  if (GAME === "photo") {
    $("skip").addEventListener("click", () => { if (trip?.round && !trip.round.answered) cancelRound("Finding another photo…"); });
    $("nextPhoto").addEventListener("click", nextPhoto);
  }
  if (GAME === "categories") {
    $("catLocal").addEventListener("click", () => openCat("local"));
    $("catScreen").addEventListener("click", () => openCat("screen"));
    $("catJoin").addEventListener("click", () => { $("joinBox").hidden = false; $("joinCode").focus(); });
    const joinNow = () => {
      const code = $("joinCode").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (!/^[A-HJKMNP-Z2-9]{5}$/.test(code)) return catMsg("Codes are five letters and numbers, like K7RMP.", true);
      openCat("remote", code);
    };
    $("joinGo").addEventListener("click", joinNow);
    $("joinCode").addEventListener("keydown", (e) => { if (e.key === "Enter") joinNow(); });
    $("catClose").addEventListener("click", closeCat);
    $("addName").addEventListener("click", () => addNameRow());
    $("catStart").addEventListener("click", startCatGame);
    $("go").addEventListener("click", () => catDo({ type: "go" }));
    $("respin").addEventListener("click", () => catDo({ type: "respin" }));
    $("gotOne").addEventListener("click", () => { navigator.vibrate?.(30); if (cat?.state) catDo({ type: "got", step: cat.state.step }); });
    $("stuck").addEventListener("click", () => { if (cat?.state) catDo({ type: "out", step: cat.state.step }); });
    $("nextRound").addEventListener("click", () => catDo({ type: "next" }));
    $("editPlayers").addEventListener("click", () => { fillNames(cat?.state?.players?.map((p) => p.name)); catDo({ type: "edit" }); });
    // Links to a car screen carry its code: /games/road-trip/categories/?join=K7RMP
    const joinParam = new URLSearchParams(location.search).get("join");
    if (joinParam) { $("joinBox").hidden = false; $("joinCode").value = joinParam.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5); }
  }
})();
