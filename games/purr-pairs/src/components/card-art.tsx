/**
 * The card pictures and the card back, as inline SVG (no image assets). Each
 * picture is a different shape AND a different colour, so no two can be told
 * apart by colour alone. Faces are cream in both themes (see tokens.css).
 */
import type { ReactNode } from 'react';

const ART: Record<string, ReactNode> = {
  // Fish
  a: (
    <g>
      <path d="M6 20c5-8 15-9 23-1-8 8-18 7-23 1z" fill="#e07a2e" />
      <path d="M28 19l8-6v14z" fill="#e07a2e" />
      <circle cx="12" cy="18.5" r="1.8" fill="#2b2720" />
      <path d="M17 15c2 3 2 6 0 9" stroke="#a8501a" strokeWidth="1.5" fill="none" />
    </g>
  ),
  // Ball of yarn
  b: (
    <g>
      <circle cx="19" cy="20" r="12" fill="#e26d9a" />
      <path d="M9 14c7 2 14 9 16 17M8 21c8-1 16 4 19 9M14 9c5 4 11 12 13 20M24 9c-6 3-12 11-14 19" stroke="#a83c68" strokeWidth="1.4" fill="none" />
      <path d="M30 26c4 2 5 6 3 8" stroke="#e26d9a" strokeWidth="2" fill="none" strokeLinecap="round" />
    </g>
  ),
  // Mouse
  c: (
    <g>
      <path d="M7 27c0-9 8-14 17-11 5 2 8 6 8 11z" fill="#8f939c" />
      <circle cx="13" cy="15" r="4.5" fill="#8f939c" />
      <circle cx="13" cy="15" r="2.5" fill="#f0a9b4" />
      <circle cx="9.5" cy="22" r="1.4" fill="#2b2720" />
      <circle cx="7" cy="26" r="1.3" fill="#e57d93" />
      <path d="M32 27c4 0 5 4 2 6" stroke="#8f939c" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </g>
  ),
  // Bell
  d: (
    <g>
      <path d="M10 27c2-3 2-6 2-10a8 8 0 0116 0c0 4 0 7 2 10z" fill="#e0b22e" />
      <rect x="8" y="26" width="24" height="3.5" rx="1.75" fill="#b8881a" />
      <circle cx="20" cy="32" r="2.6" fill="#b8881a" />
      <circle cx="20" cy="8" r="2" fill="none" stroke="#b8881a" strokeWidth="1.6" />
      <path d="M15 14c1-2 2-3 4-3.5" stroke="#fff2c2" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </g>
  ),
  // Paw print
  e: (
    <g fill="#7a4a2a">
      <ellipse cx="20" cy="25" rx="7.5" ry="6.5" />
      <ellipse cx="10.5" cy="17" rx="3" ry="3.8" />
      <ellipse cx="16" cy="11" rx="3" ry="3.8" />
      <ellipse cx="24" cy="11" rx="3" ry="3.8" />
      <ellipse cx="29.5" cy="17" rx="3" ry="3.8" />
    </g>
  ),
  // Bowl of milk
  f: (
    <g>
      <ellipse cx="20" cy="19" rx="13" ry="3.5" fill="#ffffff" stroke="#3a78b8" strokeWidth="1.4" />
      <path d="M7 19c0 8 6 12 13 12s13-4 13-12" fill="#3a78b8" />
      <path d="M12 25h16" stroke="#9cc3ea" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M26 13c0-2 1.5-3 1.5-4.5" stroke="#3a78b8" strokeWidth="1.2" fill="none" strokeLinecap="round" />
    </g>
  ),
  // Feather
  g: (
    <g>
      <path d="M30 6C18 8 10 18 11 30c10-1 19-10 19-24z" fill="#2f9c8f" />
      <path d="M30 6L8 34" stroke="#1d6158" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M16 20l5 1M19 15l5 1M14 25l5 0" stroke="#bfe6df" strokeWidth="1.1" strokeLinecap="round" />
    </g>
  ),
  // Cardboard box
  h: (
    <g>
      <path d="M7 16h26v16H7z" fill="#c9965a" />
      <path d="M7 16l-3-6 14 2 2 4zM33 16l3-6-14 2-2 4z" fill="#ddb27a" />
      <path d="M20 16v16" stroke="#9a6a32" strokeWidth="1.4" />
      <path d="M12 24h5" stroke="#9a6a32" strokeWidth="1.4" strokeLinecap="round" />
    </g>
  ),
  // Catnip
  i: (
    <g>
      <path d="M20 34V14" stroke="#3f7d2c" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M20 24c-8 1-12-3-12-9 7-1 11 3 12 9zM20 20c8 0 12-5 11-11-7 0-11 4-11 11z" fill="#5aa83e" />
      <path d="M20 14c-3-2-3-6 0-9 3 3 3 7 0 9z" fill="#8fd06a" />
    </g>
  ),
  // Fish bone
  j: (
    <g stroke="#4e5d6c" strokeWidth="1.8" strokeLinecap="round" fill="none">
      <path d="M8 20h22" />
      <path d="M13 14v12M18 13v14M23 14v12" />
      <path d="M30 20l6-5v10z" fill="#4e5d6c" />
      <circle cx="7" cy="20" r="3" fill="#4e5d6c" />
    </g>
  ),
  // Bird
  k: (
    <g>
      <ellipse cx="19" cy="22" rx="11" ry="8" fill="#4aa3d8" />
      <circle cx="27" cy="15" r="5.5" fill="#4aa3d8" />
      <path d="M32 15l5 1.5-5 1.5z" fill="#e0a12e" />
      <circle cx="28.5" cy="14" r="1.2" fill="#2b2720" />
      <path d="M8 20l-4-5 7 2z" fill="#2e7db0" />
      <path d="M14 21c3 4 8 4 10 1" stroke="#2e7db0" strokeWidth="1.6" fill="none" />
    </g>
  ),
  // Butterfly
  l: (
    <g>
      <path d="M20 19C15 8 6 9 7 16c1 5 7 5 13 3zM20 19c5-11 14-10 13-3-1 5-7 5-13 3z" fill="#8a52c6" />
      <path d="M20 21c-6 1-10 5-8 9 2 3 6 0 8-9zM20 21c6 1 10 5 8 9-2 3-6 0-8-9z" fill="#b48ae0" />
      <path d="M20 12v19" stroke="#3a2450" strokeWidth="2" strokeLinecap="round" />
      <path d="M20 12l-3-4M20 12l3-4" stroke="#3a2450" strokeWidth="1.2" strokeLinecap="round" />
    </g>
  ),
  // Moon
  m: (
    <g>
      <path d="M26 6a14 14 0 100 28A11 11 0 0126 6z" fill="#e8c547" />
      <circle cx="16" cy="16" r="1.6" fill="#c9a52c" />
      <circle cx="14" cy="25" r="2.2" fill="#c9a52c" />
      <path d="M30 10l1 2 2 .5-2 .8-1 2-.8-2-2-.8 2-.5z" fill="#e8c547" />
    </g>
  ),
  // Heart
  n: (
    <path d="M20 33C9 25 5 19 6 13c1-5 8-7 14 0 6-7 13-5 14 0 1 6-3 12-14 20z" fill="#d23a3a" />
  ),
  // Star
  o: (
    <path
      d="M20 5l4.4 9.4 10.2 1.2-7.6 7 2 10.1L20 27.6l-9 5.1 2-10.1-7.6-7 10.2-1.2z"
      fill="#f09a1c"
      stroke="#b86a0c"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
  ),
  // Cushion
  p: (
    <g>
      <path d="M8 12c6 2 18 2 24 0 2 6 2 12 0 18-6-2-18-2-24 0-2-6-2-12 0-18z" fill="#6b5bd6" />
      <circle cx="20" cy="21" r="2" fill="#3d2f9a" />
      <path d="M8 12l-3-3M32 12l3-3M8 30l-3 3M32 30l3 3" stroke="#3d2f9a" strokeWidth="1.8" strokeLinecap="round" />
    </g>
  ),
  // Collar with a tag
  q: (
    <g>
      <ellipse cx="20" cy="15" rx="13" ry="6" fill="none" stroke="#c23b7a" strokeWidth="4" />
      <circle cx="20" cy="28" r="5.5" fill="#3a9e5c" />
      <path d="M20 21v1.5" stroke="#9aa0a6" strokeWidth="2" />
      <circle cx="20" cy="28" r="2" fill="#c8f0d4" />
    </g>
  ),
  // Cat face
  r: (
    <g>
      <path d="M8 13l3-8 7 6h4l7-6 3 8c2 4 2 9 0 13-3 6-8 8-12 8s-9-2-12-8c-2-4-2-9 0-13z" fill="#3b3c48" />
      <ellipse cx="14.5" cy="19" rx="2.2" ry="2.8" fill="#e3c64a" />
      <ellipse cx="25.5" cy="19" rx="2.2" ry="2.8" fill="#e3c64a" />
      <path d="M18.5 25h3l-1.5 2z" fill="#f0a9b4" />
      <path d="M6 24l8 1M6 28l8-1M34 24l-8 1M34 28l-8-1" stroke="#9aa0a6" strokeWidth="0.9" strokeLinecap="round" />
    </g>
  ),
};

/** A card picture, 40 × 40 units. */
export function Picture({ id }: { id: string }) {
  return (
    <svg className="pic" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      {ART[id] ?? null}
    </svg>
  );
}

/** The back of a card: a ginger tabby coat with a paw print. */
export function CardBack() {
  return (
    <svg className="back" viewBox="0 0 40 56" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <rect width="40" height="56" fill="var(--card-back)" />
      <g stroke="var(--card-back-stripe)" strokeWidth="3" strokeLinecap="round" fill="none">
        <path d="M-2 8c8 3 12-2 20 1M22 6c8 3 12-2 20 1M-2 48c8 3 12-2 20 1M22 46c8 3 12-2 20 1" />
      </g>
      <g fill="var(--card-back-paw)">
        <ellipse cx="20" cy="31" rx="5.5" ry="4.8" />
        <ellipse cx="13" cy="25" rx="2.2" ry="2.8" />
        <ellipse cx="17.3" cy="20.6" rx="2.2" ry="2.8" />
        <ellipse cx="22.7" cy="20.6" rx="2.2" ry="2.8" />
        <ellipse cx="27" cy="25" rx="2.2" ry="2.8" />
      </g>
    </svg>
  );
}
