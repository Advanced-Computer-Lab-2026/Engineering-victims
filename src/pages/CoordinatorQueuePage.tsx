import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, ClipboardList, Inbox, LayoutDashboard, Loader2, Search, UserRound, X } from 'lucide-react';
import Avatar from '../components/Avatar';
import FilterTabs from '../components/FilterTabs';
import PageHeader from '../components/PageHeader';
import WorkflowSteps from '../components/WorkflowSteps';
import AlertBanner from '../components/ui/AlertBanner';
import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import CustomButton from '../components/ui/CustomButton';
import EmptyState from '../components/ui/EmptyState';
import StatusPill from '../components/ui/StatusPill';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useSession } from '../hooks/useSession';
import type { ApiError } from '../lib/api';
import {
  getPendingWorkDashboard,
  type PendingWorkDashboardResponse,
  type PendingWorkStudent,
} from '../lib/coordinatorDashboardService';
import { formatDate, formatRelative } from '../lib/studentsService';

/**
 * Advising stages in workflow order, keyed as the pending-work API groups them.
 * Extra-hours approval opens first: it is the stage waiting on a Coordinator.
 */
const STAGES = [
  { value: 'Approval', label: 'Extra-hours approval' },
  { value: 'Review', label: 'Student review' },
  { value: 'Change-Request', label: 'Slot-change request' },
  { value: 'Settlement', label: 'Payment' },
  { value: 'Draft', label: 'Draft' },
  { value: 'Processing', label: 'Processing' },
] as const;

type Breakdown = PendingWorkDashboardResponse['advisingStateBreakdown'];
type Stage = keyof Breakdown;

/** The detail sits beside the list from this width; below it, it opens as a drawer. */
const WIDE = '(min-width: 1024px)';

export default function CoordinatorQueuePage() {
  const navigate = useNavigate();
  const { user } = useSession();
  const [params, setParams] = useSearchParams();
  const stage: Stage = STAGES.find((entry) => entry.value === params.get('stage'))?.value ?? 'Approval';

  const [breakdown, setBreakdown] = useState<Breakdown | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isWide, setIsWide] = useState(() => window.matchMedia(WIDE).matches);

  const load = () => {
    setLoading(true);
    setError(null);
    getPendingWorkDashboard()
      .then((response) => setBreakdown(response.advisingStateBreakdown))
      .catch((err: ApiError) => setError(err.message || 'Failed to load the approval queue'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const update = () => setIsWide(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const term = search.trim().toLowerCase();
  // Longest waiting first.
  const rows = (breakdown?.[stage] ?? [])
    .filter((student) => !term || [student.fullName, student.studentId, student.email].some((value) => value.toLowerCase().includes(term)))
    .sort((a, b) => new Date(a.lastUpdateAt).getTime() - new Date(b.lastUpdateAt).getTime());
  // Wide screens always show one record beside the list; narrow ones open it on request.
  const selected = rows.find((student) => student.id === selectedId) ?? (isWide ? rows[0] : undefined);

  const panel = selected && (
    <StudentPanel
      student={selected}
      onNavigate={navigate}
      canReviewExtraHours={stage === 'Approval' && user?.role === 'Coordinator'}
    />
  );

  return (
    <>
      <PageHeader
        title="Approval Queue"
        description="Advising students by workflow stage. Extra-hours approval is the stage waiting on a Coordinator."
        meta={
          <CustomButton
            variant="secondary"
            size="sm"
            onClick={() => navigate('/coordinator/pending-work')}
            icon={<LayoutDashboard className="h-4 w-4" aria-hidden />}
          >
            Pending-Work Dashboard
          </CustomButton>
        }
      />

      {error && (
        <div className="mb-4">
          <AlertBanner tone="error" title="Could not load the queue" onDismiss={() => setError(null)}>
            {error}
          </AlertBanner>
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <FilterTabs
          label="Workflow stage"
          value={stage}
          onChange={(value) => {
            setParams({ stage: value }, { replace: true });
            setSelectedId(null);
          }}
          tabs={STAGES.map((entry) => ({ value: entry.value, label: entry.label, count: breakdown?.[entry.value].length }))}
        />
        <div className="relative xl:w-80">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant"
            aria-hidden
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, ID or email"
            aria-label="Search this stage"
            className="w-full rounded-lg border border-outline-variant bg-surface-container-low py-2.5 pl-9 pr-3 text-body text-on-surface placeholder:text-on-surface-variant transition-colors hover:border-outline focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
      </div>

      {loading ? (
        <Card role="status" className="flex items-center justify-center gap-2 p-16 text-body text-on-surface-variant">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading the queue...
        </Card>
      ) : !breakdown ? (
        !error && (
          <EmptyState
            icon={<Inbox className="h-5 w-5" />}
            title="The queue could not be loaded"
            description="The last request failed, so no students are shown."
            action={{ label: 'Try again', onClick: load }}
          />
        )
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<Inbox className="h-5 w-5" />}
          title={term ? 'No students match this search' : 'Nobody is at this stage'}
          description={term ? 'Try another name, ID or email.' : 'Pick another stage above to see who is waiting there.'}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <Card tone="raised" className="overflow-hidden">
            <ul className="divide-y divide-outline-variant" aria-label={`${STAGES.find((entry) => entry.value === stage)?.label} students`}>
              {rows.map((student) => (
                <li key={student.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(student.id)}
                    aria-current={selected?.id === student.id ? 'true' : undefined}
                    aria-haspopup={isWide ? undefined : 'dialog'}
                    className={`flex min-h-11 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${
                      selected?.id === student.id ? 'bg-surface-container' : ''
                    }`}
                  >
                    <Avatar name={student.fullName} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-on-surface">{student.fullName}</span>
                      <span className="block text-caption text-on-surface-variant">
                        {student.studentId} · {student.major} · Semester {student.currentSemester}
                      </span>
                    </span>
                    <span className="hidden shrink-0 text-right text-caption sm:block">
                      <span className="block text-on-surface">{student.assignedAdvisor?.fullName ?? 'No advisor'}</span>
                      <span className="block text-on-surface-variant" title={formatDate(student.lastUpdateAt)}>
                        {formatRelative(student.lastUpdateAt)}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          {panel &&
            (isWide ? (
              <Card tone="raised" className="sticky top-0 p-5">
                {panel}
              </Card>
            ) : (
              <QueueDrawer label={`${selected.fullName}, queue details`} onClose={() => setSelectedId(null)}>
                {panel}
              </QueueDrawer>
            ))}
        </div>
      )}
    </>
  );
}

interface StudentPanelProps {
  student: PendingWorkStudent;
  onNavigate: (to: string) => void;
  canReviewExtraHours: boolean;
}

const StudentPanel: React.FC<StudentPanelProps> = ({ student, onNavigate, canReviewExtraHours }) => (
  <>
    <div className="flex items-center gap-3">
      <Avatar name={student.fullName} size={48} />
      <div className="min-w-0">
        <h2 className="text-h3 font-bold text-on-surface">{student.fullName}</h2>
        <p className="break-words text-caption text-on-surface-variant">
          {student.studentId} · {student.email}
        </p>
      </div>
    </div>

    <div className="mt-3 flex flex-wrap items-center gap-2">
      <StatusPill state={student.isActive ? 'active' : 'inactive'} workflowStatus={student.workflowStatus} />
      {student.awaitingRequest !== 'None' && <Badge tone="amber">{student.awaitingRequest}</Badge>}
    </div>

    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
      {[
        ['Major', `${student.major}, semester ${student.currentSemester}`],
        ['Group', student.studyGroup ?? 'None'],
        ['Standing', student.academicStanding],
        ['Last update', formatDate(student.lastUpdateAt)],
      ].map(([label, value]) => (
        <div key={label}>
          <dt className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">{label}</dt>
          <dd className="mt-0.5 text-body text-on-surface">{value}</dd>
        </div>
      ))}
    </dl>

    <h3 className="mt-5 text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">Workflow</h3>
    <div className="mt-2">
      <WorkflowSteps
        workflowStatus={student.workflowStatus}
        studentName={student.fullName}
        advisorName={student.assignedAdvisor?.fullName ?? null}
      />
    </div>

    <div className="mt-5 flex flex-wrap gap-2">
      {canReviewExtraHours && (
        <CustomButton
          variant="primary"
          size="sm"
          onClick={() => onNavigate('/extra-hours-requests')}
          icon={<ClipboardList className="h-4 w-4" aria-hidden />}
        >
          Review extra hours
        </CustomButton>
      )}
      <CustomButton
        variant="secondary"
        size="sm"
        onClick={() => onNavigate(`/students/${student.id}`)}
        icon={<UserRound className="h-4 w-4" aria-hidden />}
      >
        Open record
      </CustomButton>
      <CustomButton
        variant="secondary"
        size="sm"
        onClick={() => onNavigate(`/schedule/${student.id}`)}
        icon={<CalendarDays className="h-4 w-4" aria-hidden />}
      >
        Weekly schedule
      </CustomButton>
    </div>
  </>
);

/** Below 1024 px the detail slides in from the right; Escape, the scrim and Close all dismiss it. */
const QueueDrawer: React.FC<{ label: string; onClose: () => void; children: React.ReactNode }> = ({
  label,
  onClose,
  children,
}) => {
  const trapRef = useFocusTrap<HTMLDivElement>(true);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-modal flex justify-end">
      <div className="scrim absolute inset-0" onClick={onClose} aria-hidden />
      <div
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="relative h-full w-full max-w-md overflow-y-auto bg-surface-container-lowest p-5 shadow-elevation-3"
      >
        <div className="mb-2 flex justify-end">
          <CustomButton
            variant="ghost"
            size="sm"
            className="w-11 !px-0"
            onClick={onClose}
            aria-label="Close"
            icon={<X className="h-4 w-4" aria-hidden />}
          />
        </div>
        {children}
      </div>
    </div>
  );
};
