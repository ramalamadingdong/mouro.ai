/**
 * The computer cats' faces: inline SVG in each cat's colouring, the same cats
 * as the other games. No external images, no emoji.
 */
import { CAT_UID_PREFIX } from '@/ai';
import './avatar.css';

interface Coat {
  fur: string;
  /** Inner ear and nose. */
  pink: string;
  eye: string;
}

const COATS: Record<string, Coat> = {
  shadow: { fur: '#26242b', pink: '#8a5a66', eye: '#e3c64a' },
  marmalade: { fur: '#e2913f', pink: '#f3b6a6', eye: '#5f8f3a' },
  tiger: { fur: '#8f9299', pink: '#e7a9a3', eye: '#d9a53a' },
};

/** Markings drawn over the base head, under the face. All clipped to the head. */
function Markings({ id }: { id: string }) {
  switch (id) {
    case 'marmalade':
      // Tabby "M" and cheek stripes, a shade darker than the coat.
      return (
        <g stroke="#b4662a" strokeWidth="2.6" strokeLinecap="round" fill="none">
          <path d="M26 20v7M32 18v9M38 20v7" />
          <path d="M11 34l7 2M11 41l7-1M53 34l-7 2M53 41l-7-1" />
        </g>
      );
    case 'tiger':
      return (
        <g stroke="#565a62" strokeWidth="2.6" strokeLinecap="round" fill="none">
          <path d="M26 20v7M32 18v9M38 20v7" />
          <path d="M11 33l7 2M11 40l7-1M53 33l-7 2M53 40l-7-1" />
        </g>
      );
    default:
      return null;
  }
}

function CatFace({ id }: { id: string }) {
  const coat = COATS[id] ?? COATS.tiger;
  const clip = `cat-head-${id}`;
  return (
    <svg className="avatar__art" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={clip}>
          <ellipse cx="32" cy="38" rx="24" ry="20" />
        </clipPath>
      </defs>
      <path fill={coat.fur} d="M9 30 12 6l17 13z" />
      <path fill={coat.fur} d="M55 30 52 6 35 19z" />
      <path fill={coat.pink} d="M14.5 22 16 11.500l8 9z" />
      <path fill={coat.pink} d="M49.5 22 48 11.500l-8 9z" />
      <ellipse cx="32" cy="38" rx="24" ry="20" fill={coat.fur} />
      <g clipPath={`url(#${clip})`}>
        <Markings id={id} />
      </g>
      {/* Eyes: coloured iris, slit pupil, a catch-light. */}
      <ellipse cx="22.5" cy="36" rx="4.8" ry="5.4" fill={coat.eye} />
      <ellipse cx="41.5" cy="36" rx="4.8" ry="5.4" fill={coat.eye} />
      <ellipse cx="22.5" cy="36" rx="1.7" ry="4.4" fill="#141216" />
      <ellipse cx="41.5" cy="36" rx="1.7" ry="4.4" fill="#141216" />
      <circle cx="24" cy="34" r="1.1" fill="#fff" />
      <circle cx="43" cy="34" r="1.1" fill="#fff" />
      <path fill={coat.pink} d="M29 43.500h6l-3 3.600z" />
      <path
        d="M32 47v2.500m0 0c-1.5 2-4 2-5.5.5m5.5-.5c1.5 2 4 2 5.5.5"
        stroke={id === 'shadow' ? '#6d6875' : '#3a2b25'}
        strokeWidth="1.3"
        strokeLinecap="round"
        fill="none"
      />
      <g stroke={id === 'shadow' ? '#8d8894' : '#fff8'} strokeWidth="0.9" strokeLinecap="round">
        <path d="M20 46 8 44M20 48.5 9 50M44 46l12-2M44 48.5 55 50" />
      </g>
    </svg>
  );
}

/** The face for a cat's uid (`cat-<id>`). */
export function Avatar({ uid }: { uid: string }) {
  return (
    <span className="avatar">
      <CatFace id={uid.slice(CAT_UID_PREFIX.length)} />
    </span>
  );
}
