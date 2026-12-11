import { apiFetch } from './api';
import type {
  AdvisorExamOverview,
  ExamAuditEvent,
  ExamChangeRequest,
  ExamConflict,
  ExamConflictGroup,
  ExamEvent,
  ExamIssue,
  ExamIssueType,
  ExamMeta,
  ExamOperationalWarning,
  ExamPeerConflictResponse,
  ExamPeriod,
  ExamPolicy,
  ExamRoom,
  ExamSchedulesResponse,
  ExamSuggestion,
  ExamSharesResponse,
  StudentExamTimetableResponse,
} from './types';

/** The server is the source of truth; this is only the empty-state order. */
export const EXAM_ISSUE_TYPES: ExamIssueType[] = [
  'Missing Exam',
  'Incorrect Enrollment',
  'Wrong Time or Room',
  'Unreported Conflict',
  'Other',
];

export const EXAM_CONFLICT_TYPE_LABELS: Record<string, string> = {
  DIRECT_OVERLAP: 'Direct overlap',
  INSUFFICIENT_GAP: 'Insufficient rest gap',
  SAME_DAY_LIMIT: 'Too many exams in one day',
};

export const EXAM_ACTION_LABELS: Record<string, string> = {
  PERIOD_CREATED: 'Exam period created',
  PERIOD_UPDATED: 'Exam period updated',
  POLICY_UPDATED: 'Conflict policy updated',
  CONFLICT_SCAN_RUN: 'Conflict scan run',
  SCHEDULE_PUBLISHED: 'Timetable published',
  EXAM_CREATED: 'Exam added',
  EXAM_UPDATED: 'Exam changed',
  EXAM_CANCELLED: 'Exam cancelled',
  EXAMS_IMPORTED: 'Exams imported',
  SUGGESTIONS_GENERATED: 'Alternative slots suggested',
  CHANGE_REQUEST_CREATED: 'Change request submitted',
  CHANGE_REQUEST_APPROVED: 'Change request approved',
  CHANGE_REQUEST_REJECTED: 'Change request rejected',
  CONFLICT_OVERRIDDEN: 'Conflict overridden',
  ISSUE_REPORTED: 'Student issue reported',
  ISSUE_UPDATED: 'Student issue updated',
};

// ------------------------------- Coordinator -------------------------------

export const fetchExamMeta = (): Promise<ExamMeta> => apiFetch('/api/exam-periods/meta');

export const fetchExamPeriods = (): Promise<{ periods: ExamPeriod[] }> =>
  apiFetch('/api/exam-periods');

export const createExamPeriod = (input: {
  name: string;
  termId: string;
  examType: string;
  startDate: string;
  endDate: string;
  policy?: Partial<ExamPolicy>;
}): Promise<{ period: ExamPeriod }> =>
  apiFetch('/api/exam-periods', { method: 'POST', body: JSON.stringify(input) });

export const updateExamPeriod = (
  periodId: string,
  input: Partial<Pick<ExamPeriod, 'name' | 'examType' | 'startDate' | 'endDate'>>
): Promise<{ period: ExamPeriod }> =>
  apiFetch(`/api/exam-periods/${periodId}`, { method: 'PATCH', body: JSON.stringify(input) });

export const updateExamPolicy = (
  periodId: string,
  policy: Partial<ExamPolicy>
): Promise<{ period: ExamPeriod }> =>
  apiFetch(`/api/exam-periods/${periodId}/policy`, {
    method: 'PATCH',
    body: JSON.stringify(policy),
  });

export const runExamConflictScan = (
  periodId: string,
  notify = true
): Promise<{
  period: ExamPeriod;
  summary: ExamPeriod['lastScanSummary'];
  operationalWarnings: ExamOperationalWarning[];
  newlyDetectedCount: number;
}> =>
  apiFetch(`/api/exam-periods/${periodId}/conflict-scan`, {
    method: 'POST',
    body: JSON.stringify({ notify }),
  });

export const publishExamPeriod = (
  periodId: string,
  changeSummary: string
): Promise<{
  period: ExamPeriod;
  version: {
    id: string;
    versionNumber: number;
    publishedAt: string;
    changeSummary: string;
    openOverridesCount: number;
    eventsCount: number;
  };
}> =>
  apiFetch(`/api/exam-periods/${periodId}/publish`, {
    method: 'POST',
    body: JSON.stringify({ changeSummary }),
  });

export const fetchExamVersions = (
  periodId: string
): Promise<{ versions: ExamSchedulesResponse['versions'] }> =>
  apiFetch(`/api/exam-periods/${periodId}/versions`);

export const fetchExamEvents = (periodId: string): Promise<{ events: ExamEvent[] }> =>
  apiFetch(`/api/exams?periodId=${encodeURIComponent(periodId)}`);

export const createExamEvent = (input: {
  periodId: string;
  courseId: string;
  examDate: string;
  startTime: string;
  endTime: string;
  roomId?: string | null;
  roomCode?: string;
  examType: string;
  cohortFilter?: { studyGroup?: string | null; groupNumber?: number | null; semester?: number | null };
  fixedConstraints?: { lockedDate?: boolean; lockedTime?: boolean; lockedRoom?: boolean; notes?: string };
  invigilatorIds?: string[];
}): Promise<{ event: ExamEvent }> =>
  apiFetch('/api/exams', { method: 'POST', body: JSON.stringify(input) });

export const updateExamEvent = (
  examId: string,
  input: Partial<{
    examDate: string;
    startTime: string;
    endTime: string;
    roomId: string | null;
    roomCode: string;
    status: string;
    fixedConstraints: { lockedDate?: boolean; lockedTime?: boolean; lockedRoom?: boolean; notes?: string };
    invigilatorIds: string[];
  }>
): Promise<{ event: ExamEvent }> =>
  apiFetch(`/api/exams/${examId}`, { method: 'PATCH', body: JSON.stringify(input) });

export const cancelExamEvent = (examId: string): Promise<{ message: string; id: string }> =>
  apiFetch(`/api/exams/${examId}`, { method: 'DELETE' });

export const importExamEvents = (
  periodId: string,
  csvText: string
): Promise<{ message: string; importedCount: number }> =>
  apiFetch('/api/exams/import', { method: 'POST', body: JSON.stringify({ periodId, csvText }) });

export const fetchExamConflicts = (
  periodId: string,
  filters: { status?: string; conflictType?: string; search?: string } = {}
): Promise<{
  conflicts: ExamConflict[];
  grouped: ExamConflictGroup[];
  operationalWarnings: ExamOperationalWarning[];
  summary: ExamPeriod['lastScanSummary'];
}> => {
  const query = new URLSearchParams({ periodId });
  if (filters.status) query.set('status', filters.status);
  if (filters.conflictType) query.set('conflictType', filters.conflictType);
  if (filters.search) query.set('search', filters.search);
  return apiFetch(`/api/exam-conflicts?${query.toString()}`);
};

export const fetchExamSuggestions = (
  conflictId: string
): Promise<{ suggestions: ExamSuggestion[] }> =>
  apiFetch(`/api/exam-conflicts/${conflictId}/suggestions`);

export const generateExamSuggestions = (
  conflictId: string,
  targetExamId?: string | null
): Promise<{ suggestions: ExamSuggestion[] }> =>
  apiFetch(`/api/exam-conflicts/${conflictId}/suggestions`, {
    method: 'POST',
    body: JSON.stringify(targetExamId ? { targetExamId } : {}),
  });

export const overrideExamConflict = (
  conflictId: string,
  reason: string
): Promise<{ conflict: ExamConflict }> =>
  apiFetch(`/api/exam-conflicts/${conflictId}/override`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });

export const fetchExamChangeRequests = (
  periodId: string,
  status?: string
): Promise<{ requests: ExamChangeRequest[] }> => {
  const query = new URLSearchParams({ periodId });
  if (status) query.set('status', status);
  return apiFetch(`/api/exam-change-requests?${query.toString()}`);
};

export const createExamChangeRequest = (input: {
  examId: string;
  conflictId?: string | null;
  proposedDate: string;
  startTime: string;
  endTime: string;
  roomId?: string | null;
  roomCode?: string;
  reason: string;
}): Promise<{
  request: ExamChangeRequest;
  revalidation: {
    valid: boolean;
    blockers: string[];
    warnings: string[];
    affectedStudentsCount: number;
  };
}> =>
  apiFetch('/api/exam-change-requests', { method: 'POST', body: JSON.stringify(input) });

export const approveExamChangeRequest = (
  requestId: string,
  decisionNote = ''
): Promise<{ message: string; request: ExamChangeRequest }> =>
  apiFetch(`/api/exam-change-requests/${requestId}/approve`, {
    method: 'POST',
    body: JSON.stringify({ decisionNote }),
  });

export const rejectExamChangeRequest = (
  requestId: string,
  decisionNote: string
): Promise<{ request: ExamChangeRequest }> =>
  apiFetch(`/api/exam-change-requests/${requestId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ decisionNote }),
  });

export const fetchExamAudit = (periodId?: string): Promise<{ events: ExamAuditEvent[] }> => {
  const query = periodId ? `?periodId=${encodeURIComponent(periodId)}` : '';
  return apiFetch(`/api/exam-audit${query}`);
};

export const fetchExamRooms = (): Promise<{ rooms: ExamRoom[] }> => apiFetch('/api/exam-rooms');

export const createExamRoom = (input: {
  roomCode: string;
  building: string;
  capacity: number;
  status?: string;
  notes?: string;
}): Promise<{ room: ExamRoom }> =>
  apiFetch('/api/exam-rooms', { method: 'POST', body: JSON.stringify(input) });

export const updateExamRoom = (
  roomId: string,
  input: Partial<Pick<ExamRoom, 'building' | 'capacity' | 'status' | 'notes'>>
): Promise<{ room: ExamRoom }> =>
  apiFetch(`/api/exam-rooms/${roomId}`, { method: 'PATCH', body: JSON.stringify(input) });

// -------------------------- Student and read-only --------------------------

export const fetchMyExamTimetable = (
  periodId?: string | null
): Promise<StudentExamTimetableResponse> =>
  apiFetch(`/api/exams/my-timetable${periodId ? `?periodId=${encodeURIComponent(periodId)}` : ''}`);

export const fetchAdvisorExamOverview = (
  periodId?: string | null
): Promise<AdvisorExamOverview> =>
  apiFetch(`/api/advisor/exam-overview${periodId ? `?periodId=${encodeURIComponent(periodId)}` : ''}`);

export const fetchAdvisorStudentExamStatus = (
  studentId: string,
  periodId?: string | null
): Promise<StudentExamTimetableResponse & { readOnly: true }> =>
  apiFetch(
    `/api/advisor/students/${encodeURIComponent(studentId)}/exam-status${
      periodId ? `?periodId=${encodeURIComponent(periodId)}` : ''
    }`
  );

export const fetchMyExamIssues = (): Promise<{
  issueTypes: ExamIssueType[];
  issues: ExamIssue[];
}> => apiFetch('/api/exam-issues/mine');

export const createExamIssue = (input: {
  periodId?: string | null;
  examId?: string | null;
  issueType: ExamIssueType;
  description: string;
}): Promise<{ issue: ExamIssue }> =>
  apiFetch('/api/exam-issues', { method: 'POST', body: JSON.stringify(input) });

export const fetchExamIssues = (
  periodId: string,
  status?: string
): Promise<{ issueStatuses: string[]; issues: ExamIssue[] }> => {
  const query = new URLSearchParams({ periodId });
  if (status) query.set('status', status);
  return apiFetch(`/api/exam-issues?${query.toString()}`);
};

export const updateExamIssue = (
  issueId: string,
  status: string,
  coordinatorNote: string
): Promise<{ issue: ExamIssue }> =>
  apiFetch(`/api/exam-issues/${issueId}`, {
    method: 'PATCH',
    body: JSON.stringify({ status, coordinatorNote }),
  });

export const fetchExamShares = (): Promise<ExamSharesResponse> => apiFetch('/api/exam-shares');

export const createExamShare = (input: {
  sharedWithStudentId: string;
  note?: string;
  expiresAt?: string | null;
}): Promise<{ share: ExamSharesResponse['outgoingShares'][number] }> =>
  apiFetch('/api/exam-shares', { method: 'POST', body: JSON.stringify(input) });

export const revokeExamShare = (shareId: string): Promise<{ message: string }> =>
  apiFetch(`/api/exam-shares/${shareId}`, { method: 'DELETE' });

export const fetchPeerSharedConflicts = (
  studentId: string,
  periodId?: string | null
): Promise<ExamPeerConflictResponse> =>
  apiFetch(
    `/api/exam-shares/peers/${encodeURIComponent(studentId)}${
      periodId ? `?periodId=${encodeURIComponent(periodId)}` : ''
    }`
  );
