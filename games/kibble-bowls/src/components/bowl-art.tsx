/**
 * The kibble, the bowls and the dishes, as inline SVG. No image files.
 *
 * Kibble is laid out on a sunflower spiral so any count from 1 to a few dozen
 * reads as "a little" or "a lot" at a glance; the number is always written
 * beside it as well, so nobody has to count.
 */

const GOLDEN = 2.399963;
/** Past this, a bowl just looks full; the number says how full. */
const MAX_DRAWN = 30;

function Kibble({ n, radius, cx, cy, size = 1 }: { n: number; radius: number; cx: number; cy: number; size?: number }) {
  const shown = Math.min(n, MAX_DRAWN);
  const spread = Math.max(shown, 5);
  const pieces = [];
  for (let j = 0; j < shown; j++) {
    const r = radius * Math.sqrt((j + 0.5) / spread);
    const t = j * GOLDEN;
    const x = cx + r * Math.cos(t);
    const y = cy + r * Math.sin(t);
    const rot = (j * 47) % 180;
    // Three kinds of kibble: round, a little fish, a triangle-ish nugget.
    const kind = j % 3;
    pieces.push(
      <g key={j} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot}) scale(${size})`}>
        {kind === 0 && <ellipse rx="5.2" ry="4.4" className="kib kib--a" />}
        {kind === 1 && <path d="M-6 0q4-5 8-1l3-3v8l-3-3q-4 4-8-1z" className="kib kib--b" />}
        {kind === 2 && <path d="M0-5.5L5 3.5Q0 6-5 3.5Z" className="kib kib--c" />}
      </g>,
    );
  }
  return <g>{pieces}</g>;
}

/** A food bowl seen from above, with `n` kibble in it. */
export function BowlArt({ n }: { n: number }) {
  return (
    <svg className="bowl-art" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="52" r="46" className="bowl-art__shadow" />
      <circle cx="50" cy="50" r="46" className="bowl-art__rim" />
      <circle cx="50" cy="50" r="35" className="bowl-art__inside" />
      <path d="M22 30a35 35 0 0 1 22-14" className="bowl-art__shine" />
      <Kibble n={n} radius={25} cx={50} cy={51} size={1.45} />
    </svg>
  );
}

/** A heap of kibble for a dish. */
export function HeapArt({ n }: { n: number }) {
  return (
    <svg className="heap-art" viewBox="0 0 100 100" aria-hidden="true">
      <Kibble n={n} radius={38} cx={50} cy={50} size={1.6} />
    </svg>
  );
}

/** A single kibble, for the help text. */
export function OneKibble() {
  return (
    <svg className="one-kibble" viewBox="-8 -8 16 16" aria-hidden="true">
      <ellipse rx="5.2" ry="4.4" className="kib kib--a" />
    </svg>
  );
}
