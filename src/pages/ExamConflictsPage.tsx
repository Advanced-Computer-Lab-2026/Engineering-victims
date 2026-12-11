import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, CalendarPlus, Loader2, Play, Send } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import AlertBanner from '../components/ui/AlertBanner';
import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import CustomButton from '../components/ui/CustomButton';
import EmptyState from '../components/ui/EmptyState';
import FilterTabs from '../components/FilterTabs';
import Select from '../components/ui/Select';
import ExamPeriodDialog from '../components/exam/ExamPeriodDialog';
import ExamTimetablePanel from '../components/exam/ExamTimetablePanel';
import ExamConflictsPanel from '../components/exam/ExamConflictsPanel';
import ExamChangeRequestsPanel from '../components/exam/ExamChangeRequestsPanel';
import ExamIssuesPanel from '../components/exam/ExamIssuesPanel';
import ExamHistoryPanel from '../components/exam/ExamHistoryPanel';
import { ApiError } from '../lib/api';
import {
  fetchExamMeta,
  fetchExamPeriods,
  publishExamPeriod,
  runExamConflictScan,
} from '../lib/examService';
import { formatExamDate, periodStatusTone } from '../lib/examDisplay';
import { useSession } from '../hooks/useSession';
import type { ExamMeta, ExamPeriod } from '../lib/types';

const TABS = [
  { value: 'timetable', label: 'Timetable' },
  { value: 'conflicts', label: 'Conflicts' },
  { value: 'requests', label: 'Change requests' },
  { value: 'issues', label: 'Student issues' },
  { value: 'history', label: 'History & policy' },
];

interface PublishConflict {
  id: string;
  student: string;
  courses: string[];
  status: string;
  conflictType: string;
}

interface Notice {
  tone: 'success' | 'error' | 'info';
  message: string;
}

const ExamConflictsPage: React.FC = () => {
  const { user } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const role = user?.role ?? null;
  const canResolve = role === 'Coordinator';
  const canManageRooms = role === 'Coordinator' || role === 'Administrator';

  const [periods, setPeriods] = useState<ExamPeriod[]>([]);
  const [meta, setMeta] = useState<ExamMeta | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [tab, setTab] = useState('timetable');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isScanning, setIsScanning] = useState(false);
  const [periodDialogOpen, setPeriodDialogOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishSummary, setPublishSummary] = useState('');
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishConflicts, setPublishConflicts] = useState<PublishConflict[]>([]);
  const [isPublishing, setIsPublishing] = useState(false);

  const requestedPeriodId = searchParams.get('periodId') ?? '';

  const applyPeriods = useCallback(
    (nextPeriods: ExamPeriod[], preferredId: string) => {
      setPeriods(nextPeriods);
      const preferred =
        nextPeriods.find((period) => period.id === preferredId) ??
        nextPeriods.find((period) => period.status === 'Published') ??
        nextPeriods.find((period) => period.status === 'Draft') ??
        nextPeriods[0] ??
        null;
      setSelectedId(preferred?.id ?? '');
      return preferred;
    },
    []
  );

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [metaResponse, periodResponse] = await Promise.all([fetchExamMeta(), fetchExamPeriods()]);
      setMeta(metaResponse);
      applyPeriods(periodResponse.periods, requestedPeriodId);
    } catch (err) {
      setError((err as ApiError).message || 'Could not load the exam workspace.');
    } finally {
      setIsLoading(false);
    }
  }, [applyPeriods, requestedPeriodId]);

  useEffect(() => {
    void load();
    // Only on first mount: the selected period is already in the URL anyway.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedPeriod = periods.find((period) => period.id === selectedId) ?? null;

  const updatePeriod = useCallback((updated: ExamPeriod) => {
    setPeriods((current) => current.map((period) => (period.id === updated.id ? updated : period)));
  }, []);

  const choosePeriod = (periodId: string) => {
    setSelectedId(periodId);
    setNotice(null);
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (periodId) next.set('periodId', periodId);
      else next.delete('periodId');
      return next;
    });
  };

  const refreshMeta = useCallback(async () => {
    try {
      const response = await fetchExamMeta();
      setMeta(response);
    } catch (err) {
      setNotice({ tone: 'error', message: (err as ApiError).message || 'Could not refresh rooms.' });
    }
  }, []);

  const scan = async () => {
    if (!selectedPeriod) return;
    setIsScanning(true);
    setNotice(null);
    try {
      const response = await runExamConflictScan(selectedPeriod.id);
      updatePeriod(response.period);
      setRefreshKey((key) => key + 1);
      const summary = response.summary;
      setNotice({
        tone: summary && summary.openConflicts > 0 ? 'info' : 'success',
        message: summary
          ? `Scan finished: ${summary.openConflicts} unresolved conflict(s), ${summary.resolvedConflicts} resolved, ${summary.operationalWarnings} operational warning(s).`
          : 'Conflict scan finished.',
      });
    } catch (err) {
      setNotice({ tone: 'error', message: (err as ApiError).message || 'The conflict scan failed.' });
    } finally {
      setIsScanning(false);
    }
  };

  const closePublish = () => {
    if (isPublishing) return;
    setPublishOpen(false);
    setPublishError(null);
    setPublishConflicts([]);
  };

  const publish = async () => {
    if (!selectedPeriod) return;
    setIsPublishing(true);
    setPublishError(null);
    setPublishConflicts([]);
    try {
      const response = await publishExamPeriod(selectedPeriod.id, publishSummary.trim());
      updatePeriod(response.period);
      setRefreshKey((key) => key + 1);
      setPublishOpen(false);
      setPublishSummary('');
      setNotice({
        tone: 'success',
        message: `Published version ${response.version.versionNumber} with ${response.version.eventsCount} exam(s). Students and Advisors have been notified.`,
      });
    } catch (err) {
      const apiError = err as ApiError;
      const data = apiError.data as { conflicts?: PublishConflict[] } | undefined;
      setPublishError(apiError.message || 'Could not publish this exam period.');
      setPublishConflicts(data?.conflicts ?? []);
    } finally {
      setIsPublishing(false);
    }
  };

  const policyLine = useMemo(() => {
    if (!selectedPeriod) return '';
    const policy = selectedPeriod.policy;
    return `Rest gap ${policy.minRestGapMinutes} min · ${
      policy.maxExamsPerDay == null ? 'No daily exam limit' : `${policy.maxExamsPerDay} exam(s) per day`
    }`;
  }, [selectedPeriod]);

  return (
    <>
      <PageHeader
        title="Exam conflicts"
        description="Import the sitting, detect conflicts across every enrolled student, resolve or override them, and publish a versioned timetable."
        meta={
          canResolve ? (
            <CustomButton
              variant="secondary"
              size="sm"
              icon={<CalendarPlus className="h-4 w-4" aria-hidden />}
              onClick={() => setPeriodDialogOpen(true)}
            >
              New period
            </CustomButton>
          ) : undefined
        }
      />

      {notice && (
        <div className="mb-4">
          <AlertBanner tone={notice.tone} onDismiss={() => setNotice(null)}>
            {notice.message}
          </AlertBanner>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <AlertBanner tone="error" title="The exam workspace could not be loaded" onDismiss={() => setError(null)}>
            {error}
            <div className="mt-2">
              <CustomButton variant="secondary" size="sm" onClick={() => void load()}>
                Try again
              </CustomButton>
            </div>
          </AlertBanner>
        </div>
      )}

      {isLoading ? (
        <Card role="status" className="flex items-center justify-center gap-2 p-16 text-body text-on-surface-variant">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading exam periods…
        </Card>
      ) : !meta ? null : periods.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-5 w-5" aria-hidden />}
          title="No exam periods yet"
          description={
            canResolve
              ? 'Create a period first. It sets the date window, the academic term and the conflict policy every exam is checked against.'
              : 'A Coordinator needs to create the first exam period before a timetable can be managed.'
          }
          action={canResolve ? { label: 'Create an exam period', onClick: () => setPeriodDialogOpen(true) } : undefined}
        />
      ) : selectedPeriod ? (
        <div className="space-y-5">
          <Card className="p-4">
            <div className="flex flex-wrap items-end gap-3">
              <Select
                label="Exam period"
                value={selectedId}
                onChange={(event) => choosePeriod(event.target.value)}
                options={periods.map((period) => ({
                  value: period.id,
                  label: `${period.name} · ${period.termLabel} · ${period.status}`,
                }))}
                className="min-w-[280px] flex-1"
              />
              <div className="flex flex-1 flex-wrap items-center gap-2 pb-1">
                <Badge tone={periodStatusTone(selectedPeriod.status)} dot>
                  {selectedPeriod.status}
                </Badge>
                <Badge tone="neutral">{selectedPeriod.examType}</Badge>
                <span className="text-caption text-on-surface-variant">
                  {formatExamDate(selectedPeriod.startDate)} – {formatExamDate(selectedPeriod.endDate)}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {canResolve && (
                  <CustomButton
                    variant="secondary"
                    size="sm"
                    icon={<Play className="h-4 w-4" aria-hidden />}
                    isLoading={isScanning}
                    onClick={() => void scan()}
                  >
                    Run scan
                  </CustomButton>
                )}
                {canResolve && (
                  <CustomButton
                    size="sm"
                    icon={<Send className="h-4 w-4" aria-hidden />}
                    onClick={() => {
                      setPublishError(null);
                      setPublishConflicts([]);
                      setPublishOpen(true);
                    }}
                  >
                    Publish timetable
                  </CustomButton>
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-outline-variant pt-3 text-caption text-on-surface-variant">
              <span>{policyLine}</span>
              <span>Version {selectedPeriod.publishedVersion || 'not published'}</span>
              <span>
                {selectedPeriod.lastScanAt
                  ? `Last scan ${new Date(selectedPeriod.lastScanAt).toLocaleString('en-GB')}`
                  : 'No conflict scan yet'}
              </span>
              {selectedPeriod.lastScanSummary && (
                <span>
                  {selectedPeriod.lastScanSummary.openConflicts} unresolved ·{' '}
                  {selectedPeriod.lastScanSummary.resolvedConflicts} resolved ·{' '}
                  {selectedPeriod.lastScanSummary.overriddenConflicts} overridden
                </span>
              )}
            </div>
          </Card>

          <FilterTabs
            label="Exam workspace sections"
            value={tab}
            onChange={setTab}
            tabs={TABS}
          />

          {tab === 'timetable' && (
            <ExamTimetablePanel
              period={selectedPeriod}
              meta={meta}
              canManage={canResolve}
              canManageRooms={canManageRooms}
              onChanged={() => setRefreshKey((key) => key + 1)}
              onRefreshMeta={() => void refreshMeta()}
              onNotice={(tone, message) => setNotice({ tone, message })}
            />
          )}

          {tab === 'conflicts' && (
            <ExamConflictsPanel
              period={selectedPeriod}
              meta={meta}
              canResolve={canResolve}
              refreshKey={refreshKey}
              isScanning={isScanning}
              onScan={() => void scan()}
            />
          )}

          {tab === 'requests' && (
            <ExamChangeRequestsPanel
              period={selectedPeriod}
              canDecide={canResolve}
              refreshKey={refreshKey}
              onChanged={() => setRefreshKey((key) => key + 1)}
              onNotice={(tone, message) => setNotice({ tone, message })}
            />
          )}

          {tab === 'issues' && (
            <ExamIssuesPanel
              period={selectedPeriod}
              canUpdate={canResolve}
              refreshKey={refreshKey}
              onNotice={(tone, message) => setNotice({ tone, message })}
            />
          )}

          {tab === 'history' && (
            <ExamHistoryPanel
              period={selectedPeriod}
              canEditPolicy={canManageRooms}
              refreshKey={refreshKey}
              onPeriodUpdated={updatePeriod}
              onNotice={(tone, message) => setNotice({ tone, message })}
            />
          )}
        </div>
      ) : null}

      {meta && (
        <ExamPeriodDialog
          open={periodDialogOpen}
          meta={meta}
          onClose={() => setPeriodDialogOpen(false)}
          onSaved={(period) => {
            setPeriodDialogOpen(false);
            const next = [...periods, period].sort((a, b) => b.startDate.localeCompare(a.startDate));
            setPeriods(next);
            choosePeriod(period.id);
            setNotice({ tone: 'success', message: `${period.name} created. Add exams, then run a conflict scan.` });
          }}
        />
      )}

      <ConfirmDialog
        open={publishOpen}
        tone="warning"
        title={`Publish ${selectedPeriod?.name ?? 'exam period'}?`}
        confirmLabel={`Publish version ${(selectedPeriod?.publishedVersion ?? 0) + 1}`}
        isLoading={isPublishing}
        confirmDisabled={publishSummary.trim().length < 3}
        onConfirm={() => void publish()}
        onCancel={closePublish}
        message={
          <div className="space-y-3">
            <p>
              Publishing freezes a snapshot for students, marks the version as official and notifies every enrolled student
              and their Advisor. Mandatory conflicts must be resolved or overridden first.
            </p>
            <label htmlFor="exam-publish-summary" className="block text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
              What changed in this version? (required)
            </label>
            <textarea
              id="exam-publish-summary"
              value={publishSummary}
              onChange={(event) => setPublishSummary(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder="e.g. First published sitting; CSEN 301 moved to 12 January to clear the overlap."
              className="w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-body text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
            />
            {publishError && (
              <AlertBanner tone="error" title="Publishing was blocked">
                {publishError}
                {publishConflicts.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4">
                    {publishConflicts.map((conflict) => (
                      <li key={conflict.id}>
                        {conflict.student}: {conflict.courses.join(' / ')} · {conflict.conflictType.replace(/_/g, ' ').toLowerCase()} ·{' '}
                        {conflict.status}
                      </li>
                    ))}
                  </ul>
                )}
                {publishConflicts.length > 0 && (
                  <p className="mt-2">
                    Close this dialog and resolve the remaining conflicts or record an authorized override in the Conflicts
                    tab.
                  </p>
                )}
              </AlertBanner>
            )}
          </div>
        }
      />
    </>
  );
};

export default ExamConflictsPage;
