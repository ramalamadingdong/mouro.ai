// The kickoff board's link to Claude, over plain HTTP (see games/kickoff/README.md).
//
//   GET /rt/kickoff/board   → {room, roomAt, seen, online, gameAt}   what the class has said, and how the last game went in
//   PUT /rt/kickoff/board   ← a game file                            → {ok, at}   the board shows it within a second
//
// Both need `Authorization: Bearer <code>`. The board makes the code up (about 158 bits) and only ever tells its owner.
// The database holds its SHA-256, as links/<hash>, so reading the database doesn't give the code away.
// No CORS headers on purpose: this is for scripts, and no other website's page should be able to use it.

import { createHash } from 'node:crypto';

const CODE = /^Bearer ([A-HJKMNP-Z2-9]{32})$/;
const MAX_BYTES = 400_000;
export const linkId = (code) => createHash('sha256').update(code).digest('hex');

function body(req, max) {
  return new Promise((done, fail) => {
    const parts = [];
    let size = 0;
    req.on('data', (b) => {
      size += b.length;
      if (size > max) {
        fail(Object.assign(new Error('That file is too big.'), { status: 413 }));
        req.pause();
      } else parts.push(b);
    });
    req.on('end', () => done(Buffer.concat(parts).toString('utf8')));
    req.on('error', fail);
    req.on('aborted', () => fail(new Error('aborted')));
  });
}

/** Why it can't be a game file, or "" if it might be. The board does the full check and says so in `seen`. */
function wrong(text) {
  let g;
  try {
    g = JSON.parse(text);
  } catch {
    return "That isn't JSON.";
  }
  return g?.format === 1 && Array.isArray(g.actions) && g.actions.length && Array.isArray(g.scoring) && Array.isArray(g.match) ? '' : "That isn't a game file.";
}

export async function handleKickoff(db, req, res, now = Date.now) {
  const answer = (status, value) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(status === 413 && { connection: 'close' }) }).end(JSON.stringify(value));
  };
  const code = CODE.exec(req.headers.authorization ?? '')?.[1];
  const at = code && ['links', linkId(code)];
  // Checked before the body is read, so nobody without a code can make the server hold anything.
  if (!at || !db.get(at)) return answer(404, { ok: false, error: 'No board has that code. Get a new one from its Menu.' });
  if (req.method === 'GET') {
    const l = db.get(at);
    return answer(200, { ok: true, room: l.room?.text ?? '', roomAt: l.room?.at ?? null, seen: l.seen ?? null, online: now() - l.meta.updatedAt < 90_000, gameAt: l.game?.at ?? null });
  }
  if (req.method !== 'PUT') return answer(405, { ok: false, error: 'GET or PUT only.' });
  try {
    const text = await body(req, MAX_BYTES);
    const problem = wrong(text);
    if (problem) return answer(400, { ok: false, error: problem });
    const before = db.get(at);
    if (!before) return answer(404, { ok: false, error: 'That board was disconnected.' });
    const stamp = Math.max(now(), (before.game?.at ?? 0) + 1);
    db.writeAsServer([{ segs: [...at, 'game'], value: { text, at: stamp } }]);
    return answer(200, { ok: true, at: stamp });
  } catch (err) {
    return answer(err.status ?? 500, { ok: false, error: err.status ? err.message : 'Something went wrong.' });
  }
}
