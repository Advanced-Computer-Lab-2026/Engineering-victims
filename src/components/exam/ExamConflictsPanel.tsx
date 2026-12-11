import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RotateCcw, Search, SearchX, Users } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { fetchExamConflicts } from '../../lib/examService';
import {
  conflictTypeLabel,
  formatExamDate,
  plural,
  severityTone,
} from '../../lib/examDisplay';
import type {
  ExamConflictGroup,
  ExamConflictStatus,
  ExamConflictType,
  ExamMeta,
  ExamOperationalWarning,
  ExamPeriod,
  ExamScanSummary,
} from '../../lib/types';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import CustomButton from '../ui/CustomButton';
import EmptyState from '../ui/EmptyState';
import Select from '../ui/Select';
import ExamConflictDrawer from './ExamConflictDrawer';

interface ExamConflictsPanelProps {
  period: ExamPeriod;
  meta: ExamMeta;
  canResolve: boolean;
  refreshKey: number;
  isScanning: boolean;
  onScan: () => void;
}

const STATUS_OPTIONS: ExamConflictStatus[] = ['Open', 'Under Review', 'Resolved', 'Overridden', 'Outdated'];
const TYPE_OPTIONS: ExamConflictType[] = ['DIRECT_OVERLAP', 'INSUFFICIENT_GAP', 'SAME_DAY_LIMIT'];

const warningTone = (warning: ExamOperationalWarning) =>
  warning.severity === 'High' ? ('error' as const) : warning.severity === 'Medium' ? ('info' as const) : ('neutral' as const);

const ExamConflictsPanel: React.FC<ExamConflictsPanelProps> = ({
  period,
  meta,
  canResolve,
  refreshKey,
  isScanning,
  onScan,
}) => {
  const [groups, setGroups] = useState<ExamConflictGroup[]>([]);
  const [summary, setSummary] = useState<ExamScanSummary | null>(period.lastScanSummary);
  const [warnings, setWarnings] = useState<ExamOperationalWarning[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [conflictType, setConflictType] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<ExamConflictGroup | null>(null);
  const latestRequest = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(
    async (refresh = false) => {
      const requestId = ++latestRequest.current;
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);
      try {
        const response = await fetchExamConflicts(period.id, { status, conflictType, search });
        if (requestId !== latestRequest.current) return;
        setGroups(response.grouped);
        setSummary(response.summary);
        setWarnings(response.operationalWarnings);
        setSelectedGroup((current) =>
          current ? response.grouped.find((group) => group.groupKey === current.groupKey) ?? null : null
        );
      } catch (err) {
        if (requestId !== latestRequest.current) return;
        setError((err as ApiError).message || 'Could not load exam conflicts.');
      } finally {
        if (requestId === latestRequest.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [period.id, status, conflictType, search]
  );

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const isFiltered = Boolean(status || conflictType || search);
  const totals = useMemo(() => {
    const open = groups.reduce((sum, group) => sum + group.openCount, 0);
    const review = groups.reduce((sum, group) => sum + group.underReviewCount, 0);
    const students = new Set(
      groups.flatMap((group) => group.affectedStudents.map((entry) => entry.student?.id).filter(Boolean))
    );
    return { open, review, students: students.size };
  }, [groups]);

  const clearFilters = () => {
    setStatus('');
    setConflictType('');
    setSearchInput('');
    setSearch('');
  };

  return (
    <section aria-labelledby="exam-conflicts-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="exam-conflicts-heading" className="text-h3 font-bold text-on-surface">
            Detected conflicts
          </h2>
          <p className="mt-0.5 text-caption text-on-surface-variant">
            Grouped by exam pair so one resolution covers every affected student.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CustomButton
            variant="secondary"
            size="sm"
            icon={<RotateCcw className="h-4 w-4" aria-hidden />}
            isLoading={isRefreshing}
            onClick={() => void load(true)}
          >
            Refresh
          </CustomButton>
          {canResolve && (
            <CustomButton
              size="sm"
              variant="secondary"
              icon={<Search className="h-4 w-4" aria-hidden />}
              isLoading={isScanning}
              onClick={onScan}
            >
              Run conflict scan
            </CustomButton>
          )}
        </div>
      </div>

      {summary && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: 'Students scanned', value: summary.totalStudentsScanned },
            { label: 'Unresolved conflicts', value: summary.openConflicts, tone: summary.openConflicts > 0 ? 'rose' : 'emerald' },
            { label: 'Resolved', value: summary.resolvedConflicts, tone: 'emerald' },
            { label: 'Overridden', value: summary.overriddenConflicts, tone: 'sky' },
          ].map((item) => (
            <Card key={item.label} className="p-4">
              <p className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">{item.label}</p>
              <p className="mt-1 text-h2 font-bold tabular-nums text-on-surface">{item.value}</p>
              {item.tone && (
                <Badge tone={item.tone as 'rose' | 'emerald' | 'sky'} dot className="mt-2">
                  {item.tone === 'rose' ? 'Needs attention' : item.tone === 'sky' ? 'Accepted exception' : 'Cleared'}
                </Badge>
              )}
            </Card>
          ))}
        </div>
      )}

      {!summary && !isLoading && (
        <AlertBanner tone="info" title="No conflict scan has run yet">
          Add exam events, then run a scan to check every active student’s full exam timetable.
          {canResolve && (
            <div className="mt-2">
              <CustomButton size="sm" variant="secondary" isLoading={isScanning} onClick={onScan}>
                Run the first scan
              </CustomButton>
            </div>
          )}
        </AlertBanner>
      )}

      {warnings.length > 0 && (
        <div className="space-y-2">
          {warnings.slice(0, 4).map((warning, index) => (
            <AlertBanner key={`${warning.type}-${warning.examId}-${index}`} tone={warningTone(warning)} title={warning.type.replace(/_/g, ' ').toLowerCase()}>
              {warning.message}
            </AlertBanner>
          ))}
          {warnings.length > 4 && (
            <p className="text-caption text-on-surface-variant">
              {warnings.length - 4} more operational warning(s) are included in the scan summary.
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[200px] flex-1">
          <label htmlFor="exam-conflict-search" className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
            Search student or course
          </label>
          <div className="relative mt-1.5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" aria-hidden />
            <input
              id="exam-conflict-search"
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Name, student ID, course code or course name"
              className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest py-3 pl-9 pr-3 text-body text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>
        </div>
        <Select
          label="Status"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          options={STATUS_OPTIONS.map((value) => ({ value, label: value }))}
          placeholder="All statuses"
          className="w-44"
        />
        <Select
          label="Conflict type"
          value={conflictType}
          onChange={(event) => setConflictType(event.target.value)}
          options={TYPE_OPTIONS.map((value) => ({ value, label: conflictTypeLabel(value) }))}
          placeholder="All types"
          className="w-56"
        />
        {isFiltered && (
          <CustomButton variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </CustomButton>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-caption text-on-surface-variant">
        <Badge tone="neutral">{plural(groups.length, 'conflict group')}</Badge>
        <span>{totals.open} open · {totals.review} under review · {totals.students} distinct students</span>
      </div>

      {error && (
        <AlertBanner tone="error" title="Conflicts could not be loaded" onDismiss={() => setError(null)}>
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
          Loading conflict groups…
        </Card>
      ) : groups.length === 0 ? (
        isFiltered ? (
          <EmptyState
            icon={<SearchX className="h-5 w-5" aria-hidden />}
            title="No conflicts match these filters"
            description="Clear the filters to see the full conflict list for this exam period."
            action={{ label: 'Clear filters', onClick: clearFilters }}
          />
        ) : (
          <EmptyState
            icon={<Users className="h-5 w-5" aria-hidden />}
            title="No student conflicts detected"
            description={
              summary
                ? 'Every matched student can sit their exams without an overlap or a rest-gap violation under the current policy.'
                : 'Run a conflict scan after adding exams to check every active student’s timetable.'
            }
            action={canResolve && !summary ? { label: 'Run conflict scan', onClick: onScan } : undefined}
          />
        )
      ) : (
        <ul className="space-y-3">
          {groups.map((group) => (
            <li key={group.groupKey}>
              <Card className="p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={severityTone(group.severity)} dot>
                        {group.severity}
                      </Badge>
                      <Badge tone="neutral">{conflictTypeLabel(group.conflictType)}</Badge>
                      {group.isMandatory && <Badge tone="rose">Mandatory</Badge>}
                    </div>
                    <p className="mt-2 text-body font-semibold text-on-surface">
                      {group.exams.map((exam) => `${exam.courseCode} (${exam.startTime}–${exam.endTime})`).join('  ·  ')}
                    </p>
                    <p className="mt-0.5 text-caption text-on-surface-variant">
                      {formatExamDate(group.exams[0]?.examDate ?? '')} ·{' '}
                      {group.exams.map((exam) => `Room ${exam.roomCode}`).join(' / ')}
                    </p>
                    <p className="mt-2 text-caption text-on-surface-variant">
                      {group.affectedStudents
                        .slice(0, 4)
                        .map((entry) => entry.student?.fullName ?? 'Student')
                        .join(', ')}
                      {group.affectedStudents.length > 4 ? ` and ${group.affectedStudents.length - 4} more` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {group.openCount > 0 && <Badge tone="rose">{group.openCount} open</Badge>}
                      {group.underReviewCount > 0 && <Badge tone="amber">{group.underReviewCount} in review</Badge>}
                      {group.resolvedCount > 0 && <Badge tone="emerald">{group.resolvedCount} resolved</Badge>}
                      {group.overriddenCount > 0 && <Badge tone="sky">{group.overriddenCount} overridden</Badge>}
                    </div>
                    <CustomButton variant="secondary" size="sm" onClick={() => setSelectedGroup(group)}>
                      View and resolve
                    </CustomButton>
                  </div>
                </div>
                <p className="mt-3 flex items-start gap-1.5 border-t border-outline-variant pt-3 text-caption text-on-surface-variant">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                  {group.affectedStudents.length} student record(s) share this exam combination. Statuses:{' '}
                  {[...new Set(group.affectedStudents.map((entry) => entry.status))].join(', ')}.
                </p>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <ExamConflictDrawer
        group={selectedGroup}
        meta={meta}
        canResolve={canResolve}
        onClose={() => setSelectedGroup(null)}
        onChanged={() => void load(true)}
      />
    </section>
  );
};

export default ExamConflictsPanel;
