import type { BadgeTone } from '../components/ui/Badge';
import type { InternshipStatus, ReportStatus, ReviewStatus } from './internshipsService';

/** Status colour follows meaning only (ui-system non-negotiable 1): progress, success, attention, failure. */
export const STATUS_TONE: Record<InternshipStatus, BadgeTone> = {
  Draft: 'neutral',
  Submitted: 'sky',
  'Coordinator Review': 'sky',
  'Changes Requested': 'amber',
  Active: 'indigo',
  'On Hold': 'amber',
  'Final Review': 'sky',
  Completed: 'emerald',
  Rejected: 'rose',
  Withdrawn: 'neutral',
};

export const REVIEW_TONE: Record<ReviewStatus | 'Submitted' | 'Approved', BadgeTone> = {
  Pending: 'neutral',
  Submitted: 'sky',
  Accepted: 'emerald',
  Approved: 'emerald',
  Rejected: 'rose',
};

export const REPORT_TONE: Record<ReportStatus, BadgeTone> = {
  Draft: 'neutral',
  Submitted: 'sky',
  Approved: 'emerald',
  'Changes Requested': 'amber',
};

/** The lifecycle a student and staff read at the top of the workspace (spec §5). */
export const LIFECYCLE = [
  { label: 'Registration', statuses: ['Draft', 'Changes Requested'] },
  { label: 'Coordinator verification', statuses: ['Submitted', 'Coordinator Review'] },
  { label: 'Hours and reports', statuses: ['Active', 'On Hold'] },
  { label: 'Final review', statuses: ['Final Review'] },
  { label: 'Completed', statuses: ['Completed'] },
] as const;

export const lifecycleIndex = (status: InternshipStatus) =>
  LIFECYCLE.findIndex((step) => (step.statuses as readonly string[]).includes(status));

/** What the viewer should do next, in one sentence, by role. */
export const nextStep = (status: InternshipStatus, access: string): string => {
  const student = access === 'owner';
  switch (status) {
    case 'Draft':
      return student ? 'Upload your offer letter or agreement, then submit the internship for verification.' : 'The student has not submitted this internship yet.';
    case 'Changes Requested':
      return student ? 'Make the changes the Coordinator asked for, then resubmit.' : 'Waiting for the student to make the requested changes.';
    case 'Submitted':
      return access === 'coordinator' ? 'Start the eligibility review to verify this placement.' : 'Waiting for a Coordinator to start the eligibility review.';
    case 'Coordinator Review':
      return access === 'coordinator' ? 'Verify the placement and approve it for tracking, request changes, or reject it.' : 'A Coordinator is verifying the placement.';
    case 'Active':
      if (student) return 'Log your hours with signed timesheets and submit a progress report each period. Submit the final package at the end.';
      return access === 'advisor' ? 'Review submitted hours and reports against the uploaded evidence.' : 'Tracking is under way.';
    case 'On Hold':
      return student ? 'Tracking is paused by the Coordinator. You cannot log hours until it resumes.' : 'Tracking is paused.';
    case 'Final Review':
      if (access === 'advisor') return 'Review the final report and completion evidence, then record your recommendation.';
      if (access === 'coordinator') return 'Check the completion requirements and record the official outcome.';
      return 'The university is reviewing your final package.';
    case 'Completed':
      return 'The university marked this internship as completed.';
    case 'Rejected':
      return 'This internship was not approved. The reason is in the review history.';
    default:
      return 'This internship was withdrawn and is read-only.';
  }
};

export const formatDate = (value: string | null | undefined) =>
  value ? new Date(value.length === 10 ? `${value}T00:00:00Z` : value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: value.length === 10 ? 'UTC' : undefined }) : '—';

export const formatDateTime = (value: string | null | undefined) =>
  value ? new Date(value).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

export const formatHours = (hours: number) => `${Number.isInteger(hours) ? hours : hours.toFixed(2).replace(/0$/, '')} h`;

export const formatBytes = (bytes: number) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

export const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

/** Readable labels for audit actions on the timeline. */
export const ACTION_LABELS: Record<string, string> = {
  'internship.created': 'Internship registered',
  'internship.updated': 'Details edited',
  'internship.submitted': 'Submitted for verification',
  'internship.resubmitted': 'Resubmitted after changes',
  'internship.withdrawn': 'Withdrawn',
  'review.started': 'Eligibility review started',
  'review.changes_requested': 'Changes requested',
  'placement.verified': 'Placement verified, tracking approved',
  'internship.rejected': 'Rejected',
  'advisor.assigned': 'Advisor assigned',
  'internship.on_hold': 'Put on hold',
  'internship.resumed': 'Tracking resumed',
  'document.uploaded': 'Document uploaded',
  'document.deleted': 'Document deleted',
  'document.accepted': 'Document accepted',
  'document.rejected': 'Document rejected',
  'hour_log.submitted': 'Hours logged',
  'hour_log.deleted': 'Hour entry deleted',
  'hour_log.approved': 'Hours approved',
  'hour_log.rejected': 'Hours rejected',
  'report.created': 'Report drafted',
  'report.updated': 'Report edited',
  'report.submitted': 'Report submitted',
  'report.resubmitted': 'Report resubmitted',
  'report.deleted': 'Draft report deleted',
  'report.approved': 'Report approved',
  'report.changes_requested': 'Report changes requested',
  'report.shared': 'Report shared for peer feedback',
  'report.share_revoked': 'Peer access revoked',
  'report.commented': 'Comment added',
  'final.submitted': 'Final package submitted',
  'final.evidence_requested': 'Additional evidence requested',
  'recommendation.recorded': 'Advisor recommendation recorded',
  'recommendation.revised': 'Advisor recommendation revised',
  'internship.completed': 'Completed',
};
