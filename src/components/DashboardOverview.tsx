import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRightLeft, Bell, BookOpen, ClipboardCheck, Contact, Hourglass, Users } from 'lucide-react';
import Avatar, { AvatarStack } from './Avatar';
import Badge, { type BadgeTone } from './ui/Badge';
import Card from './ui/Card';
import { ApiError, apiFetch } from '../lib/api';
import { fetchAdvisingStudents } from '../lib/advisingStudentsService';
import { getPendingWorkDashboard, type PendingWorkDashboardResponse } from '../lib/coordinatorDashboardService';
import { visibleNavItems } from '../lib/navigation';
import { formatRelative } from '../lib/studentsService';
import type { AdvisingStudentsResponse, CourseSummary, EligibleSwapGroupsResponse, SessionUser } from '../lib/types';
import { useUnreadCount } from '../hooks/useUnreadCount';

const messageOf = (reason: unknown) => (reason instanceof ApiError ? reason.message : 'An unexpected error occurred.');

/* ---------- Shared pieces ---------- */

type Tone = 'indigo' | 'sky' | 'amber' | 'rose';

const TILE_TONES: Record<Tone, string> = {
  indigo: 'bg-primary-container text-on-primary-container',
  sky: 'bg-info-container text-info',
  amber: 'bg-warning-container text-warning',
  rose: 'bg-error-container text-error',
};

interface StatCardProps {
  label: string;
  value: number | string;
  detail: string;
  icon: React.ReactNode;
  tone: Tone;
  /** People behind the number; decorative, the number and detail carry the meaning. */
  faces?: string[];
  onClick?: () => void;
}

const StatCard: React.FC<StatCardProps> = ({ label, value, detail, icon, tone, faces, onClick }) => (
  // A whole-card link is a button for keyboard and screen-reader users, not just a mouse target.
  <Card
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onClick={onClick}
    onKeyDown={
      onClick
        ? (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              onClick();
            }
          }
        : undefined
    }
    className={`p-5 ${
      onClick
        ? 'cursor-pointer transition-colors hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
        : ''
    }`}
  >
    <div className="flex items-start justify-between gap-3">
      <p className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">{label}</p>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${TILE_TONES[tone]}`}>{icon}</span>
    </div>
    <p className="mt-1 text-h1 font-bold tracking-tight text-on-surface">{value}</p>
    <div className="mt-2 flex min-h-6 items-center gap-2">
      {faces && faces.length > 0 && <AvatarStack names={faces} />}
      <p className="min-w-0 truncate text-caption text-on-surface-variant">{detail}</p>
    </div>
  </Card>
);

const Panel: React.FC<{ title: string; aside?: React.ReactNode; children: React.ReactNode }> = ({ title, aside, children }) => (
  <Card className="p-0">
    <header className="flex items-center gap-2 border-b border-outline-variant px-5 py-4">
      <h2 className="text-body-lg font-semibold text-on-surface">{title}</h2>
      {aside && <div className="ml-auto text-caption text-on-surface-variant">{aside}</div>}
    </header>
    {children}
  </Card>
);

const Loading: React.FC = () => (
  <p role="status" className="text-body text-on-surface-variant">
    Loading your overview...
  </p>
);

const ErrorNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Card role="alert" className="mb-4 p-4 text-body text-error">
    {children}
  </Card>
);

/* ---------- Coordinator and Administrator ---------- */

interface StatsResponse {
  total: number;
  active: number;
  inactive: number;
  advising: number;
  normal: number;
  waitingOnStudent: number;
}

/** Request groups from /api/coordinator/pending-work that need a staff decision. Completed swaps are left out. */
const REQUEST_TYPES: Record<string, { label: string; tone: BadgeTone; to: string }> = {
  'Normal-Student Group Swaps (Open)': { label: 'Group swap', tone: 'indigo', to: '/coordinator/pending-work' },
  'Advising Slot-Change Requests': { label: 'Slot change', tone: 'sky', to: '/slot-change-review' },
  'Extra-Hours Approval & Settlement Requests': { label: 'Extra hours', tone: 'amber', to: '/extra-hours-requests' },
  'Submitted Graduation Plans': { label: 'Graduation plan', tone: 'emerald', to: '/graduation-plans' },
  'Exit-Exam Requests': { label: 'Exit exam', tone: 'rose', to: '/exit-exam-requests' },
};

/** Advising workflow stages in order, each on a theme role (decisions/008). */
const STAGES: { key: keyof PendingWorkDashboardResponse['advisingStateBreakdown']; label: string; fill: string }[] = [
  { key: 'Draft', label: 'Draft', fill: 'bg-outline' },
  { key: 'Review', label: 'Review', fill: 'bg-info' },
  { key: 'Change-Request', label: 'Change request', fill: 'bg-warning' },
  { key: 'Approval', label: 'Approval', fill: 'bg-primary' },
  { key: 'Settlement', label: 'Settlement', fill: 'bg-tertiary' },
  { key: 'Processing', label: 'Processing', fill: 'bg-success' },
];

const ACTION_LIMIT = 6;

export const StaffOverview: React.FC<{ user: SessionUser }> = ({ user }) => {
  const navigate = useNavigate();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [work, setWork] = useState<PendingWorkDashboardResponse | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([apiFetch<{ stats: StatsResponse }>('/api/students/stats'), getPendingWorkDashboard()]).then(
      ([statsResult, workResult]) => {
        if (cancelled) return;
        const failed: string[] = [];
        if (statsResult.status === 'fulfilled') setStats(statsResult.value.stats);
        else failed.push(`Could not load student counts: ${messageOf(statsResult.reason)}`);
        if (workResult.status === 'fulfilled') setWork(workResult.value);
        else failed.push(`Could not load pending work: ${messageOf(workResult.reason)}`);
        setErrors(failed);
        setIsLoading(false);
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (isLoading) return <Loading />;

  // Staff without access to a request's own page (e.g. Administrators) go to the pending-work board instead.
  const reachable = new Set(visibleNavItems(user.role).map((item) => item.to));
  const actions = (work?.byRequestType ?? [])
    .flatMap((group) => {
      const type = REQUEST_TYPES[group.requestType];
      return type ? group.items.map((item) => ({ ...item, type })) : [];
    })
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const students = work ? [...work.byStudentType['Advising Student'], ...work.byStudentType['Normal Student']] : [];
  const advisors = work?.byAdvisor.filter((group) => group.advisorId) ?? [];
  const unassigned = work?.byAdvisor.find((group) => !group.advisorId)?.students ?? [];
  const busiest = Math.max(1, ...advisors.map((group) => group.students.length));
  const stageCounts = STAGES.map((stage) => ({ ...stage, count: work?.advisingStateBreakdown[stage.key].length ?? 0 }));
  const inWorkflow = stageCounts.reduce((sum, stage) => sum + stage.count, 0);

  return (
    <>
      {errors.map((message) => (
        <ErrorNote key={message}>{message}</ErrorNote>
      ))}

      {stats && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Students"
            value={stats.total}
            detail={`${stats.active} active, ${stats.inactive} inactive`}
            icon={<Users className="h-4 w-4" aria-hidden />}
            tone="indigo"
            faces={students.map((s) => s.fullName)}
            onClick={() => navigate('/students')}
          />
          <StatCard
            label="Advising students"
            value={stats.advising}
            detail={work ? `${unassigned.length} without an advisor` : `${stats.normal} normal students`}
            icon={<Contact className="h-4 w-4" aria-hidden />}
            tone="sky"
            faces={work?.byStudentType['Advising Student'].map((s) => s.fullName)}
          />
          <StatCard
            label="Waiting on a student"
            value={stats.waitingOnStudent}
            detail="Review or slot change pending"
            icon={<Hourglass className="h-4 w-4" aria-hidden />}
            tone="amber"
            onClick={() => navigate('/coordinator/queue?stage=Review')}
          />
          <StatCard
            label="Requests for staff"
            value={actions.length}
            detail={actions.length ? `Oldest ${formatRelative(actions[0].createdAt)}` : 'Nothing waiting'}
            icon={<ClipboardCheck className="h-4 w-4" aria-hidden />}
            tone="rose"
            faces={actions.map((action) => action.studentName)}
            onClick={() => navigate('/coordinator/pending-work')}
          />
        </div>
      )}

      {work && (
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <Panel
            title="Needs action"
            aside={actions.length > ACTION_LIMIT ? `Oldest ${ACTION_LIMIT} of ${actions.length}` : `${actions.length} waiting`}
          >
            {actions.length === 0 ? (
              <p className="px-5 py-8 text-center text-body text-on-surface-variant">Nothing is waiting on staff right now.</p>
            ) : (
              <ul className="divide-y divide-outline-variant">
                {actions.slice(0, ACTION_LIMIT).map((action) => (
                  <li key={action.id} className="flex items-center gap-3 px-5 py-3">
                    <Avatar name={action.studentName} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-semibold text-on-surface">{action.studentName}</span>
                        <Badge tone={action.type.tone}>{action.type.label}</Badge>
                      </p>
                      <p className="truncate text-caption text-on-surface-variant" title={action.detail}>
                        {action.detail}
                      </p>
                    </div>
                    <span className="hidden shrink-0 text-caption text-on-surface-variant sm:block">
                      {formatRelative(action.createdAt)}
                    </span>
                    <Link
                      to={reachable.has(action.type.to) ? action.type.to : '/coordinator/pending-work'}
                      aria-label={`Review ${action.type.label.toLowerCase()} for ${action.studentName}`}
                      className="flex min-h-11 shrink-0 items-center rounded-lg px-3 text-caption font-semibold text-primary ring-1 ring-inset ring-outline-variant hover:bg-surface-container"
                    >
                      Review
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <div className="grid gap-6">
            <Panel title="Advisors" aside={`${work.summary.advisingStudents - unassigned.length} of ${work.summary.advisingStudents} assigned`}>
              <ul className="divide-y divide-outline-variant">
                {advisors.map((group) => (
                  <li key={group.advisorId} className="flex items-center gap-3 px-5 py-3">
                    <Avatar name={group.advisorName} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-on-surface">{group.advisorName}</p>
                      <div className="mt-1 h-1.5 rounded-full bg-surface-container-highest" aria-hidden>
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${(group.students.length / busiest) * 100}%` }}
                        />
                      </div>
                    </div>
                    <span className="shrink-0 text-caption text-on-surface-variant">
                      {group.students.length} {group.students.length === 1 ? 'student' : 'students'}
                    </span>
                  </li>
                ))}
                {unassigned.length > 0 && (
                  <li className="flex items-center gap-3 px-5 py-3">
                    <AvatarStack names={unassigned.map((s) => s.fullName)} size={28} max={3} />
                    <p className="text-body text-on-surface">
                      <span className="font-semibold">{unassigned.length}</span> advising{' '}
                      {unassigned.length === 1 ? 'student has' : 'students have'} no advisor
                    </p>
                  </li>
                )}
                {advisors.length === 0 && unassigned.length === 0 && (
                  <li className="px-5 py-6 text-center text-body text-on-surface-variant">No advising students yet.</li>
                )}
              </ul>
            </Panel>

            <Panel title="Advising workflow" aside={`${inWorkflow} students`}>
              <div className="px-5 py-4">
                {inWorkflow === 0 ? (
                  <p className="text-body text-on-surface-variant">No advising student is in the workflow yet.</p>
                ) : (
                  <>
                    <div className="flex h-3 overflow-hidden rounded-full bg-surface-container-highest" aria-hidden>
                      {stageCounts.map((stage) => (
                        <div key={stage.key} className={stage.fill} style={{ width: `${(stage.count / inWorkflow) * 100}%` }} />
                      ))}
                    </div>
                    <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-caption text-on-surface-variant">
                      {stageCounts.map((stage) => (
                        <li key={stage.key} className="flex items-center gap-2">
                          <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${stage.fill}`} aria-hidden />
                          {stage.label}
                          <span className="ml-auto font-semibold text-on-surface">{stage.count}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </Panel>
          </div>
        </div>
      )}
    </>
  );
};

/* ---------- Advisor ---------- */

export const AdvisorOverview: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<AdvisingStudentsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchAdvisingStudents()
      .then((response) => !cancelled && setData(response))
      .catch((reason: unknown) => !cancelled && setError(`Could not load your students: ${messageOf(reason)}`));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading />;

  const mine = data.students.filter((student) => student.isMine);
  // The workflow names the Advisor as the blocking step when the next move is theirs.
  const waiting = mine.filter((student) => student.blockingStep?.startsWith('Advisor'));

  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label="My students"
          value={data.summary.mine}
          detail="Assigned to you"
          icon={<Users className="h-4 w-4" aria-hidden />}
          tone="indigo"
          faces={mine.map((s) => s.fullName)}
          onClick={() => navigate('/students')}
        />
        <StatCard
          label="Waiting on you"
          value={waiting.length}
          detail={waiting.length ? 'Your move next' : 'Nothing waiting'}
          icon={<Hourglass className="h-4 w-4" aria-hidden />}
          tone="amber"
          faces={waiting.map((s) => s.fullName)}
        />
        <StatCard
          label="All advising students"
          value={data.summary.total}
          detail={`${data.summary.unassigned} without an advisor`}
          icon={<Contact className="h-4 w-4" aria-hidden />}
          tone="sky"
          onClick={() => navigate('/advising-students')}
        />
      </div>

      <div className="mt-6">
        <Panel title="Waiting on you" aside={`${waiting.length} of your ${mine.length} students`}>
          {waiting.length === 0 ? (
            <p className="px-5 py-8 text-center text-body text-on-surface-variant">
              None of your students is waiting on you right now.
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant">
              {waiting.map((student) => (
                <li key={student.id} className="flex items-center gap-3 px-5 py-3">
                  <Avatar name={student.fullName} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-on-surface">{student.fullName}</p>
                    <p className="truncate text-caption text-on-surface-variant">
                      {student.workflowStatus} · {student.blockingStep}
                    </p>
                  </div>
                  <span className="hidden shrink-0 text-caption text-on-surface-variant sm:block">
                    {formatRelative(student.lastUpdateAt)}
                  </span>
                  <Link
                    to={`/students/${student.id}`}
                    aria-label={`Open ${student.fullName}`}
                    className="flex min-h-11 shrink-0 items-center rounded-lg px-3 text-caption font-semibold text-primary ring-1 ring-inset ring-outline-variant hover:bg-surface-container"
                  >
                    Open
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
};

/* ---------- Student ---------- */

interface MyCoursesResponse {
  courses: CourseSummary[];
  totalCreditHours: number;
}

export const StudentOverview: React.FC<{ user: SessionUser }> = ({ user }) => {
  const navigate = useNavigate();
  const { unreadCount, isLoading: isUnreadLoading, error: unreadError } = useUnreadCount();
  const isNormal = user.studentType === 'Normal Student';
  const [courses, setCourses] = useState<MyCoursesResponse | null>(null);
  const [swapGroups, setSwapGroups] = useState<number | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      apiFetch<MyCoursesResponse>('/api/students/my-courses'),
      isNormal ? apiFetch<EligibleSwapGroupsResponse>('/api/students/eligible-swap-groups') : Promise.resolve(null),
    ]).then(([coursesResult, swapResult]) => {
      if (cancelled) return;
      const failed: string[] = [];
      if (coursesResult.status === 'fulfilled') setCourses(coursesResult.value);
      else failed.push(`Could not load registered courses: ${messageOf(coursesResult.reason)}`);
      if (swapResult.status === 'fulfilled') setSwapGroups(swapResult.value?.eligibleGroups.length ?? null);
      else failed.push(`Could not load eligible swap groups: ${messageOf(swapResult.reason)}`);
      setErrors(failed);
      setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isNormal]);

  const pending = (loading: string) => (isLoading ? loading : 'Unavailable');

  return (
    <section aria-labelledby="student-overview-heading">
      <h2 id="student-overview-heading" className="mb-3 text-h3 font-bold text-on-surface">
        Your semester at a glance
      </h2>
      {errors.map((message) => (
        <ErrorNote key={message}>{message}</ErrorNote>
      ))}
      {unreadError && <ErrorNote>Could not load unread notifications: {unreadError}</ErrorNote>}
      <div className={`grid gap-4 sm:grid-cols-2 ${isNormal ? 'lg:grid-cols-3' : ''}`}>
        <StatCard
          label="Registered courses"
          value={courses?.courses.length ?? '—'}
          detail={courses ? `${courses.totalCreditHours} credit hours this term` : pending('Loading current registration...')}
          icon={<BookOpen className="h-4 w-4" aria-hidden />}
          tone="indigo"
          onClick={() => navigate('/my-courses')}
        />
        {isNormal && (
          <StatCard
            label="Eligible swap groups"
            value={swapGroups ?? '—'}
            detail={
              swapGroups === null
                ? pending('Loading eligible groups...')
                : swapGroups === 0
                  ? 'No matching groups right now'
                  : 'Groups with matching course sets'
            }
            icon={<ArrowRightLeft className="h-4 w-4" aria-hidden />}
            tone="sky"
            onClick={() => navigate('/eligible-swap-groups')}
          />
        )}
        <StatCard
          label="Unread notifications"
          value={unreadCount ?? '—'}
          detail={
            unreadCount === null
              ? isUnreadLoading
                ? 'Loading notification count...'
                : 'Unavailable'
              : unreadCount === 0
                ? 'You are all caught up'
                : 'Waiting for your attention'
          }
          icon={<Bell className="h-4 w-4" aria-hidden />}
          tone="amber"
          onClick={() => navigate('/notifications')}
        />
      </div>
    </section>
  );
};
