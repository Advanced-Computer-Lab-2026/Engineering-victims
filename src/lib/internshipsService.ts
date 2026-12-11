import { ApiError, apiFetch, apiUrl, authHeaders } from './api';

/** Internship Verification System client (server/routes/internshipRoutes.js). */

export type InternshipStatus =
  | 'Draft'
  | 'Submitted'
  | 'Coordinator Review'
  | 'Changes Requested'
  | 'Active'
  | 'On Hold'
  | 'Final Review'
  | 'Completed'
  | 'Rejected'
  | 'Withdrawn';

export type WorkMode = 'On-site' | 'Remote' | 'Hybrid';
export type DocumentType =
  | 'Offer letter'
  | 'Internship agreement'
  | 'Signed timesheet'
  | 'Completion letter'
  | 'Evaluation form'
  | 'Report'
  | 'Other';
export type ReviewStatus = 'Pending' | 'Accepted' | 'Rejected';
export type ReportStatus = 'Draft' | 'Submitted' | 'Approved' | 'Changes Requested';
export type ReportKind = 'Periodic' | 'Final';
export type InternshipAccess = 'owner' | 'advisor' | 'coordinator' | 'admin';

export const DOCUMENT_TYPES: DocumentType[] = [
  'Offer letter',
  'Internship agreement',
  'Signed timesheet',
  'Completion letter',
  'Evaluation form',
  'Report',
  'Other',
];
export const VERIFICATION_METHODS = [
  'Reviewed company documents',
  'Email to company contact',
  'Phone call to company contact',
  'Company registry or website check',
  'Other',
] as const;
export const RECOMMENDATIONS = ['Recommend completion', 'Do not recommend'] as const;
export const ACCEPTED_FILE_TYPES = 'application/pdf,image/png,image/jpeg';

export interface PersonRef {
  id: string;
  fullName: string;
  email?: string;
}

export interface CompanyContact {
  name: string;
  email: string;
  phone?: string;
  jobTitle?: string;
}

export interface InternshipInput {
  companyName: string;
  role: string;
  description: string;
  location: string;
  workMode: WorkMode;
  startDate: string;
  endDate: string;
  expectedHours: number;
  companyContact: CompanyContact;
}

export interface InternshipRecord extends InternshipInput {
  id: string;
  status: InternshipStatus;
  pendingRequest: { stage: 'eligibility' | 'final'; message: string; requestedBy: PersonRef | null; requestedAt: string } | null;
  submittedAt: string | null;
  finalSubmittedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  student: { id: string; fullName: string; studentId: string; studentType: string; major: string; email: string } | null;
  advisor: PersonRef | null;
  advisorAssignedAt: string | null;
  advisorAssignedBy: PersonRef | null;
  reviewer: PersonRef | null;
  placementVerification: { method: string; notes: string; coordinator: PersonRef | null; verifiedAt: string } | null;
  advisorRecommendation: { recommendation: string; comments: string; advisor: PersonRef | null; submittedAt: string } | null;
  reviews: { stage: string; decision: string; comments: string; reviewedAt: string; coordinator: PersonRef | null }[];
}

export interface InternshipPermissions {
  canEdit: boolean;
  canSubmit: boolean;
  canWithdraw: boolean;
  canUpload: boolean;
  canLogHours: boolean;
  canWriteReports: boolean;
  canSubmitFinal: boolean;
  canStartReview: boolean;
  canDecideEligibility: boolean;
  canAssignAdvisor: boolean;
  canHold: boolean;
  canResume: boolean;
  canFinalReview: boolean;
  canReviewHours: boolean;
  canReviewReports: boolean;
  canReviewDocuments: boolean;
  canRecommend: boolean;
}

export interface InternshipPolicy {
  minimumHours: number;
  maxHoursPerDay: number;
  countWeekends: boolean;
  weekendDays: number[];
  countHolidays: boolean;
  holidays: string[];
  countRemoteWork: boolean;
  requireTimesheetEvidence: boolean;
  reportIntervalDays: number;
  maxFileSizeMb: number;
  updatedAt?: string | null;
}

export interface Check {
  key: string;
  label: string;
  met: boolean;
  detail: string;
}

export interface Flag {
  code: string;
  severity: 'info' | 'warning' | 'error';
  message: string;
}

export interface InternshipDocument {
  id: string;
  documentType: DocumentType;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  note: string;
  uploadedAt: string;
  uploadedBy: PersonRef | null;
  reviewStatus: ReviewStatus;
  reviewNote: string;
  reviewedBy: PersonRef | null;
  reviewedAt: string | null;
}

export interface HourLog {
  id: string;
  workDate: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  workMode: 'On-site' | 'Remote';
  activities: string;
  hours: number;
  evidenceDocument: { id: string; originalName: string } | null;
  status: 'Submitted' | 'Approved' | 'Rejected';
  submittedAt: string;
  reviews: { reviewer: PersonRef | null; decision: string; comment: string; reviewedAt: string }[];
}

export interface ProgressReport {
  id: string;
  internshipId: string;
  kind: ReportKind;
  periodStart: string;
  periodEnd: string;
  summary: string;
  learningOutcomes: string;
  status: ReportStatus;
  submittedAt: string | null;
  updatedAt: string;
  advisorReview: { decision: string; comment: string; reviewer: PersonRef | null; reviewedAt: string } | null;
  activeShares?: number;
}

export interface InternshipDetail {
  internship: InternshipRecord;
  access: InternshipAccess;
  permissions: InternshipPermissions;
  policy: InternshipPolicy;
  summary: {
    approvedHours: number;
    pendingHours: number;
    rejectedHours: number;
    minimumHours: number;
    expectedHours: number;
    pendingLogs: number;
    progressPercent: number;
  };
  flags: Flag[];
  eligibilityChecks: Check[];
  completionChecks: Check[];
  expectedPeriodicReports: number;
  suggestedAdvisor: PersonRef | null;
  documents: InternshipDocument[];
  hourLogs: HourLog[];
  reports: ProgressReport[];
}

export interface InternshipRow {
  id: string;
  companyName: string;
  role: string;
  status: InternshipStatus;
  startDate: string;
  endDate: string;
  expectedHours: number;
  student: { id: string; fullName: string; studentId: string; studentType: string } | null;
  advisor: PersonRef | null;
  verifiedHours: number;
  pendingLogs: number;
  pendingReports: number;
  needsRecommendation: boolean;
  updatedAt: string;
}

export interface TimelineEvent {
  id: string;
  action: string;
  summary: string;
  fromStatus: string | null;
  toStatus: string | null;
  actor: { id: string; fullName: string; role: string };
  timestamp: string;
}

export interface ReportComment {
  id: string;
  body: string;
  authorLabel: 'Advisor' | 'Peer feedback' | 'Student';
  author: { id: string; fullName: string };
  createdAt: string;
}

export interface ReportShare {
  id: string;
  sharedWith: { id: string; fullName: string; studentId: string } | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  state: 'Active' | 'Expired' | 'Revoked';
}

export interface ReportView {
  report: ProgressReport;
  internship: { id: string; companyName: string; role: string; status: InternshipStatus; startDate: string; endDate: string; studentName: string };
  access: InternshipAccess | 'peer';
  shareExpiresAt: string | null;
  permissions: { canEdit: boolean; canSubmit: boolean; canDelete: boolean; canShare: boolean; canReview: boolean; canComment: boolean };
  comments: ReportComment[];
  shares: ReportShare[];
}

export interface SharedReportRow {
  shareId: string;
  reportId: string;
  kind: ReportKind;
  status: ReportStatus;
  periodStart: string;
  periodEnd: string;
  companyName: string;
  role: string;
  owner: string;
  expiresAt: string;
}

export interface ReportInput {
  kind: ReportKind;
  periodStart: string;
  periodEnd: string;
  summary: string;
  learningOutcomes: string;
}

export interface HourLogInput {
  workDate: string;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  workMode: 'On-site' | 'Remote';
  activities: string;
  evidenceDocumentId?: string;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const base = (id: string) => `/api/internships/${encodeURIComponent(id)}`;

/** Server field errors (400) keyed by field path, e.g. "companyContact.email". */
export const fieldErrorsOf = (error: unknown): Record<string, string> =>
  error instanceof ApiError && error.data && typeof error.data === 'object' && 'fieldErrors' in error.data
    ? ((error.data as { fieldErrors: Record<string, string> }).fieldErrors ?? {})
    : {};

export const fetchInternships = (params: { status?: string; q?: string } = {}) => {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return apiFetch<{ internships: InternshipRow[]; statusCounts: Partial<Record<InternshipStatus, number>> }>(`/api/internships${query ? `?${query}` : ''}`);
};
export const fetchInternship = (id: string) => apiFetch<InternshipDetail>(base(id));
export const fetchTimeline = (id: string) => apiFetch<{ status: InternshipStatus; events: TimelineEvent[] }>(`${base(id)}/timeline`);
export const fetchPolicy = () => apiFetch<{ policy: InternshipPolicy }>('/api/internships/policy');
export const updatePolicy = (policy: InternshipPolicy) => apiFetch<{ policy: InternshipPolicy }>('/api/internships/policy', json('PUT', policy));
export const fetchAdvisors = () => apiFetch<{ advisors: (PersonRef & { activeInternships: number })[] }>('/api/internships/advisors');

export const createInternship = (input: InternshipInput) => apiFetch<InternshipDetail>('/api/internships', json('POST', input));
export const updateInternship = (id: string, input: InternshipInput) => apiFetch<InternshipDetail>(base(id), json('PATCH', input));

/** Every workflow action answers with the refreshed workspace payload. */
const action = (id: string, path: string, body: Record<string, unknown> = {}) => apiFetch<InternshipDetail>(`${base(id)}/${path}`, json('POST', body));
export const submitInternship = (id: string) => action(id, 'submit');
export const withdrawInternship = (id: string, reason: string) => action(id, 'withdraw', { reason });
export const submitFinal = (id: string) => action(id, 'submit-final');
export const startReview = (id: string) => action(id, 'start-review');
export const requestChanges = (id: string, message: string) => action(id, 'request-changes', { message });
export const rejectInternship = (id: string, comments: string) => action(id, 'reject', { comments });
export const verifyPlacement = (id: string, body: { method: string; notes: string; advisorId?: string }) => action(id, 'verify-placement', body);
export const assignAdvisor = (id: string, advisorId: string) => action(id, 'assign-advisor', { advisorId });
export const holdInternship = (id: string, reason: string) => action(id, 'hold', { reason });
export const resumeInternship = (id: string) => action(id, 'resume');
export const recordRecommendation = (id: string, recommendation: string, comments: string) => action(id, 'advisor-recommendation', { recommendation, comments });
export const finalReview = (id: string, decision: string, comments: string) => action(id, 'final-review', { decision, comments });

const inferMimeType = (file: File) => {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
};

/** The file is the request body; JSON headers would corrupt it, so this bypasses apiFetch's defaults. */
export const uploadDocument = async (id: string, file: File, documentType: DocumentType, note = '') => {
  const query = new URLSearchParams({ documentType, fileName: file.name, note }).toString();
  let response: Response;
  try {
    response = await fetch(apiUrl(`${base(id)}/documents?${query}`), {
      method: 'POST',
      headers: { ...authHeaders(), 'Content-Type': inferMimeType(file) },
      body: file,
    });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new CustomEvent('session-expired'));
    throw new ApiError(payload.message || `Upload failed with status ${response.status}`, response.status, payload);
  }
  return payload as { document: InternshipDocument };
};

/** Downloads through the authorized endpoint (bearer token), then hands the browser a local copy. */
export const downloadDocument = async (internshipId: string, doc: InternshipDocument) => {
  let response: Response;
  try {
    response = await fetch(apiUrl(`${base(internshipId)}/documents/${encodeURIComponent(doc.id)}/file`), { headers: authHeaders() });
  } catch {
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }
  if (!response.ok) {
    if (response.status === 401) window.dispatchEvent(new CustomEvent('session-expired'));
    const payload = await response.json().catch(() => ({}));
    throw new ApiError(payload.message || `Download failed with status ${response.status}`, response.status);
  }
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = doc.originalName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

export const deleteDocument = (id: string, documentId: string) => apiFetch<void>(`${base(id)}/documents/${encodeURIComponent(documentId)}`, { method: 'DELETE' });
export const reviewDocument = (id: string, documentId: string, decision: 'Accepted' | 'Rejected', note: string) =>
  apiFetch<{ document: InternshipDocument }>(`${base(id)}/documents/${encodeURIComponent(documentId)}/review`, json('POST', { decision, note }));

export const createHourLog = (id: string, input: HourLogInput) => apiFetch<{ hourLog: HourLog }>(`${base(id)}/hour-logs`, json('POST', input));
export const deleteHourLog = (logId: string) => apiFetch<void>(`/api/hour-logs/${encodeURIComponent(logId)}`, { method: 'DELETE' });
export const reviewHourLogs = (logIds: string[], decision: 'Approved' | 'Rejected', comment: string) =>
  apiFetch<{ hourLogs: HourLog[] }>('/api/hour-logs/review-batch', json('POST', { logIds, decision, comment }));

const reportBase = (reportId: string) => `/api/progress-reports/${encodeURIComponent(reportId)}`;
export const createReport = (id: string, input: ReportInput & { submit?: boolean }) => apiFetch<ReportView>(`${base(id)}/progress-reports`, json('POST', input));
export const fetchReport = (reportId: string) => apiFetch<ReportView>(reportBase(reportId));
export const updateReport = (reportId: string, input: ReportInput) => apiFetch<ReportView>(reportBase(reportId), json('PATCH', input));
export const submitReport = (reportId: string) => apiFetch<ReportView>(`${reportBase(reportId)}/submit`, json('POST', {}));
export const deleteReport = (reportId: string) => apiFetch<void>(reportBase(reportId), { method: 'DELETE' });
export const reviewReport = (reportId: string, decision: 'Approved' | 'Changes Requested', comment: string) =>
  apiFetch<ReportView>(`${reportBase(reportId)}/review`, json('POST', { decision, comment }));
export const shareReport = (reportId: string, sharedWithStudentId: string, expiresAt?: string) =>
  apiFetch<ReportView>(`${reportBase(reportId)}/share`, json('POST', { sharedWithStudentId, expiresAt }));
export const revokeShare = (reportId: string, shareId: string) => apiFetch<ReportView>(`${reportBase(reportId)}/shares/${encodeURIComponent(shareId)}/revoke`, json('POST', {}));
export const addComment = (reportId: string, body: string) => apiFetch<ReportView>(`${reportBase(reportId)}/comments`, json('POST', { body }));
export const fetchSharePeers = () => apiFetch<{ peers: { id: string; fullName: string; studentId: string; major: string }[] }>('/api/progress-reports/share-peers');
export const fetchSharedWithMe = () => apiFetch<{ reports: SharedReportRow[] }>('/api/progress-reports/shared-with-me');
