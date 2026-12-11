/**
 * Pure verification rules (spec §3 step 6, §8). Nothing here touches the
 * database, so every rule is unit-tested directly and the controllers only
 * load data and persist the outcome.
 */
const { httpError } = require('./internshipWorkflow');

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const REGISTRATION_TYPES = ['Offer letter', 'Internship agreement'];
const COMPLETION_TYPES = ['Completion letter', 'Evaluation form'];

/** 'YYYY-MM-DD' -> Date at UTC midnight, or null when it is not a real date. */
const parseDateOnly = (value) => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  if (typeof value !== 'string' || !DATE_RE.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
};

const isoDate = (date) => new Date(date).toISOString().slice(0, 10);

/** Today in Cairo, as a UTC-midnight Date, so "future" means the student's own calendar. */
const todayInCairo = (now = new Date()) =>
  parseDateOnly(new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now));

const parseTime = (value) => {
  const match = typeof value === 'string' ? TIME_RE.exec(value) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

const daysBetweenInclusive = (start, end) => Math.floor((new Date(end) - new Date(start)) / DAY_MS) + 1;

/** Days in the period on which hours may count under the policy. */
const countableDays = (start, end, policy) => {
  const holidays = new Set(policy.countHolidays ? [] : policy.holidays || []);
  const weekend = new Set(policy.countWeekends ? [] : policy.weekendDays || []);
  let days = 0;
  for (let t = new Date(start).getTime(); t <= new Date(end).getTime(); t += DAY_MS) {
    const day = new Date(t);
    if (!weekend.has(day.getUTCDay()) && !holidays.has(isoDate(day))) days += 1;
  }
  return days;
};

/**
 * Server-side duration (spec §8): end − start − break, never a client total.
 * Overnight shifts are not accepted; split them across two dated entries.
 */
const computeMinutes = ({ startTime, endTime, breakMinutes = 0 }) => {
  const start = parseTime(startTime);
  const end = parseTime(endTime);
  if (start === null || end === null) throw httpError(400, 'Enter start and end times as HH:MM, for example 09:00.');
  const pause = Number(breakMinutes);
  if (!Number.isInteger(pause) || pause < 0) throw httpError(400, 'Break minutes must be a whole number of 0 or more.');
  if (end <= start) throw httpError(400, 'The end time must be after the start time. Log an overnight shift as two entries.');
  const minutes = end - start - pause;
  if (minutes <= 0) throw httpError(400, 'The break is as long as the shift, so this entry has no working time.');
  return { start, end, minutes };
};

const overlaps = (a, b) => a.start < b.end && b.start < a.end;

/**
 * Validates one hour entry against the internship period, the policy and the
 * student's other entries, and returns what to store. Throws a 400 with a
 * specific message for every impossible entry (spec §8, §9).
 *
 * `sameDayLogs` are the student's other non-rejected entries on that date,
 * across every internship, so two placements can never claim the same hour.
 */
const validateHourEntry = ({ entry, internship, policy, sameDayLogs = [], today = todayInCairo() }) => {
  const workDate = parseDateOnly(entry.workDate);
  if (!workDate) throw httpError(400, 'Choose the date you worked.');
  const { start, end, minutes } = computeMinutes(entry);

  if (workDate < parseDateOnly(internship.startDate) || workDate > parseDateOnly(internship.endDate)) {
    throw httpError(400, `${isoDate(workDate)} is outside the approved internship period (${isoDate(internship.startDate)} to ${isoDate(internship.endDate)}).`);
  }
  if (workDate > today) throw httpError(400, 'You can only log hours for days that have already happened.');

  const weekday = workDate.getUTCDay();
  if (!policy.countWeekends && (policy.weekendDays || []).includes(weekday)) {
    throw httpError(400, `${WEEKDAY_NAMES[weekday]} is a weekend day, and university policy does not count weekend hours.`);
  }
  if (!policy.countHolidays && (policy.holidays || []).includes(isoDate(workDate))) {
    throw httpError(400, `${isoDate(workDate)} is a university holiday, and policy does not count holiday hours.`);
  }
  const workMode = entry.workMode === 'Remote' ? 'Remote' : 'On-site';
  if (workMode === 'Remote' && !policy.countRemoteWork) {
    throw httpError(400, 'University policy does not count remote work hours.');
  }

  let dayMinutes = minutes;
  for (const other of sameDayLogs) {
    const range = { start: parseTime(other.startTime), end: parseTime(other.endTime) };
    if (overlaps({ start, end }, range)) {
      throw httpError(400, `This entry overlaps your ${other.startTime}–${other.endTime} entry on ${isoDate(workDate)}.`);
    }
    dayMinutes += other.minutes;
  }
  if (dayMinutes > policy.maxHoursPerDay * 60) {
    throw httpError(400, `That brings ${isoDate(workDate)} to ${formatHours(dayMinutes)} hours; policy counts at most ${policy.maxHoursPerDay} hours a day.`);
  }

  return { workDate, minutes, workMode };
};

const formatHours = (minutes) => {
  const hours = Math.round((minutes / 60) * 100) / 100;
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(2).replace(/0$/, '');
};

const toHours = (minutes) => Math.round((minutes / 60) * 100) / 100;

/** Verified hours come only from advisor-approved entries (spec §8). */
const summarizeHours = (logs, policy, internship) => {
  const sum = (status) => logs.filter((log) => log.status === status).reduce((total, log) => total + log.minutes, 0);
  const approvedMinutes = sum('Approved');
  const pendingMinutes = sum('Submitted');
  const target = Math.max(policy.minimumHours, 0);
  return {
    approvedHours: toHours(approvedMinutes),
    pendingHours: toHours(pendingMinutes),
    rejectedHours: toHours(sum('Rejected')),
    minimumHours: policy.minimumHours,
    expectedHours: internship.expectedHours,
    pendingLogs: logs.filter((log) => log.status === 'Submitted').length,
    progressPercent: target ? Math.min(100, Math.round((approvedMinutes / 60 / target) * 100)) : 0,
  };
};

/**
 * A periodic report is due for every full reporting interval except the last,
 * which the final report covers. A 90-day placement with a 30-day interval
 * needs two periodic reports and one final report.
 */
const expectedPeriodicReports = (internship, policy) =>
  Math.max(0, Math.ceil(daysBetweenInclusive(internship.startDate, internship.endDate) / policy.reportIntervalDays) - 1);

/** Interval windows whose due date has passed with no submitted periodic report covering them. */
const missingReportWindows = (internship, reports, policy, today) => {
  const start = parseDateOnly(internship.startDate);
  const periodic = reports.filter((r) => r.kind === 'Periodic' && r.status !== 'Draft');
  const windows = [];
  const count = expectedPeriodicReports(internship, policy);
  for (let i = 0; i < count; i += 1) {
    const windowStart = new Date(start.getTime() + i * policy.reportIntervalDays * DAY_MS);
    const windowEnd = new Date(windowStart.getTime() + (policy.reportIntervalDays - 1) * DAY_MS);
    // A week's grace after the window closes before the report counts as missing.
    if (today.getTime() <= windowEnd.getTime() + 7 * DAY_MS) continue;
    const covered = periodic.some((r) => parseDateOnly(r.periodStart) <= windowEnd && parseDateOnly(r.periodEnd) >= windowStart);
    if (!covered) windows.push({ start: isoDate(windowStart), end: isoDate(windowEnd) });
  }
  return windows;
};

/** Warnings for staff and the student (spec §3 step 6). Only meaningful once tracking began. */
const computeFlags = ({ internship, logs, reports, policy, today = todayInCairo() }) => {
  const flags = [];
  const tracking = ['Active', 'On Hold', 'Final Review'].includes(internship.status);

  const capacity = countableDays(internship.startDate, internship.endDate, policy) * policy.maxHoursPerDay;
  if (internship.expectedHours > capacity) {
    flags.push({ code: 'inconsistent-dates', severity: 'warning',
      message: `Expected hours (${internship.expectedHours}) exceed what the period allows under policy (${capacity} hours at ${policy.maxHoursPerDay} a day on countable days).` });
  }
  if (internship.expectedHours < policy.minimumHours) {
    flags.push({ code: 'below-minimum', severity: 'warning',
      message: `Expected hours (${internship.expectedHours}) are below the ${policy.minimumHours}-hour minimum.` });
  }
  if (!tracking) return flags;

  const outside = logs.filter((log) => log.status !== 'Rejected'
    && (parseDateOnly(log.workDate) < parseDateOnly(internship.startDate) || parseDateOnly(log.workDate) > parseDateOnly(internship.endDate)));
  if (outside.length) {
    flags.push({ code: 'inconsistent-dates', severity: 'error', message: `${outside.length} hour entr${outside.length === 1 ? 'y falls' : 'ies fall'} outside the approved period.` });
  }

  for (const window of missingReportWindows(internship, reports, policy, today)) {
    flags.push({ code: 'missing-report', severity: 'warning', message: `No progress report covers ${window.start} to ${window.end}.` });
  }

  const approved = logs.filter((l) => l.status === 'Approved').reduce((t, l) => t + l.minutes, 0) / 60;
  const pending = logs.filter((l) => l.status === 'Submitted').reduce((t, l) => t + l.minutes, 0) / 60;
  const end = parseDateOnly(internship.endDate);
  const remainingDays = today < end ? countableDays(new Date(today.getTime() + DAY_MS), end, policy) : 0;
  const reachable = approved + pending + remainingDays * policy.maxHoursPerDay;
  if (approved < policy.minimumHours && (today >= end || reachable < policy.minimumHours)) {
    flags.push({ code: 'insufficient-hours', severity: 'error',
      message: today >= end
        ? `Only ${toHours(approved * 60)} of the ${policy.minimumHours} required hours are verified.`
        : `Even at the daily maximum, the remaining days cannot reach ${policy.minimumHours} hours.` });
  }

  const stale = logs.filter((l) => l.status === 'Submitted' && today - new Date(l.createdAt || today) > 7 * DAY_MS);
  if (stale.length) {
    flags.push({ code: 'review-overdue', severity: 'info', message: `${stale.length} hour entr${stale.length === 1 ? 'y has' : 'ies have'} waited more than a week for advisor review.` });
  }
  return flags;
};

const hasDocument = (documents, types, statuses) =>
  documents.some((doc) => types.includes(doc.documentType) && statuses.includes(doc.reviewStatus));

/** Eligibility checks the Coordinator sees before approving tracking (FR-03). */
const eligibilityChecks = ({ internship, documents, policy }) => [
  { key: 'dates', label: 'Valid internship period', met: parseDateOnly(internship.endDate) > parseDateOnly(internship.startDate),
    detail: `${isoDate(internship.startDate)} to ${isoDate(internship.endDate)}` },
  { key: 'hours', label: `Plans at least ${policy.minimumHours} hours`, met: internship.expectedHours >= policy.minimumHours,
    detail: `${internship.expectedHours} expected hours` },
  { key: 'registration-document', label: 'Offer letter or internship agreement uploaded',
    met: hasDocument(documents, REGISTRATION_TYPES, ['Pending', 'Accepted']),
    detail: hasDocument(documents, REGISTRATION_TYPES, ['Accepted']) ? 'Accepted' : 'Awaiting review' },
  { key: 'contact', label: 'Company contact recorded', met: Boolean(internship.companyContact?.name && internship.companyContact?.email),
    detail: internship.companyContact?.email || 'Missing' },
];

/**
 * What must be true before a Coordinator can mark the internship Completed
 * (spec §9): required hours, reports, the advisor recommendation and documents.
 */
const completionChecks = ({ internship, logs, reports, documents, policy }) => {
  const approvedHours = toHours(logs.filter((l) => l.status === 'Approved').reduce((t, l) => t + l.minutes, 0));
  const pendingLogs = logs.filter((l) => l.status === 'Submitted').length;
  const periodicApproved = reports.filter((r) => r.kind === 'Periodic' && r.status === 'Approved').length;
  const periodicNeeded = expectedPeriodicReports(internship, policy);
  const finalReport = reports.find((r) => r.kind === 'Final' && r.status !== 'Draft');
  const recommendation = internship.advisorRecommendation?.recommendation;
  return [
    { key: 'hours', label: `At least ${policy.minimumHours} verified hours`, met: approvedHours >= policy.minimumHours,
      detail: `${approvedHours} hours approved by the advisor` },
    { key: 'pending-hours', label: 'No hour entries awaiting review', met: pendingLogs === 0,
      detail: pendingLogs ? `${pendingLogs} awaiting the advisor` : 'All reviewed' },
    { key: 'periodic-reports', label: `${periodicNeeded} periodic report${periodicNeeded === 1 ? '' : 's'} approved`,
      met: periodicApproved >= periodicNeeded, detail: `${periodicApproved} approved` },
    { key: 'final-report', label: 'Final report approved by the advisor', met: finalReport?.status === 'Approved',
      detail: finalReport ? finalReport.status : 'Not submitted' },
    { key: 'registration-document', label: 'Offer letter or agreement accepted',
      met: hasDocument(documents, REGISTRATION_TYPES, ['Accepted']), detail: hasDocument(documents, REGISTRATION_TYPES, ['Accepted']) ? 'Accepted' : 'Not accepted yet' },
    { key: 'completion-document', label: 'Completion letter or evaluation form accepted',
      met: hasDocument(documents, COMPLETION_TYPES, ['Accepted']),
      detail: hasDocument(documents, COMPLETION_TYPES, ['Accepted']) ? 'Accepted'
        : hasDocument(documents, COMPLETION_TYPES, ['Pending']) ? 'Uploaded, awaiting review' : 'Not uploaded' },
    { key: 'recommendation', label: 'Advisor recommendation recorded', met: Boolean(recommendation),
      detail: recommendation || 'Waiting for the advisor' },
  ];
};

module.exports = {
  DAY_MS,
  REGISTRATION_TYPES,
  COMPLETION_TYPES,
  parseDateOnly,
  isoDate,
  todayInCairo,
  parseTime,
  daysBetweenInclusive,
  countableDays,
  computeMinutes,
  validateHourEntry,
  summarizeHours,
  expectedPeriodicReports,
  missingReportWindows,
  computeFlags,
  eligibilityChecks,
  completionChecks,
  hasDocument,
  toHours,
};
