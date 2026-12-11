import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, NotebookPen, Plus, Users } from 'lucide-react';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import CustomButton from '../ui/CustomButton';
import EmptyState from '../ui/EmptyState';
import ReportEditorDialog from './ReportEditorDialog';
import { REPORT_TONE, formatDate } from '../../lib/internshipDisplay';
import type { InternshipDetail } from '../../lib/internshipsService';

/** FR-06/FR-08: periodic reports and the final report, each opened on its own page for review and feedback. */
const InternshipReportsPanel: React.FC<{ detail: InternshipDetail; onChanged: (notice: string) => void }> = ({ detail, onChanged }) => {
  const { internship, permissions: can, reports, expectedPeriodicReports, policy } = detail;
  const [open, setOpen] = useState(false);
  const hasFinal = reports.some((r) => r.kind === 'Final');
  const periodic = reports.filter((r) => r.kind === 'Periodic');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-4">
        <p className="min-w-0 flex-1 text-body text-on-surface-variant">
          Submit one periodic report every {policy.reportIntervalDays} days ({expectedPeriodicReports} for this internship, {periodic.filter((r) => r.status === 'Approved').length} approved so far), then a final report at the end.
          You can share a draft with an Advising Student for non-binding peer feedback.
        </p>
        {can.canWriteReports && <CustomButton icon={<Plus className="h-4 w-4" />} onClick={() => setOpen(true)}>Write report</CustomButton>}
      </div>

      {reports.length === 0 ? (
        <EmptyState icon={<NotebookPen className="h-6 w-6" />} title="No reports yet"
          description={can.canWriteReports ? 'Write your first periodic report once you have worked a reporting period.' : 'Reports appear here when the student submits them.'} />
      ) : (
        <Card className="overflow-hidden">
          <ul>
            {reports.map((report) => (
              <li key={report.id} className="border-b border-outline-variant last:border-b-0">
                <Link to={`/internship-reports/${report.id}`}
                  className="flex flex-wrap items-center gap-4 px-5 py-4 transition-colors hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-on-surface">{report.kind === 'Final' ? 'Final report' : 'Periodic report'}</p>
                      <Badge tone={REPORT_TONE[report.status]} dot>{report.status === 'Submitted' ? 'Awaiting advisor' : report.status}</Badge>
                      {Boolean(report.activeShares) && <Badge tone="neutral" icon={<Users className="h-3 w-3" />}>Shared with {report.activeShares}</Badge>}
                    </div>
                    <p className="text-body text-on-surface">{formatDate(report.periodStart)} – {formatDate(report.periodEnd)}</p>
                    <p className="line-clamp-2 text-caption text-on-surface-variant">{report.summary}</p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-on-surface-variant" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <ReportEditorDialog open={open} internship={internship} allowFinal={!hasFinal} onClose={() => setOpen(false)}
        onSaved={(_view, notice) => { setOpen(false); onChanged(notice); }} />
    </div>
  );
};

export default InternshipReportsPanel;
