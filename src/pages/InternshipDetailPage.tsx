import React, { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import FilterTabs from '../components/FilterTabs';
import AlertBanner from '../components/ui/AlertBanner';
import CustomButton from '../components/ui/CustomButton';
import InternshipActions from '../components/internship/InternshipActions';
import InternshipDocumentsPanel from '../components/internship/InternshipDocumentsPanel';
import InternshipHoursPanel from '../components/internship/InternshipHoursPanel';
import InternshipOverviewPanel from '../components/internship/InternshipOverviewPanel';
import InternshipReportsPanel from '../components/internship/InternshipReportsPanel';
import InternshipTimelinePanel from '../components/internship/InternshipTimelinePanel';
import { LifecycleSteps, StatusBadge } from '../components/internship/InternshipUi';
import { usePageTitle } from '../hooks/usePageTitle';
import { errorText, nextStep } from '../lib/internshipDisplay';
import { ApiError } from '../lib/api';
import { fetchInternship, type InternshipDetail } from '../lib/internshipsService';

const TABS = ['overview', 'documents', 'hours', 'reports', 'timeline'] as const;
type Tab = (typeof TABS)[number];

/**
 * One workspace per internship for every role. The tabs follow the evidence
 * a reviewer checks in order; the action bar holds the single next decision.
 */
const InternshipDetailPage: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab: Tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'overview';
  const [detail, setDetail] = useState<InternshipDetail | null>(null);
  const [error, setError] = useState<{ message: string; status: number } | null>(null);
  const [notice, setNotice] = useState<string | null>((location.state as { notice?: string } | null)?.notice ?? null);
  usePageTitle(detail ? `${detail.internship.role} at ${detail.internship.companyName}` : 'Internship');

  // Consume the one-shot notice from navigation so a reload does not show it again.
  useEffect(() => {
    if ((location.state as { notice?: string } | null)?.notice) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    try {
      setDetail(await fetchInternship(id));
      setError(null);
    } catch (caught) {
      setError({ message: errorText(caught, 'The internship could not be loaded.'), status: caught instanceof ApiError ? caught.status : 0 });
    }
  }, [id]);

  useEffect(() => {
    setDetail(null);
    void load();
  }, [load]);

  const changed = useCallback((message: string) => {
    setNotice(message);
    void load();
  }, [load]);

  if (error && !detail) {
    return (
      <div className="mx-auto max-w-2xl">
        <AlertBanner tone="error" title={error.status === 404 ? 'Internship not found' : error.status === 403 ? 'Not your assignment' : 'Internship unavailable'}>
          {error.status === 404 ? 'It does not exist, or it belongs to another student.' : error.message}{' '}
          {error.status === 0 || error.status >= 500 ? <CustomButton variant="ghost" size="sm" onClick={() => void load()}>Try again</CustomButton> : null}
        </AlertBanner>
        <Link to="/internships" className="mt-4 inline-flex min-h-11 items-center gap-2 text-body font-medium text-primary hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden /> Back to internships</Link>
      </div>
    );
  }
  if (!detail) return <div className="space-y-4" aria-label="Loading internship"><div className="h-24 animate-pulse rounded-xl bg-surface-container" /><div className="h-96 animate-pulse rounded-xl bg-surface-container" /></div>;

  const { internship, summary } = detail;
  const pendingReports = detail.reports.filter((r) => r.status === 'Submitted').length;

  return (
    <div>
      <Link to="/internships" className="mb-4 inline-flex min-h-11 items-center gap-2 text-body font-medium text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to internships
      </Link>

      <header className="mb-6 space-y-4">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-h2 font-bold tracking-tight text-on-surface md:text-h1">{internship.role}</h1>
              <StatusBadge status={internship.status} />
            </div>
            <p className="mt-1 text-body-lg text-on-surface-variant">
              {internship.companyName}{internship.student && detail.access !== 'owner' && ` · ${internship.student.fullName} (${internship.student.studentId})`}
            </p>
          </div>
        </div>
        <LifecycleSteps status={internship.status} />
        <p className="text-body text-on-surface"><span className="font-semibold">Next: </span>{nextStep(internship.status, detail.access)}</p>
        {internship.pendingRequest && (
          <AlertBanner tone="info" title={internship.pendingRequest.stage === 'final' ? 'The Coordinator asked for more evidence' : 'The Coordinator requested changes'}>
            {internship.pendingRequest.message} <span className="text-caption">— {internship.pendingRequest.requestedBy?.fullName ?? 'Coordinator'}</span>
          </AlertBanner>
        )}
        <InternshipActions detail={detail} onChange={(next, message) => { setDetail(next); setNotice(message); }} />
        {notice && <AlertBanner tone="success" onDismiss={() => setNotice(null)}>{notice}</AlertBanner>}
        {error && <AlertBanner tone="error" onDismiss={() => setError(null)}>{error.message}</AlertBanner>}
      </header>

      <div className="mb-6 overflow-x-auto">
        <FilterTabs label="Internship sections" value={tab} onChange={(value) => setParams(value === 'overview' ? {} : { tab: value }, { replace: true })}
          tabs={[
            { value: 'overview', label: 'Overview' },
            { value: 'documents', label: 'Documents', count: detail.documents.length },
            { value: 'hours', label: summary.pendingLogs ? 'Hours · to review' : 'Hours', count: summary.pendingLogs || undefined },
            { value: 'reports', label: pendingReports ? 'Reports · to review' : 'Reports', count: pendingReports || detail.reports.length },
            { value: 'timeline', label: 'Timeline' },
          ]} />
      </div>

      {tab === 'overview' && <InternshipOverviewPanel detail={detail} />}
      {tab === 'documents' && <InternshipDocumentsPanel detail={detail} onChanged={changed} />}
      {tab === 'hours' && <InternshipHoursPanel key={internship.updatedAt + detail.hourLogs.length} detail={detail} onChanged={changed} />}
      {tab === 'reports' && <InternshipReportsPanel detail={detail} onChanged={changed} />}
      {tab === 'timeline' && <InternshipTimelinePanel internshipId={internship.id} version={`${internship.updatedAt}-${detail.hourLogs.length}-${detail.documents.length}-${detail.reports.length}`} />}
    </div>
  );
};

export default InternshipDetailPage;
