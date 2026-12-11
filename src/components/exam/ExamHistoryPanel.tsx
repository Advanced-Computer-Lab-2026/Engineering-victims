import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { History, Loader2, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { fetchExamAudit, fetchExamVersions, updateExamPolicy } from '../../lib/examService';
import { EXAM_ACTION_LABELS } from '../../lib/examService';
import { formatExamDate } from '../../lib/examDisplay';
import type { ExamAuditEvent, ExamPeriod, ExamPolicy, ExamScheduleVersion } from '../../lib/types';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import EmptyState from '../ui/EmptyState';

interface ExamHistoryPanelProps {
  period: ExamPeriod;
  canEditPolicy: boolean;
  refreshKey: number;
  onPeriodUpdated: (period: ExamPeriod) => void;
  onNotice: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const formatDetails = (details: Record<string, unknown>): string => {
  const entries = Object.entries(details ?? {}).filter(([, value]) => value !== undefined && value !== null && value !== '');
  if (entries.length === 0) return 'No extra details.';
  return entries
    .map(([key, value]) => {
      const text =
        typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
      return `${key}: ${text}`;
    })
    .join('\n');
};

const ExamHistoryPanel: React.FC<ExamHistoryPanelProps> = ({
  period,
  canEditPolicy,
  refreshKey,
  onPeriodUpdated,
  onNotice,
}) => {
  const [audit, setAudit] = useState<ExamAuditEvent[]>([]);
  const [versions, setVersions] = useState<ExamScheduleVersion[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gap, setGap] = useState(String(period.policy.minRestGapMinutes ?? 0));
  const [maxPerDay, setMaxPerDay] = useState(
    period.policy.maxExamsPerDay == null ? '' : String(period.policy.maxExamsPerDay)
  );
  const [allowIssues, setAllowIssues] = useState(period.policy.allowStudentIssueReporting !== false);
  const [allowSharing, setAllowSharing] = useState(period.policy.allowPeerConflictSharing !== false);
  const [isSaving, setIsSaving] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);

  useEffect(() => {
    setGap(String(period.policy.minRestGapMinutes ?? 0));
    setMaxPerDay(period.policy.maxExamsPerDay == null ? '' : String(period.policy.maxExamsPerDay));
    setAllowIssues(period.policy.allowStudentIssueReporting !== false);
    setAllowSharing(period.policy.allowPeerConflictSharing !== false);
  }, [period]);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);
      try {
        const [auditResponse, versionsResponse] = await Promise.all([
          fetchExamAudit(period.id),
          fetchExamVersions(period.id),
        ]);
        setAudit(auditResponse.events);
        setVersions(versionsResponse.versions);
      } catch (err) {
        setError((err as ApiError).message || 'Could not load the audit history.');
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

  const policyChanged = useMemo(() => {
    const current = period.policy;
    return (
      Number(gap) !== current.minRestGapMinutes ||
      (maxPerDay === '' ? null : Number(maxPerDay)) !== current.maxExamsPerDay ||
      allowIssues !== current.allowStudentIssueReporting ||
      allowSharing !== current.allowPeerConflictSharing
    );
  }, [gap, maxPerDay, allowIssues, allowSharing, period.policy]);

  const savePolicy = async (event: React.FormEvent) => {
    event.preventDefault();
    setPolicyError(null);
    const parsedGap = Number(gap);
    if (!Number.isInteger(parsedGap) || parsedGap < 0 || parsedGap > 480) {
      setPolicyError('Minimum rest gap must be a whole number between 0 and 480 minutes.');
      return;
    }
    let parsedMax: number | null = null;
    if (maxPerDay !== '') {
      parsedMax = Number(maxPerDay);
      if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 10) {
        setPolicyError('Daily exam limit must be a whole number between 1 and 10, or left empty.');
        return;
      }
    }

    const policy: Partial<ExamPolicy> = {
      minRestGapMinutes: parsedGap,
      maxExamsPerDay: parsedMax,
      allowStudentIssueReporting: allowIssues,
      allowPeerConflictSharing: allowSharing,
    };

    setIsSaving(true);
    try {
      const response = await updateExamPolicy(period.id, policy);
      onPeriodUpdated(response.period);
      onNotice('success', 'Conflict policy saved. Run a new scan for the changes to affect open conflicts.');
    } catch (err) {
      setPolicyError((err as ApiError).message || 'Could not save the conflict policy.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section aria-labelledby="exam-history-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="exam-history-heading" className="text-h3 font-bold text-on-surface">
            Policy, versions and audit
          </h2>
          <p className="mt-0.5 text-caption text-on-surface-variant">
            The policy feeds conflict detection. Every publish creates an immutable version; every action is audited.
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

      <form onSubmit={savePolicy} className="rounded-xl border border-outline-variant bg-surface-container-low p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-body font-bold text-on-surface">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            Conflict policy
          </h3>
          <Badge tone={canEditPolicy ? 'emerald' : 'neutral'}>{canEditPolicy ? 'Editable' : 'Read-only'}</Badge>
        </div>

        {policyError && (
          <div className="mt-3">
            <AlertBanner tone="error" title="The policy was not saved" onDismiss={() => setPolicyError(null)}>
              {policyError}
            </AlertBanner>
          </div>
        )}

        <fieldset disabled={!canEditPolicy || isSaving} className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <CustomInput
            label="Minimum rest gap (minutes)"
            type="number"
            min={0}
            max={480}
            value={gap}
            onChange={(event) => setGap(event.target.value)}
            hint="0 disables the rest-gap rule."
          />
          <CustomInput
            label="Maximum exams per day"
            type="number"
            min={1}
            max={10}
            value={maxPerDay}
            onChange={(event) => setMaxPerDay(event.target.value)}
            hint="Leave empty for no daily limit."
          />
          <label className="flex min-h-11 items-center gap-2 self-end rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-body text-on-surface">
            <input
              type="checkbox"
              checked={allowIssues}
              onChange={(event) => setAllowIssues(event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Students can report issues
          </label>
          <label className="flex min-h-11 items-center gap-2 self-end rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-body text-on-surface">
            <input
              type="checkbox"
              checked={allowSharing}
              onChange={(event) => setAllowSharing(event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Advising Students can share conflict status
          </label>
        </fieldset>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption text-on-surface-variant">
            Policy changes are audited. Existing conflicts keep their current status until the next scan.
          </p>
          {canEditPolicy && (
            <CustomButton
              type="submit"
              size="sm"
              icon={<Save className="h-4 w-4" aria-hidden />}
              isLoading={isSaving}
              disabled={!policyChanged}
            >
              Save policy
            </CustomButton>
          )}
        </div>
      </form>

      {error && (
        <AlertBanner tone="error" title="History could not be loaded" onDismiss={() => setError(null)}>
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
          Loading versions and audit events…
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          <section aria-labelledby="exam-versions-heading">
            <h3 id="exam-versions-heading" className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
              Published versions
            </h3>
            {versions.length === 0 ? (
              <div className="mt-2">
                <EmptyState
                  icon={<History className="h-5 w-5" aria-hidden />}
                  title="No published version yet"
                  description="Publishing the timetable creates version 1 and freezes a snapshot for students."
                />
              </div>
            ) : (
              <ul className="mt-2 space-y-2">
                {versions.map((version) => (
                  <li key={version.id} className="rounded-xl border border-outline-variant bg-surface-container-low p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-body font-semibold text-on-surface">Version {version.versionNumber}</p>
                        <p className="mt-0.5 text-caption text-on-surface-variant">
                          {new Date(version.publishedAt).toLocaleString('en-GB')}
                          {version.publishedBy ? ` · ${version.publishedBy.fullName}` : ''} ·{' '}
                          {version.snapshotEvents.length} event(s)
                        </p>
                      </div>
                      {version.openOverridesCount > 0 && (
                        <Badge tone="sky">{version.openOverridesCount} override(s)</Badge>
                      )}
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-body text-on-surface">{version.changeSummary}</p>
                    {version.snapshotEvents.length > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-caption font-semibold text-primary">
                          View snapshot
                        </summary>
                        <ul className="mt-2 divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface-container-lowest">
                          {version.snapshotEvents.map((event) => (
                            <li key={`${version.id}-${event.examId}`} className="p-2.5 text-caption">
                              <span className="font-mono text-primary">{event.courseCode}</span>{' '}
                              {formatExamDate(event.examDate)} · {event.startTime}–{event.endTime} · Room{' '}
                              {event.roomCode || 'TBA'} · {event.enrolledCount} enrolled
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="exam-audit-heading">
            <h3 id="exam-audit-heading" className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
              Audit trail
            </h3>
            {audit.length === 0 ? (
              <div className="mt-2">
                <EmptyState
                  icon={<History className="h-5 w-5" aria-hidden />}
                  title="No audit events yet"
                  description="Creating the period, importing exams, scanning and publishing will all appear here."
                />
              </div>
            ) : (
              <ol className="mt-2 divide-y divide-outline-variant overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low">
                {audit.map((event) => (
                  <li key={event.id} className="p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-body font-semibold text-on-surface">
                          {EXAM_ACTION_LABELS[event.action] ?? event.action.replace(/_/g, ' ').toLowerCase()}
                        </p>
                        <p className="mt-0.5 text-caption text-on-surface-variant">
                          {event.actorName} · {event.actorRole} · {new Date(event.timestamp).toLocaleString('en-GB')}
                        </p>
                      </div>
                      <Badge tone="neutral">{event.action.replace(/_/g, ' ')}</Badge>
                    </div>
                    <details className="mt-1.5">
                      <summary className="cursor-pointer text-caption text-primary">Details</summary>
                      <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-lg bg-surface-container p-2 text-caption text-on-surface-variant">
                        {formatDetails(event.details)}
                      </pre>
                    </details>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </section>
  );
};

export default ExamHistoryPanel;
