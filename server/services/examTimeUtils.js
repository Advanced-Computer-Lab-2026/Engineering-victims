/**
 * Canonical YYYY-MM-DD and HH:mm helpers for exam scheduling.
 *
 * Keeping exam dates as ISO date strings avoids UTC/local midnight shifts
 * when comparing or grouping exams across server and browser time zones.
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const isValidIsoDate = (value) => {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const isValidTime = (value) => typeof value === 'string' && TIME_RE.test(value);

const toMinutes = (time) => {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
};

const fromMinutes = (totalMinutes) => {
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
};

const addDaysIso = (isoDate, days) => {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const listDatesInRange = (startIso, endIso) => {
  const dates = [];
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso) || startIso > endIso) return dates;
  let cursor = startIso;
  // Guard against unbounded loops even on malformed historical inputs.
  for (let i = 0; i < 366 && cursor <= endIso; i += 1) {
    dates.push(cursor);
    cursor = addDaysIso(cursor, 1);
  }
  return dates;
};

const dayOfWeekIso = (isoDate) => {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()];
};

/**
 * Overlap check: Exam A and Exam B overlap strictly when
 * A.start < B.end && B.start < A.end on the same date.
 */
const examIntervalsOverlap = (a, b) => {
  if (!a || !b || a.examDate !== b.examDate) return false;
  return toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);
};

const overlapMinutes = (a, b) => {
  if (!examIntervalsOverlap(a, b)) return 0;
  return Math.min(toMinutes(a.endTime), toMinutes(b.endTime)) - Math.max(toMinutes(a.startTime), toMinutes(b.startTime));
};

/**
 * Gap in minutes between two non-overlapping exams on the same date.
 * Returns null if dates differ or if intervals overlap.
 */
const gapMinutesBetween = (a, b) => {
  if (!a || !b || a.examDate !== b.examDate) return null;
  if (examIntervalsOverlap(a, b)) return null;
  const aStart = toMinutes(a.startTime);
  const aEnd = toMinutes(a.endTime);
  const bStart = toMinutes(b.startTime);
  const bEnd = toMinutes(b.endTime);
  return aEnd <= bStart ? bStart - aEnd : aStart - bEnd;
};

module.exports = {
  ISO_DATE_RE,
  TIME_RE,
  isValidIsoDate,
  isValidTime,
  toMinutes,
  fromMinutes,
  addDaysIso,
  listDatesInRange,
  dayOfWeekIso,
  examIntervalsOverlap,
  overlapMinutes,
  gapMinutesBetween,
};
