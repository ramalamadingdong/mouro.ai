// --- A QR code, drawn here so the board needs nothing from anywhere else. One size only (version 3, medium correction): 29 squares a side, up to 42 letters. ---
// Returns an SVG, or "" if the text is too long. The layout is from ISO/IEC 18004.

function qr(text) {
  const N = 29, DATA = 44, CHECK = 26, bytes = [...new TextEncoder().encode(text)]; if (bytes.length > DATA - 2) return "";
  // What it says: a header (bytes, how many), the text, then filler.
  const bits = [], put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >> i) & 1); };
  put(4, 4); put(bytes.length, 8); for (const b of bytes) put(b, 8); put(0, 4);
  const words = []; for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(""), 2)); for (let i = 0; words.length < DATA; i++) words.push(i % 2 ? 17 : 236);
  // Reed-Solomon check words, so it still reads with a bit missing.
  const times = (a, b) => { let r = 0; for (; b; b >>= 1) { if (b & 1) r ^= a; a = (a << 1) ^ (a & 128 ? 285 : 0); } return r; };
  let gen = [1]; for (let i = 0, root = 1; i < CHECK; i++, root = times(root, 2)) gen = [...gen, 0].map((c, j) => c ^ (j ? times(gen[j - 1], root) : 0));
  const rest = [...words, ...Array(CHECK).fill(0)]; for (let i = 0; i < DATA; i++) { const lead = rest[i]; gen.forEach((g, j) => (rest[i + j] ^= times(g, lead))); }
  const stream = [...words, ...rest.slice(DATA)].flatMap((w) => Array.from({ length: 8 }, (_, i) => (w >> (7 - i)) & 1));
  // The fixed parts: three corner squares, the small one, the dotted lines, and room for the format.
  const grid = Array.from({ length: N }, () => Array(N).fill(null)), set = (x, y, v) => { if (x >= 0 && y >= 0 && x < N && y < N) grid[y][x] = v ? 1 : 0; };
  for (let i = 0; i < N; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const square = (cx, cy, r) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, r === 2 ? d !== 1 : d !== 2 && d !== 4); } };
  square(3, 3, 4); square(N - 4, 3, 4); square(3, N - 4, 4); square(22, 22, 2);
  const format = (to, mask) => { let r = mask; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >> 9) * 0x537); const f = ((mask << 10) | r) ^ 0x5412, at = (x, y, i) => (to[y][x] = (f >> i) & 1);
    for (let i = 0; i < 15; i++) { if (i < 8) { at(8, i < 6 ? i : i + 1, i); at(N - 1 - i, 8, i); } else { at(i === 8 ? 7 : 14 - i, 8, i); at(8, N - 15 + i, i); } } to[N - 8][8] = 1; };
  format(grid, 0); const fixed = grid.map((row) => row.map((v) => v !== null));
  // The text snakes up and down in pairs of columns, from the bottom right.
  let n = 0; for (let right = N - 1, up = true; right > 0; right -= 2, up = !up) { if (right === 6) right = 5; for (let k = 0; k < N; k++) for (const x of [right, right - 1]) { const y = up ? N - 1 - k : k; if (!fixed[y][x]) grid[y][x] = stream[n++] ?? 0; } }
  // Of the eight patterns to flip it by, the one with the fewest long stripes.
  const flips = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3), (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2];
  const stripes = (g) => { let s = 0; for (const lines of [g, g.map((_, i) => g.map((row) => row[i]))]) for (const l of lines) for (const run of l.join("").match(/0{5,}|1{5,}/g) ?? []) s += run.length - 2; return s; };
  const best = flips.map((flip, m) => { const g = grid.map((row, y) => row.map((v, x) => (fixed[y][x] ? v : v ^ (flip(x, y) === 0 ? 1 : 0)))); format(g, m); return g; }).sort((a, b) => stripes(a) - stripes(b))[0];
  return `<svg viewBox="-4 -4 ${N + 8} ${N + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M-4-4h${N + 8}v${N + 8}h-${N + 8}z"/><path d="${best.flatMap((row, y) => row.map((v, x) => (v ? `M${x} ${y}h1v1h-1z` : ""))).join("")}"/></svg>`;
}
