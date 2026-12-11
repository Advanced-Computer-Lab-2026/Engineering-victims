import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock, Loader2, RotateCcw, XCircle } from 'lucide-react';
import { ApiError } from '../../lib/api';
import {
  approveExamChangeRequest,
  fetchExamChangeRequests,
  rejectExamChangeRequest,
} from '../../lib/examService';
import {
  formatExamDate,
  requestStatusTone,
} from '../../lib/examDisplay';
import type { ExamChangeRequest, ExamChangeRequestStatus, ExamPeriod } from '../../lib/types';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import ConfirmDialog from '../ui/ConfirmDialog';
import CustomButton from '../ui/CustomButton';
import EmptyState from '../ui/EmptyState';
import FilterTabs from '../FilterTabs';

interface ExamChangeRequestsPanelProps {
  period: ExamPeriod;
  canDecide: boolean;
  refreshKey: number;
  onChanged: () => void;
  onNotice: (tone: 'success' | 'error' | 'info', message: string) => void;
}

type Decision = { request: ExamChangeRequest; action: 'approve' | 'reject' } | null;

const STATUSES: Array<ExamChangeRequestStatus | 'All'> = ['All', 'Pending', 'Approved', 'Rejected', 'Cancelled'];

const slotLabel = (slot: ExamChangeRequest['oldValues']) =>
  `${formatExamDate(slot.examDate)} · ${slot.startTime}–${slot.endTime}${slot.roomCode ? ` · ${slot.roomCode}` : ''}`;

const ExamChangeRequestsPanel: React.FC<ExamChangeRequestsPanelProps> = ({
  period,
  canDecide,
  refreshKey,
  onChanged,
  onNotice,
}) => {
  const [requests, setRequests] = useState<ExamChangeRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('All');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [decision, setDecision] = useState<Decision>(null);
  const [isDeciding, setIsDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);
      try {
        const response = await fetchExamChangeRequests(period.id);
        setRequests(response.requests);
      } catch (err) {
        setError((err as ApiError).message || 'Could not load change requests.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [period.id]
  );

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    requests.forEach((request) => map.set(request.status, (map.get(request.status) ?? 0) + 1));
    return map;
  }, [requests]);

  const filtered = status === 'All' ? requests : requests.filter((request) => request.status === status);

  const closeDecision = () => {
    if (isDeciding) return;
    setDecision(null);
    setDecisionError(null);
  };

  const decide = async () => {
    if (!decision) return;
    setIsDeciding(true);
    setDecisionError(null);
    try {
      if (decision.action === 'approve') {
        const response = await approveExamChangeRequest(decision.request.id, notes[decision.request.id] ?? '');
        onNotice('success', response.message || 'Change request approved and the period revalidated.');
      } else {
        await rejectExamChangeRequest(decision.request.id, notes[decision.request.id] ?? '');
        onNotice('success', 'Change request rejected. The conflict is still open for another resolution.');
      }
      setDecision(null);
      setNotes((current) => {
        const next = { ...current };
        delete next[decision.request.id];
        return next;
      });
      await load(true);
      onChanged();
    } catch (err) {
      const apiError = err as ApiError;
      const data = apiError.data as { blockers?: string[] } | undefined;
      setDecisionError(
        data?.blockers?.length
          ? `${apiError.message} ${data.blockers.join(' ')}`
          : apiError.message || 'Could not record the decision.'
      );
    } finally {
      setIsDeciding(false);
    }
  };

  return (
    <section aria-labelledby="exam-requests-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="exam-requests-heading" className="text-h3 font-bold text-on-surface">
            Change requests
          </h2>
          <p className="mt-0.5 text-caption text-on-surface-variant">
            Proposed exam moves created from alternative slots. Approval re-checks every enrolled student before applying
            the change.
          </p>
        </div>
        <CustomButton
          variant="secondary"
          size="sm"
          icon={<RotateCcw className="h-4 w-4" aria-hidden />}
          isLoading={isRefreshing}
          onClick={() => void load(true)}
        >
          Refresh
        </CustomButton>
      </div>

      <FilterTabs
        label="Filter change requests by status"
        value={status}
        onChange={(value) => setStatus(value as (typeof STATUSES)[number])}
        tabs={STATUSES.map((value) => ({
          value,
          label: value,
          count: value === 'All' ? requests.length : counts.get(value) ?? 0,
        }))}
      />

      {error && (
        <AlertBanner tone="error" title="Change requests could not be loaded" onDismiss={() => setError(null)}>
          {error}
          <div className="mt-2">
            <CustomButton variant="secondary" size="sm" onClick={() => void load()}>
              Try again
            </CustomButton>
          </div>
        </AlertBanner>
      )}

      {isLoading ? (
        <Card role="status" className="flex items-center justify-center gap-2 p-12 text-body text-on-surface-variant">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading change requests…
        </Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Clock className="h-5 w-5" aria-hidden />}
          title={status === 'All' ? 'No change requests yet' : `No ${status.toLowerCase()} change requests`}
          description={
            status === 'All'
              ? 'Open a conflict group, generate alternative slots and submit one for approval. It will appear here.'
              : 'Choose another status to see the rest of this period’s requests.'
          }
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((request) => {
            const note = notes[request.id] ?? '';
            const isPending = request.status === 'Pending';
            return (
              <li key={request.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-body font-semibold text-on-surface">
                          {request.exam ? (
                            <>
                              <span className="font-mono text-primary">{request.exam.courseCode}</span>{' '}
                              {request.exam.courseName}
                            </>
                          ) : (
                            'Exam removed'
                          )}
                        </p>
                        <Badge tone={requestStatusTone(request.status)} dot>
                          {request.status}
                        </Badge>
                      </div>
                      <p className="mt-1 text-caption text-on-surface-variant">
                        {request.exam?.examType} · {request.exam?.sectionLabel} · Requested by{' '}
                        {request.requestedBy?.fullName ?? 'Coordinator'}
                      </p>

                      <div className="mt-3 grid gap-2 text-caption sm:grid-cols-2">
                        <div className="rounded-lg border border-outline-variant bg-surface-container-low p-2.5">
                          <p className="font-semibold uppercase tracking-eyebrow text-on-surface-variant">Current</p>
                          <p className="mt-1 text-body text-on-surface">{slotLabel(request.oldValues)}</p>
                        </div>
                        <div className="rounded-lg border border-primary bg-primary-container/30 p-2.5">
                          <p className="flex items-center gap-1 font-semibold uppercase tracking-eyebrow text-on-surface-variant">
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden /> Proposed
                          </p>
                          <p className="mt-1 text-body text-on-surface">{slotLabel(request.proposedValues)}</p>
                        </div>
                      </div>

                      <p className="mt-3 whitespace-pre-wrap text-body text-on-surface">{request.reason}</p>

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-caption">
                        <Badge tone={request.revalidationResult.valid ? 'emerald' : 'rose'} dot>
                          {request.revalidationResult.valid ? 'Revalidation passed' : 'Revalidation blocked'}
                        </Badge>
                        {request.revalidationResult.checkedAt && (
                          <span className="text-on-surface-variant">
                            Checked {new Date(request.revalidationResult.checkedAt).toLocaleString('en-GB')}
                          </span>
                        )}
                      </div>
                      {request.revalidationResult.blockers.length > 0 && (
                        <ul className="mt-2 list-disc space-y-1 pl-5 text-caption text-error">
                          {request.revalidationResult.blockers.map((blocker) => (
                            <li key={blocker}>{blocker}</li>
                          ))}
                        </ul>
                      )}
                      {request.revalidationResult.warnings.length > 0 && (
                        <ul className="mt-2 list-disc space-y-1 pl-5 text-caption text-on-surface-variant">
                          {request.revalidationResult.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      )}
                      {request.decidedBy && (
                        <p className="mt-2 text-caption text-on-surface-variant">
                          {request.status} by {request.decidedBy.fullName}
                          {request.decidedAt ? ` · ${new Date(request.decidedAt).toLocaleDateString('en-GB')}` : ''}
                          {request.decisionNote ? ` · ${request.decisionNote}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  {canDecide && isPending && (
                    <div className="mt-4 border-t border-outline-variant pt-3">
                      <label
                        htmlFor={`exam-request-note-${request.id}`}
                        className="block text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant"
                      >
                        Decision note {request.status === 'Pending' ? '(recommended for rejections)' : ''}
                      </label>
                      <textarea
                        id={`exam-request-note-${request.id}`}
                        value={note}
                        onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))}
                        rows={2}
                        maxLength={1000}
                        className="mt-1.5 w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-body text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                        placeholder="Why is this change approved or rejected?"
                      />
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        <CustomButton
                          variant="danger"
                          size="sm"
                          icon={<XCircle className="h-4 w-4" aria-hidden />}
                          onClick={() => {
                            setDecisionError(null);
                            setDecision({ request, action: 'reject' });
                          }}
                        >
                          Reject
                        </CustomButton>
                        <CustomButton
                          size="sm"
                          icon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
                          onClick={() => {
                            setDecisionError(null);
                            setDecision({ request, action: 'approve' });
                          }}
                        >
                          Approve and apply
                        </CustomButton>
                      </div>
                    </div>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(decision)}
        tone={decision?.action === 'approve' ? 'warning' : 'danger'}
        title={decision?.action === 'approve' ? 'Apply this exam move?' : 'Reject this change request?'}
        confirmLabel={decision?.action === 'approve' ? 'Approve and apply' : 'Reject request'}
        isLoading={isDeciding}
        confirmDisabled={decision?.action === 'reject' && !(notes[decision.request.id] ?? '').trim()}
        onConfirm={() => void decide()}
        onCancel={closeDecision}
        message={
          decision ? (
            <div className="space-y-2">
              <p>
                {decision.action === 'approve'
                  ? 'The live exam will move and the whole period will be scanned again. Students enrolled in the exam and their Advisors will be notified.'
                  : 'The proposed slot will not be applied. The related conflict stays open so another resolution can be chosen.'}
              </p>
              {decision.request.exam && (
                <p className="font-semibold">
                  {decision.request.exam.courseCode}: {slotLabel(decision.request.oldValues)} →{' '}
                  {slotLabel(decision.request.proposedValues)}
                </p>
              )}
              {decision.action === 'reject' && !(notes[decision.request.id] ?? '').trim() && (
                <p className="text-caption">Add a rejection note in the request card before confirming.</p>
              )}
              {decisionError && <AlertBanner tone="error">{decisionError}</AlertBanner>}
            </div>
          ) : (
            ''
          )
        }
      />
    </section>
  );
};

export default ExamChangeRequestsPanel;
