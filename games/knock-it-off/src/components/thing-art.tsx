/**
 * The things on the table, drawn from above as inline SVG, each centred on
 * (0, 0) and filling a disc of its kind's radius. Every kind differs in shape
 * as well as colour. Their colours are the same in both themes, like real
 * things under a different light.
 */
import { kindOf, type KindId } from '@/engine';

function Mug({ r }: { r: number }) {
  return (
    <>
      <rect x={r * 0.6} y={-r * 0.2} width={r * 0.62} height={r * 0.4} rx={r * 0.16} fill="#e9e2d2" stroke="#6b5a45" strokeWidth={6} />
      <circle r={r * 0.82} fill="#f4efe4" stroke="#6b5a45" strokeWidth={6} />
      <circle r={r * 0.6} fill="#5a3a22" />
      <path d={`M ${-r * 0.3} ${-r * 0.1} q ${r * 0.3} ${-r * 0.3} ${r * 0.6} 0`} fill="none" stroke="#8a6444" strokeWidth={7} strokeLinecap="round" />
    </>
  );
}

function Glasses({ r }: { r: number }) {
  const lens = r * 0.4;
  return (
    <>
      <path d={`M ${-r * 0.16} 0 q ${r * 0.16} ${-r * 0.22} ${r * 0.32} 0`} fill="none" stroke="#2b2a33" strokeWidth={9} strokeLinecap="round" />
      <circle cx={-r * 0.52} r={lens} fill="#cfe8f2" stroke="#2b2a33" strokeWidth={9} />
      <circle cx={r * 0.52} r={lens} fill="#cfe8f2" stroke="#2b2a33" strokeWidth={9} />
      <path d={`M ${-r * 0.7} ${-r * 0.12} l ${r * 0.14} ${-r * 0.14} M ${r * 0.36} ${-r * 0.12} l ${r * 0.14} ${-r * 0.14}`} stroke="#ffffff" strokeWidth={6} strokeLinecap="round" />
    </>
  );
}

function Plant({ r }: { r: number }) {
  const leaves = [0, 60, 120, 180, 240, 300];
  return (
    <>
      <circle r={r * 0.62} fill="#b5613a" stroke="#6e351c" strokeWidth={6} />
      <circle r={r * 0.46} fill="#4a3324" />
      {leaves.map((a) => (
        <ellipse key={a} cx={0} cy={-r * 0.56} rx={r * 0.2} ry={r * 0.42} fill="#3f8f4d" stroke="#235c30" strokeWidth={5} transform={`rotate(${a})`} />
      ))}
      <circle r={r * 0.14} fill="#235c30" />
    </>
  );
}

function Vase({ r }: { r: number }) {
  const dots = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <>
      <circle r={r * 0.92} fill="#f7f9ff" stroke="#27407e" strokeWidth={6} />
      {dots.map((a) => (
        <path key={a} d={`M 0 ${-r * 0.82} q ${r * 0.12} ${r * 0.14} 0 ${r * 0.28} q ${-r * 0.12} ${-r * 0.14} 0 ${-r * 0.28}`} fill="#3a5fc0" transform={`rotate(${a})`} />
      ))}
      <circle r={r * 0.46} fill="#27407e" />
      <circle r={r * 0.3} fill="#101a38" />
    </>
  );
}

function Keys({ r }: { r: number }) {
  return (
    <>
      <circle r={r * 0.34} cx={-r * 0.3} cy={-r * 0.3} fill="none" stroke="#8b8f99" strokeWidth={8} />
      <g transform={`translate(${-r * 0.1} ${-r * 0.1}) rotate(35)`}>
        <rect x={0} y={-r * 0.09} width={r * 0.95} height={r * 0.18} rx={r * 0.06} fill="#d9a93a" stroke="#7a5a12" strokeWidth={5} />
        <rect x={r * 0.62} y={r * 0.06} width={r * 0.12} height={r * 0.2} fill="#d9a93a" stroke="#7a5a12" strokeWidth={5} />
        <rect x={r * 0.8} y={r * 0.06} width={r * 0.12} height={r * 0.14} fill="#d9a93a" stroke="#7a5a12" strokeWidth={5} />
      </g>
      <g transform={`translate(${-r * 0.2} ${-r * 0.05}) rotate(80)`}>
        <rect x={0} y={-r * 0.08} width={r * 0.8} height={r * 0.16} rx={r * 0.06} fill="#b9bcc6" stroke="#5c606b" strokeWidth={5} />
        <rect x={r * 0.55} y={-r * 0.26} width={r * 0.12} height={r * 0.2} fill="#b9bcc6" stroke="#5c606b" strokeWidth={5} />
      </g>
    </>
  );
}

/** One thing, centred on the origin of whatever group it is put in. */
export function ThingArt({ kind }: { kind: KindId }) {
  const r = kindOf(kind).r;
  switch (kind) {
    case 'a':
      return <Mug r={r} />;
    case 'b':
      return <Glasses r={r} />;
    case 'c':
      return <Plant r={r} />;
    case 'd':
      return <Vase r={r} />;
    default:
      return <Keys r={r} />;
  }
}

/** A thing on its own, for the help screen and the setup list. */
export function ThingIcon({ kind }: { kind: KindId }) {
  const r = kindOf(kind).r + 14;
  return (
    <svg viewBox={`${-r} ${-r} ${r * 2} ${r * 2}`} aria-hidden="true" focusable="false">
      <ThingArt kind={kind} />
    </svg>
  );
}
