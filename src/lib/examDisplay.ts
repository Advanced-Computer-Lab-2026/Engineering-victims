import type { BadgeTone } from '../components/ui/Badge';
import type {
  ExamChangeRequestStatus,
  ExamConflictStatus,
  ExamConflictType,
  ExamEventStatus,
  ExamIssueStatus,
  ExamPeriodStatus,
  ExamSeverity,
} from './types';

export const conflictTypeLabel = (type: ExamConflictType): string =>
  ({
    DIRECT_OVERLAP: 'Direct overlap',
    INSUFFICIENT_GAP: 'Insufficient rest gap',
    SAME_DAY_LIMIT: 'Too many exams in one day',
  })[type];

const CONFLICT_STATUS_TONES: Record<ExamConflictStatus, BadgeTone> = {
  Open: 'rose',
  'Under Review': 'amber',
  Resolved: 'emerald',
  Overridden: 'sky',
  Outdated: 'neutral',
};

const SEVERITY_TONES: Record<ExamSeverity, BadgeTone> = {
  High: 'rose',
  Medium: 'amber',
  Low: 'neutral',
};

const PERIOD_STATUS_TONES: Record<ExamPeriodStatus, BadgeTone> = {
  Draft: 'amber',
  Published: 'emerald',
  Archived: 'neutral',
};

const EVENT_STATUS_TONES: Record<ExamEventStatus, BadgeTone> = {
  Draft: 'neutral',
  Scheduled: 'sky',
  'Needs Review': 'amber',
  Published: 'emerald',
  Cancelled: 'rose',
};

const REQUEST_STATUS_TONES: Record<ExamChangeRequestStatus, BadgeTone> = {
  Pending: 'amber',
  Approved: 'emerald',
  Rejected: 'rose',
  Cancelled: 'neutral',
};

const ISSUE_STATUS_TONES: Record<ExamIssueStatus, BadgeTone> = {
  Open: 'rose',
  'In Review': 'amber',
  Resolved: 'emerald',
  Dismissed: 'neutral',
};

export const conflictStatusTone = (status: ExamConflictStatus): BadgeTone => CONFLICT_STATUS_TONES[status];

export const severityTone = (severity: ExamSeverity): BadgeTone => SEVERITY_TONES[severity];

export const periodStatusTone = (status: ExamPeriodStatus): BadgeTone => PERIOD_STATUS_TONES[status];

export const eventStatusTone = (status: ExamEventStatus): BadgeTone => EVENT_STATUS_TONES[status];

export const requestStatusTone = (status: ExamChangeRequestStatus): BadgeTone => REQUEST_STATUS_TONES[status];

export const issueStatusTone = (status: ExamIssueStatus): BadgeTone => ISSUE_STATUS_TONES[status];

/** Exam dates are stored as calendar dates, never instants, so format in UTC. */
export const formatExamDate = (isoDate: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

export const formatExamDateShort = (isoDate: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });
};

export const formatExamTime = (startTime: string, endTime: string): string =>
  `${startTime}–${endTime}`;

export const formatExamWindow = (isoDate: string, startTime: string, endTime: string): string =>
  `${formatExamDate(isoDate)} · ${formatExamTime(startTime, endTime)}`;

export const plural = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

/** A UTC date string for tomorrow, used as a sensible default in dialogs. */
export const todayIso = (): string => new Date().toISOString().slice(0, 10);

/** "23 min", "1 h 15 min" for overlap/gap values. */
export const minutesLabel = (minutes: number | null): string => {
  if (minutes == null) return '';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
};
