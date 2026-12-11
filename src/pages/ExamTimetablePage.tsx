import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarClock,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import PageHeader from '../components/PageHeader';
import StudentExamTimetable from '../components/exam/StudentExamTimetable';
import ExamIssueDialog from '../components/exam/ExamIssueDialog';
import ExamSharePanel from '../components/exam/ExamSharePanel';
import AlertBanner from '../components/ui/AlertBanner';
import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import CustomButton from '../components/ui/CustomButton';
import EmptyState from '../components/ui/EmptyState';
import Select from '../components/ui/Select';
import { ApiError } from '../lib/api';
import {
  fetchAdvisorExamOverview,
  fetchAdvisorStudentExamStatus,
  fetchMyExamIssues,
  fetchMyExamTimetable,
} from '../lib/examService';
import { formatExamDate, issueStatusTone } from '../lib/examDisplay';
import { useSession } from '../hooks/useSession';
import type {
  AdvisorExamOverview,
  ExamIssue,
  StudentExamTimetableResponse,
} from '../lib/types';

interface Notice {
  tone: 'success' | 'error' | 'info';
  message: string;
}

const LoadingCard: React.FC<{ label: string }> = ({ label }) => (
  <Card role="status" className="flex items-center justify-center gap-2 p-16 text-body text-on-surface-variant">
    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
    {label}
  </Card>
);

const StudentOwnTimetable: React.FC = () => {
  const { user } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedPeriodId = searchParams.get('periodId') ?? '';
  const [data, setData] = useState<StudentExamTimetableResponse | null>(null);
  const [issues, setIssues] = useState<ExamIssue[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuesError, setIssuesError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [issueOpen, setIssueOpen] = useState(false);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);
      try {
        const response = await fetchMyExamTimetable(requestedPeriodId || null);
        setData(response);
      } catch (err) {
        setError((err as ApiError).message || 'Could not load your exam timetable.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [requestedPeriodId]
  );

  const loadIssues = useCallback(async () => {
    setIssuesError(null);
    try {
      const response = await fetchMyExamIssues();
      setIssues(response.issues);
    } catch (err) {
      setIssuesError((err as ApiError).message || 'Could not load your reported issues.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadIssues();
  }, [loadIssues]);

  const visiblePeriods = useMemo(
    () => (data?.periods ?? []).filter((period) => period.status === 'Published' || period.publishedVersion > 0),
    [data?.periods]
  );

  const canReport = Boolean(data?.period && data.period.allowStudentIssueReporting !== false);

  const choosePeriod = (periodId: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (periodId) next.set('periodId', periodId);
      else next.delete('periodId');
      return next;
    });
  };

  return (
    <>
      <PageHeader
        title="My exam timetable"
        description="Your published exam dates, rooms and conflict status. Read-only; report a problem if something is wrong."
        meta={
          <div className="flex flex-wrap gap-2">
            <CustomButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="h-4 w-4" aria-hidden />}
              isLoading={isRefreshing}
              onClick={() => {
                void load(true);
                void loadIssues();
              }}
            >
              Refresh
            </CustomButton>
            {canReport && (
              <CustomButton
                size="sm"
                icon={<MessageSquarePlus className="h-4 w-4" aria-hidden />}
                onClick={() => setIssueOpen(true)}
              >
                Report an issue
              </CustomButton>
            )}
          </div>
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
          <AlertBanner tone="error" title="Your exam timetable could not be loaded" onDismiss={() => setError(null)}>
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
        <LoadingCard label="Loading your exam timetable…" />
      ) : data ? (
        <div className="space-y-6">
          {visiblePeriods.length > 1 && (
            <Select
              label="Exam period"
              value={data.period?.id ?? ''}
              onChange={(event) => choosePeriod(event.target.value)}
              options={visiblePeriods.map((period) => ({
                value: period.id,
                label: `${period.name} · ${period.termLabel} · ${formatExamDate(period.startDate)}`,
              }))}
              className="max-w-xl"
            />
          )}

          {!data.period ? (
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" aria-hidden />}
              title="No published exam timetable yet"
              description="Your Coordinator has not published an exam timetable for an open period. You will be notified when version 1 is published."
            />
          ) : (
            <>
              {data.period.allowStudentIssueReporting === false && (
                <AlertBanner tone="info" title="Issue reporting is currently closed">
                  The university has turned off student issue reporting for {data.period.name}. Contact your Advisor if
                  something is wrong.
                </AlertBanner>
              )}
              <StudentExamTimetable data={data} />

              <section aria-labelledby="my-exam-issues-heading" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 id="my-exam-issues-heading" className="text-h3 font-bold text-on-surface">
                      My reports
                    </h2>
                    <p className="mt-0.5 text-caption text-on-surface-variant">
                      Issues you sent to the Coordinator about this exam period.
                    </p>
                  </div>
                  {canReport && (
                    <CustomButton
                      variant="secondary"
                      size="sm"
                      icon={<MessageSquarePlus className="h-4 w-4" aria-hidden />}
                      onClick={() => setIssueOpen(true)}
                    >
                      Report an issue
                    </CustomButton>
                  )}
                </div>

                {issuesError && (
                  <AlertBanner tone="error" onDismiss={() => setIssuesError(null)}>
                    {issuesError}
                  </AlertBanner>
                )}
                {issues.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-outline-variant bg-surface-container-low p-4 text-caption text-on-surface-variant">
                    You have not reported an exam timetable issue.
                  </p>
                ) : (
                  <ul className="divide-y divide-outline-variant overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low">
                    {issues.map((issue) => (
                      <li key={issue.id} className="p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={issueStatusTone(issue.status)} dot>{issue.status}</Badge>
                          <Badge tone="neutral">{issue.issueType}</Badge>
                          {issue.courseCode && <Badge tone="indigo">{issue.courseCode}</Badge>}
                        </div>
                        <p className="mt-2 whitespace-pre-wrap text-body text-on-surface">{issue.description}</p>
                        <p className="mt-1 text-caption text-on-surface-variant">
                          {issue.periodName || data.period?.name || 'Exam period'} · reported {new Date(issue.createdAt).toLocaleDateString('en-GB')}
                          {issue.handledAt ? ` · updated ${new Date(issue.handledAt).toLocaleDateString('en-GB')}` : ''}
                        </p>
                        {issue.coordinatorNote && (
                          <p className="mt-2 rounded-lg border border-outline-variant bg-surface-container-lowest p-2.5 text-caption text-on-surface">
                            <span className="font-semibold">Coordinator note: </span>
                            {issue.coordinatorNote}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {user?.studentType === 'Advising Student' && (
                <ExamSharePanel
                  period={data.period}
                  onNotice={(tone, message) => setNotice({ tone, message })}
                />
              )}
            </>
          )}
        </div>
      ) : null}

      {data && canReport && (
        <ExamIssueDialog
          open={issueOpen}
          data={data}
          onClose={() => setIssueOpen(false)}
          onSubmitted={(message) => {
            setIssueOpen(false);
            setNotice({ tone: 'success', message });
            void loadIssues();
          }}
        />
      )}
    </>
  );
};

const AdvisorOverview: React.FC = () => {
  const { user } = useSession();
  const navigate = useNavigate();
  const [data, setData] = useState<AdvisorExamOverview | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);
    try {
      const response = await fetchAdvisorExamOverview();
      setData(response);
    } catch (err) {
      setError((err as ApiError).message || 'Could not load exam conflict status for students.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const students = data?.students ?? [];
    if (!term) return students;
    return students.filter(
      (student) =>
        student.fullName.toLowerCase().includes(term) ||
        student.studentId.toLowerCase().includes(term) ||
        (student.major ?? '').toLowerCase().includes(term)
    );
  }, [data?.students, search]);

  const totals = useMemo(() => {
    const students = data?.students ?? [];
    return {
      students: students.length,
      withOpen: students.filter((student) => student.openConflicts > 0).length,
      underReview: students.filter((student) => student.underReviewConflicts > 0).length,
    };
  }, [data?.students]);

  const isAdvisor = user?.role === 'Advisor';

  return (
    <>
      <PageHeader
        title={isAdvisor ? 'My students’ exam timetables' : 'Student exam status'}
        description={
          isAdvisor
            ? 'Read-only exam timetable and conflict status for the students assigned to you.'
            : 'Read-only exam conflict overview for every active student.'
        }
        meta={
          <CustomButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="h-4 w-4" aria-hidden />}
            isLoading={isRefreshing}
            onClick={() => void load(true)}
          >
            Refresh
          </CustomButton>
        }
      />

      {error && (
        <div className="mb-4">
          <AlertBanner tone="error" title="Exam status could not be loaded" onDismiss={() => setError(null)}>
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
        <LoadingCard label="Loading student exam status…" />
      ) : !data ? null : data.students.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" aria-hidden />}
          title={isAdvisor ? 'No students assigned to you' : 'No active students'}
          description={
            isAdvisor
              ? 'A Coordinator assigns Advising Students to Advisors. Once students are assigned, their exam status appears here.'
              : 'There are no active student directory records to show.'
          }
        />
      ) : (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-body font-semibold text-on-surface">{data.period?.name ?? 'No open exam period'}</p>
                <p className="mt-0.5 text-caption text-on-surface-variant">
                  {data.period?.termLabel ? `${data.period.termLabel} · ` : ''}
                  {totals.students} student(s) · {totals.withOpen} with open conflicts · {totals.underReview} under review
                </p>
              </div>
              {data.period && <Badge tone="neutral">{data.period.status}</Badge>}
            </div>
          </Card>

          <div className="max-w-lg">
            <label htmlFor="advisor-exam-search" className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
              Search students
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" aria-hidden />
              <input
                id="advisor-exam-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Name, student ID or major"
                className="w-full rounded-lg border border-outline-variant bg-surface-container-lowest py-3 pl-9 pr-3 text-body text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title="No students match this search"
              description="Try a different name, student ID or major."
              action={{ label: 'Clear search', onClick: () => setSearch('') }}
            />
          ) : (
            <Card>
              <div className="hidden grid-cols-[1.4fr_0.8fr_0.7fr_0.7fr_auto] gap-3 border-b border-outline-variant px-4 py-2.5 text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant md:grid">
                <span>Student</span>
                <span>Major / semester</span>
                <span>Open</span>
                <span>Under review</span>
                <span className="text-right">Timetable</span>
              </div>
              <ul className="divide-y divide-outline-variant">
                {filtered.map((student) => (
                  <li
                    key={student.id}
                    className="grid gap-2 p-4 md:grid-cols-[1.4fr_0.8fr_0.7fr_0.7fr_auto] md:items-center md:gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-body font-semibold text-on-surface">{student.fullName}</p>
                      <p className="font-mono text-caption text-on-surface-variant">{student.studentId}</p>
                    </div>
                    <p className="text-caption text-on-surface-variant">
                      {student.major || '—'} · Semester {student.currentSemester ?? '—'}
                    </p>
                    <div>
                      {student.openConflicts > 0 ? (
                        <Badge tone="rose" dot>{student.openConflicts} open</Badge>
                      ) : (
                        <Badge tone="emerald" dot>Clear</Badge>
                      )}
                    </div>
                    <div>
                      <Badge tone={student.underReviewConflicts > 0 ? 'amber' : 'neutral'}>
                        {student.underReviewConflicts} in review
                      </Badge>
                    </div>
                    <div className="md:text-right">
                      <CustomButton
                        variant="secondary"
                        size="sm"
                        icon={<CalendarClock className="h-4 w-4" aria-hidden />}
                        onClick={() => navigate(`/exam-timetable/${student.id}`)}
                      >
                        View timetable
                      </CustomButton>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
};

const StudentDetailTimetable: React.FC<{ studentId: string }> = ({ studentId }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedPeriodId = searchParams.get('periodId') ?? '';
  const [data, setData] = useState<StudentExamTimetableResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);
      try {
        const response = await fetchAdvisorStudentExamStatus(studentId, requestedPeriodId || null);
        setData(response);
      } catch (err) {
        setError((err as ApiError).message || 'Could not load this student’s exam timetable.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [studentId, requestedPeriodId]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const visiblePeriods = useMemo(
    () => (data?.periods ?? []).filter((period) => period.status === 'Published' || period.publishedVersion > 0),
    [data?.periods]
  );

  const choosePeriod = (periodId: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (periodId) next.set('periodId', periodId);
      else next.delete('periodId');
      return next;
    });
  };

  return (
    <>
      <div className="mb-3">
        <Link
          to="/exam-timetable"
          className="inline-flex min-h-11 items-center gap-1.5 text-caption font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to students’ exam timetables
        </Link>
      </div>

      <PageHeader
        title={data?.student?.fullName ?? 'Student exam timetable'}
        description={
          data?.student
            ? `${data.student.studentId} · ${data.student.major} · Semester ${data.student.currentSemester} · read-only`
            : 'Read-only exam timetable and conflict status.'
        }
        meta={
          <CustomButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="h-4 w-4" aria-hidden />}
            isLoading={isRefreshing}
            onClick={() => void load(true)}
          >
            Refresh
          </CustomButton>
        }
      />

      {error && (
        <div className="mb-4">
          <AlertBanner tone="error" title="This exam timetable could not be loaded" onDismiss={() => setError(null)}>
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
        <LoadingCard label="Loading the student’s exam timetable…" />
      ) : data ? (
        !data.period ? (
          <EmptyState
            icon={<CalendarClock className="h-5 w-5" aria-hidden />}
            title="No published exam timetable"
            description="This student has no published exam period to display yet."
          />
        ) : (
          <div className="space-y-5">
            {visiblePeriods.length > 1 && (
              <Select
                label="Exam period"
                value={data.period.id}
                onChange={(event) => choosePeriod(event.target.value)}
                options={visiblePeriods.map((period) => ({
                  value: period.id,
                  label: `${period.name} · ${period.termLabel} · ${formatExamDate(period.startDate)}`,
                }))}
                className="max-w-xl"
              />
            )}
            <StudentExamTimetable data={data} readOnlyLabel="Read-only — Advisors cannot edit or approve schedule changes." />
          </div>
        )
      ) : null}
    </>
  );
};

const ExamTimetablePage: React.FC = () => {
  const { user } = useSession();
  const { studentId } = useParams<{ studentId?: string }>();

  if (studentId) return <StudentDetailTimetable studentId={studentId} />;
  if (user?.role === 'Student') return <StudentOwnTimetable />;
  return <AdvisorOverview />;
};

export default ExamTimetablePage;
