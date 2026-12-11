import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, MessageSquareWarning, RotateCcw } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { fetchExamIssues, updateExamIssue } from '../../lib/examService';
import { issueStatusTone } from '../../lib/examDisplay';
import type { ExamIssue, ExamIssueStatus, ExamPeriod } from '../../lib/types';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import CustomButton from '../ui/CustomButton';
import EmptyState from '../ui/EmptyState';
import FilterTabs from '../FilterTabs';
import Select from '../ui/Select';

interface ExamIssuesPanelProps {
  period: ExamPeriod;
  canUpdate: boolean;
  refreshKey: number;
  onNotice: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const STATUSES: Array<ExamIssueStatus | 'All'> = ['All', 'Open', 'In Review', 'Resolved', 'Dismissed'];

const ExamIssuesPanel: React.FC<ExamIssuesPanelProps> = ({ period, canUpdate, refreshKey, onNotice }) => {
  const [issues, setIssues] = useState<ExamIssue[]>([]);
  const [issueStatuses, setIssueStatuses] = useState<string[]>(['Open', 'In Review', 'Resolved', 'Dismissed']);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('All');
  const [drafts, setDrafts] = useState<Record<string, { status: ExamIssueStatus; note: string }>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);
      try {
        const response = await fetchExamIssues(period.id);
        setIssues(response.issues);
        setIssueStatuses(response.issueStatuses);
        setDrafts(
          Object.fromEntries(
            response.issues.map((issue) => [
              issue.id,
              { status: issue.status, note: issue.coordinatorNote ?? '' },
            ])
          )
        );
      } catch (err) {
        setError((err as ApiError).message || 'Could not load student issues.');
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
    issues.forEach((issue) => map.set(issue.status, (map.get(issue.status) ?? 0) + 1));
    return map;
  }, [issues]);

  const filtered = status === 'All' ? issues : issues.filter((issue) => issue.status === status);

  const save = async (issue: ExamIssue) => {
    const draft = drafts[issue.id];
    if (!draft) return;
    setBusyId(issue.id);
    setError(null);
    try {
      await updateExamIssue(issue.id, draft.status, draft.note.trim());
      onNotice('success', 'Issue report updated. The student has been notified.');
      await load(true);
    } catch (err) {
      setError((err as ApiError).message || 'Could not update the issue report.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-labelledby="exam-issues-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="exam-issues-heading" className="text-h3 font-bold text-on-surface">
            Student issues
          </h2>
          <p className="mt-0.5 text-caption text-on-surface-variant">
            Timetable problems reported by students. Updating the status sends the student a notification with your note.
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
        label="Filter student issues by status"
        value={status}
        onChange={(value) => setStatus(value as (typeof STATUSES)[number])}
        tabs={STATUSES.map((value) => ({
          value,
          label: value,
          count: value === 'All' ? issues.length : counts.get(value) ?? 0,
        }))}
      />

      {error && (
        <AlertBanner tone="error" title="Student issues" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}

      {isLoading ? (
        <Card role="status" className="flex items-center justify-center gap-2 p-12 text-body text-on-surface-variant">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading student issues…
        </Card>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<MessageSquareWarning className="h-5 w-5" aria-hidden />}
          title={status === 'All' ? 'No student issues reported' : `No ${status.toLowerCase()} issues`}
          description={
            status === 'All'
              ? 'Students can report a missing exam, a wrong time or room, or an unreported conflict from My Exam Timetable.'
              : 'Choose another status to see the rest of this period’s reports.'
          }
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((issue) => {
            const draft = drafts[issue.id] ?? { status: issue.status, note: issue.coordinatorNote ?? '' };
            const dirty = draft.status !== issue.status || draft.note.trim() !== (issue.coordinatorNote ?? '');
            return (
              <li key={issue.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={issueStatusTone(issue.status)} dot>
                          {issue.status}
                        </Badge>
                        <Badge tone="neutral">{issue.issueType}</Badge>
                        {issue.courseCode && <Badge tone="indigo">{issue.courseCode}</Badge>}
                      </div>
                      <p className="mt-2 text-body text-on-surface">
                        {issue.student?.fullName ?? 'Student'}
                        {issue.student?.studentId ? (
                          <span className="ml-2 font-mono text-caption text-on-surface-variant">{issue.student.studentId}</span>
                        ) : null}
                        {issue.student?.major ? (
                          <span className="ml-2 text-caption text-on-surface-variant">· {issue.student.major}</span>
                        ) : null}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-body text-on-surface">{issue.description}</p>
                      <p className="mt-1 text-caption text-on-surface-variant">
                        {issue.periodName || period.name} · reported {new Date(issue.createdAt).toLocaleString('en-GB')}
                        {issue.handledBy ? ` · handled by ${issue.handledBy.fullName}` : ''}
                      </p>
                    </div>
                  </div>

                  {canUpdate && (
                    <div className="mt-3 grid gap-3 border-t border-outline-variant pt-3 sm:grid-cols-[180px_1fr_auto] sm:items-end">
                      <Select
                        label="Status"
                        value={draft.status}
                        onChange={(event) =>
                          setDrafts((current) => ({
                            ...current,
                            [issue.id]: { ...draft, status: event.target.value as ExamIssueStatus },
                          }))
                        }
                        options={issueStatuses.map((entry) => ({ value: entry, label: entry }))}
                      />
                      <div>
                        <label
                          htmlFor={`exam-issue-note-${issue.id}`}
                          className="block text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant"
                        >
                          Response note
                        </label>
                        <textarea
                          id={`exam-issue-note-${issue.id}`}
                          value={draft.note}
                          onChange={(event) =>
                            setDrafts((current) => ({
                              ...current,
                              [issue.id]: { ...draft, note: event.target.value },
                            }))
                          }
                          rows={2}
                          maxLength={1000}
                          className="mt-1.5 w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-body text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                          placeholder="What was checked or changed?"
                        />
                      </div>
                      <CustomButton
                        size="sm"
                        icon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
                        isLoading={busyId === issue.id}
                        disabled={!dirty || Boolean(busyId)}
                        onClick={() => void save(issue)}
                      >
                        Update
                      </CustomButton>
                    </div>
                  )}

                  {!canUpdate && issue.coordinatorNote && (
                    <p className="mt-3 border-t border-outline-variant pt-3 text-caption text-on-surface">
                      <span className="font-semibold">Coordinator note:</span> {issue.coordinatorNote}
                    </p>
                  )}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default ExamIssuesPanel;
