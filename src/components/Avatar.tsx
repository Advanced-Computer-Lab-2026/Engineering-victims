import React from 'react';

/*
 * A flat illustrated face drawn from a hash of the name (decisions/008).
 * The hash picks every feature; the name only decides two things: a "Dr."
 * title can add glasses, and a first name on the list below picks from the
 * longer hair styles (the product owner's call, recorded in decisions/008).
 * Skin, hair and ink are illustration colours; the backdrop and shirt use theme roles.
 */
const SKIN = ['#f2d3b9', '#e4b38e', '#c98d63', '#9f6b47', '#71462c'];
const HAIR = ['#1d1716', '#3a271c', '#6a452b', '#8d8d97'];
const INK = '#1b1b24';
const BACKDROPS = [
  'fill-primary-container',
  'fill-tertiary-container',
  'fill-info-container',
  'fill-success-container',
  'fill-warning-container',
  'fill-secondary-container',
];
const SHIRTS = ['fill-primary', 'fill-tertiary', 'fill-info', 'fill-success', 'fill-warning', 'fill-secondary'];

const LONG_HAIR = 2;
const HAIR_STYLES = [
  'M12.3 16c0-6.3 3.4-9.6 7.7-9.6s7.7 3.3 7.7 9.6c-1.4-3.2-4.2-4.8-7.7-4.8s-6.3 1.6-7.7 4.8z',
  // Curls: five circles.
  'M9.9 13a3.3 3.3 0 1 0 6.6 0a3.3 3.3 0 1 0-6.6 0M12.7 9.6a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M16.3 8.4a3.7 3.7 0 1 0 7.4 0a3.7 3.7 0 1 0-7.4 0M20.3 9.6a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M23.5 13a3.3 3.3 0 1 0 6.6 0a3.3 3.3 0 1 0-6.6 0',
  'M12.2 17c0-6.8 3.5-10.4 7.8-10.4s7.8 3.6 7.8 10.4c-2.2-2.6-4.6-4.6-7.8-5.2-3.2.6-5.6 2.6-7.8 5.2z',
  // Bun.
  'M16.4 6.4a3.6 3.6 0 1 0 7.2 0a3.6 3.6 0 1 0-7.2 0M12.3 16c0-6.3 3.4-9.6 7.7-9.6s7.7 3.3 7.7 9.6c-1.6-3-4.4-4.4-7.7-4.4s-6.1 1.4-7.7 4.4z',
  'M12.6 14.6c.6-5 3.5-7.6 7.4-7.6s6.8 2.6 7.4 7.6c-2.1-1.9-4.6-2.8-7.4-2.8s-5.3.9-7.4 2.8z',
];

/** Hair styles per look: short, curls and crop; or long and bun. */
const SHORT_STYLES = [0, 1, 4];
const LONG_STYLES = [LONG_HAIR, 3];
/** Women's first names in the demo data, plus common ones, so new accounts look right too. */
const WOMEN = new Set(
  ('amira aya dina esraa farida habiba hana heba hind jana laila lina malak mariam meriam menna mona nada ' +
    'nadine noha nour rana rania reem salma sara shahd yasmin').split(' ')
);
const firstName = (name: string) => name.replace(/^(dr|prof)\.?\s+/i, '').split(/\s+/)[0].toLowerCase();

/** FNV-1a: the same name always gives the same face. */
const hash = (text: string) => {
  let h = 2166136261;
  for (const char of text) {
    h ^= char.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

interface AvatarProps {
  name: string;
  /** Pixels. */
  size?: number;
  className?: string;
}

/** Decorative: place it beside the visible name, or inside a control labelled with the name. */
const Avatar: React.FC<AvatarProps> = ({ name, size = 32, className = '' }) => {
  const h = hash(name);
  const skin = SKIN[(h >>> 3) % SKIN.length];
  const hair = HAIR[(h >>> 6) % HAIR.length];
  const styles = WOMEN.has(firstName(name)) ? LONG_STYLES : SHORT_STYLES;
  const style = styles[(h >>> 9) % styles.length];
  const glasses = /^dr\b/i.test(name) && (h >>> 15) % 2 === 0;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden
      className={`shrink-0 overflow-hidden rounded-full ${className}`}
    >
      <rect width="40" height="40" className={BACKDROPS[h % BACKDROPS.length]} />
      {style === LONG_HAIR && <rect x="11.2" y="11" width="17.6" height="19" rx="7" fill={hair} />}
      <path d="M5 41c0-8.5 6.5-13.5 15-13.5S35 32.5 35 41z" className={SHIRTS[(h >>> 12) % SHIRTS.length]} />
      <rect x="17" y="21" width="6" height="8" rx="2" fill={skin} />
      <ellipse cx="20" cy="17.2" rx="7.4" ry="8.4" fill={skin} />
      <path d={HAIR_STYLES[style]} fill={hair} />
      <circle cx="17.1" cy="17.8" r=".95" fill={INK} />
      <circle cx="22.9" cy="17.8" r=".95" fill={INK} />
      <path d="M18.2 21.4q1.8 1.3 3.6 0" stroke={INK} strokeWidth=".9" fill="none" strokeLinecap="round" />
      {glasses && (
        <g fill="none" stroke={INK} strokeWidth=".8">
          <circle cx="17.1" cy="17.8" r="2.1" />
          <circle cx="22.9" cy="17.8" r="2.1" />
          <path d="M19.2 17.8h1.6" />
        </g>
      )}
    </svg>
  );
};

/** Overlapping faces with a "+N" overflow. Decorative: the count or names it stands for are always written next to it. */
export const AvatarStack: React.FC<{ names: string[]; size?: number; max?: number }> = ({ names, size = 24, max = 4 }) => (
  <span className="flex items-center" aria-hidden>
    {names.slice(0, max).map((name, index) => (
      <Avatar
        key={`${name}-${index}`}
        name={name}
        size={size}
        className={`ring-2 ring-surface-container-low ${index ? '-ml-2' : ''}`}
      />
    ))}
    {names.length > max && (
      <span
        style={{ width: size, height: size }}
        className="-ml-2 flex items-center justify-center rounded-full bg-surface-container-highest text-caption font-semibold text-on-surface-variant ring-2 ring-surface-container-low"
      >
        +{names.length - max}
      </span>
    )}
  </span>
);

export default Avatar;
