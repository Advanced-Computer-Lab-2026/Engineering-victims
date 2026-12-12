import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, ChevronRight, MessageSquareText, Plus, Search } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import FilterTabs from '../components/FilterTabs';
import AlertBanner from '../components/ui/AlertBanner';
import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import CustomButton from '../components/ui/CustomButton';
import CustomInput from '../components/ui/CustomInput';
import EmptyState from '../components/ui/EmptyState';
import InternshipPolicyPanel from '../components/internship/InternshipPolicyPanel';
import { StatusBadge } from '../components/internship/InternshipUi';
import { useSession } from '../hooks/useSession';
import { usePageTitle } from '../hooks/usePageTitle';
import { errorText, formatDate, formatHours } from '../lib/internshipDisplay';
import { fetchInternships, fetchSharedWithMe, type InternshipRow, type InternshipStatus, type SharedReportRow } from '../lib/internshipsService';

/**
 * Coordinator queue groups, in the order an internship moves through them (the
 * same steps as LIFECYCLE on the detail page). The server resolves each value to its statuses.
 */
const STAFF_TABS: { value: string; label: string; statuses: InternshipStatus[] }[] = [
  { value: 'needs-review', label: 'To verify', statuses: ['Submitted', 'Coordinator Review'] },
  { value: 'Changes Requested', label: 'Sent back', statuses: ['Changes Requested'] },
  { value: 'tracking', label: 'Hours and reports', statuses: ['Active', 'On Hold'] },
  { value: 'Final Review', label: 'Final review', statuses: ['Final Review'] },
  { value: 'closed', label: 'Finished', statuses: ['Completed', 'Rejected', 'Withdrawn'] },
  { value: '', label: 'All', statuses: [] },
];

const linkClass =
  'flex flex-wrap items-center gap-4 px-5 py-4 transition-colors hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary';

const Row: React.FC<{ row: InternshipRow; showStudent: boolean; showAdvisor: boolean }> = ({ row, showStudent, showAdvisor }) => (
  <li className="border-b border-outline-variant last:border-b-0">
    <Link to={`/internships/${row.id}`} className={linkClass}>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-on-surface">{row.role}</p>
          <StatusBadge status={row.status} />
          {row.pendingLogs > 0 && <Badge tone="amber">{row.pendingLogs} hour entr{row.pendingLogs === 1 ? 'y' : 'ies'} to review</Badge>}
          {row.pendingReports > 0 && <Badge tone="amber">{row.pendingReports} report{row.pendingReports === 1 ? '' : 's'} to review</Badge>}
          {row.needsRecommendation && <Badge tone="amber">Recommendation needed</Badge>}
        </div>
        <p className="text-body text-on-surface">
          {row.companyName}
          {showStudent && row.student && <span className="text-on-surface-variant"> · {row.student.fullName} ({row.student.studentId})</span>}
        </p>
        <p className="text-caption text-on-surface-variant">
          {formatDate(row.startDate)} – {formatDate(row.endDate)} · {formatHours(row.verifiedHours)} verified of {row.expectedHours} expected
          {showAdvisor && ` · ${row.advisor ? `Advisor: ${row.advisor.fullName}` : 'No advisor yet'}`}
        </p>
      </div>
      <ChevronRight className="h-5 w-5 shrink-0 text-on-surface-variant" aria-hidden />
    </Link>
  </li>
);

const SharedWithMe: React.FC = () => {
  const [rows, setRows] = useState<SharedReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetchSharedWithMe().then((data) => setRows(data.reports)).catch((e) => setError(errorText(e, 'Shared reports could not be loaded.')));
  }, []);
  if (error) return <AlertBanner tone="error" title="Shared reports unavailable">{error}</AlertBanner>;
  if (!rows || rows.length === 0) return null;
  return (
    <section aria-labelledby="shared-heading" className="mt-8">
      <h2 id="shared-heading" className="mb-1 text-h3 font-semibold text-on-surface">Reports shared with you for peer feedback</h2>
      <p className="mb-3 text-body text-on-surface-variant">Your feedback is advice to a fellow student. It never approves anything.</p>
      <Card className="overflow-hidden">
        <ul>
          {rows.map((row) => (
            <li key={row.shareId} className="border-b border-outline-variant last:border-b-0">
              <Link to={`/internship-reports/${row.reportId}`} className={linkClass}>
                <MessageSquareText className="h-5 w-5 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-on-surface">{row.owner} · {row.kind} report</p>
                  <p className="text-caption text-on-surface-variant">
                    {row.role} at {row.companyName} · {formatDate(row.periodStart)} – {formatDate(row.periodEnd)} · Access until {formatDate(row.expiresAt)}
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-on-surface-variant" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
};

const InternshipsPage: React.FC = () => {
  const { user } = useSession();
  const role = user?.role ?? null;
  const isStudent = role === 'Student';
  const isStaffQueue = role === 'Coordinator' || role === 'Administrator';
  const title = isStudent ? 'My Internships' : role === 'Advisor' ? 'Assigned Internships' : 'Internship Verification';
  usePageTitle(title);

  const [tab, setTab] = useState(isStaffQueue ? 'needs-review' : '');
  // The session may still be loading on first render; open staff on their work queue once it arrives.
  useEffect(() => setTab(isStaffQueue ? 'needs-review' : ''), [isStaffQueue]);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [rows, setRows] = useState<InternshipRow[] | null>(null);
  const [counts, setCounts] = useState<Partial<Record<InternshipStatus, number>>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchInternships({ status: isStaffQueue ? tab : undefined, q: debounced });
      setRows(data.internships);
      setCounts(data.statusCounts);
    } catch (caught) {
      setError(errorText(caught, 'Internships could not be loaded.'));
    }
  }, [isStaffQueue, tab, debounced]);

  useEffect(() => {
    if (role) void load();
  }, [role, load]);

  const advisorRows = useMemo(() => {
    if (role !== 'Advisor' || !rows) return rows;
    return tab === 'action' ? rows.filter((r) => r.pendingLogs || r.pendingReports || r.needsRecommendation) : rows;
  }, [role, rows, tab]);

  const description = isStudent
    ? 'Register an internship, upload company evidence, log your hours and track the university decision.'
    : role === 'Advisor'
      ? 'Internships a Coordinator assigned to you. Review hours and reports against the uploaded evidence.'
      : role === 'Administrator'
        ? 'Read-only oversight of every internship, and the policy the server enforces.'
        : 'Verify placements, assign advisors, and record the official completion decision.';

  const visible = role === 'Advisor' ? advisorRows : rows;

  return (
    <div>
      <PageHeader
        title={title}
        description={description}
        meta={isStudent ? (
          <Link to="/internships/new" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-body font-semibold text-on-primary shadow-elevation-1 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
            <Plus className="h-4 w-4" aria-hidden /> Register internship
          </Link>
        ) : undefined}
      />

      {role === 'Administrator' && <div className="mb-8"><InternshipPolicyPanel editable /></div>}

      {!isStudent && (
        <div className="mb-4 flex flex-wrap items-end gap-3">
          {isStaffQueue ? (
            <FilterTabs
              label="Filter internships by stage"
              value={tab}
              onChange={setTab}
              tabs={STAFF_TABS.map((t) => ({
                value: t.value,
                label: t.label,
                count: t.statuses.length ? t.statuses.reduce((sum, s) => sum + (counts[s] ?? 0), 0) : Object.values(counts).reduce((a, b) => a + (b ?? 0), 0),
              }))}
            />
          ) : (
            <FilterTabs
              label="Filter assigned internships"
              value={tab}
              onChange={setTab}
              tabs={[
                { value: '', label: 'All assigned', count: rows?.length },
                { value: 'action', label: 'Needs my review', count: rows?.filter((r) => r.pendingLogs || r.pendingReports || r.needsRecommendation).length },
              ]}
            />
          )}
          <div className="w-full sm:ml-auto sm:w-72">
            <CustomInput label="Search" placeholder="Student, ID, company or role" value={query} onChange={(e) => setQuery(e.target.value)} icon={<Search className="h-4 w-4" />} />
          </div>
        </div>
      )}

      {error && (
        <AlertBanner tone="error" title="Internships unavailable">
          {error}{' '}
          <CustomButton variant="ghost" size="sm" onClick={() => void load()}>Try again</CustomButton>
        </AlertBanner>
      )}

      {!error && visible === null && (
        <div className="space-y-2" aria-label="Loading internships">
          {[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-surface-container" />)}
        </div>
      )}

      {!error && visible && visible.length === 0 && (
        isStudent ? (
          <EmptyState
            icon={<Briefcase className="h-6 w-6" />}
            title="No internships registered yet"
            description="Register your internship with the company details and dates. You will upload the offer letter next, then submit it for a Coordinator to verify."
          />
        ) : (
          <EmptyState
            icon={<Briefcase className="h-6 w-6" />}
            title={debounced ? 'No internships match your search' : role === 'Advisor' ? 'Nothing assigned here' : 'This queue is clear'}
            description={debounced ? 'Try a student name, ID, company or role.' : role === 'Advisor' ? 'A Coordinator assigns internships to you when they approve them for tracking.' : 'Pick another stage to see more internships.'}
            action={debounced ? { label: 'Clear search', onClick: () => setQuery('') } : undefined}
          />
        )
      )}

      {visible && visible.length > 0 && (
        <Card className="overflow-hidden">
          <ul>
            {visible.map((row) => <Row key={row.id} row={row} showStudent={!isStudent} showAdvisor={!isStudent && role !== 'Advisor'} />)}
          </ul>
        </Card>
      )}

      {isStudent && user?.studentType === 'Advising Student' && <SharedWithMe />}
    </div>
  );
};

export default InternshipsPage;
