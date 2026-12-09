/**
 * Small display helpers for the AI Academic Path page, kept apart from the
 * React file so they can be tested with Node's own runner.
 */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** "January 2030" as a running month number, so two finish dates can be subtracted. */
export const monthNumber = (label: string | null | undefined): number | null => {
  if (!label) return null;
  const [month, year] = label.split(' ');
  const index = MONTHS.indexOf(month);
  return index < 0 || !Number(year) ? null : Number(year) * 12 + index;
};

/** How far a route's finish is from the Fastest route's: "1 year 5 months later than Fastest". */
export const gapToFastest = (finish: string | null, fastest: string | null): string | null => {
  const here = monthNumber(finish);
  const base = monthNumber(fastest);
  if (here === null || base === null) return null;
  const diff = here - base;
  if (diff === 0) return 'Same finish as Fastest';
  const years = Math.floor(Math.abs(diff) / 12);
  const months = Math.abs(diff) % 12;
  const span = [years ? plural(years, 'year') : null, months ? plural(months, 'month') : null]
    .filter(Boolean)
    .join(' ');
  return `${span} ${diff > 0 ? 'later' : 'sooner'} than Fastest`;
};
