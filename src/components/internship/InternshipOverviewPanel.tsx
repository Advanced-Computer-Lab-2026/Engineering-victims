import React from 'react';
import { Building2, ShieldCheck, UserRound } from 'lucide-react';
import AlertBanner from '../ui/AlertBanner';
import Card from '../ui/Card';
import { CheckList, Field } from './InternshipUi';
import { formatDate, formatDateTime, formatHours } from '../../lib/internshipDisplay';
import type { InternshipDetail } from '../../lib/internshipsService';

const Section: React.FC<{ title: string; icon?: React.ReactNode; children: React.ReactNode }> = ({ title, icon, children }) => (
  <Card className="p-5">
    <h2 className="mb-4 flex items-center gap-2 text-h3 font-semibold text-on-surface">{icon}{title}</h2>
    {children}
  </Card>
);

/** Record, verification and decision history, plus the requirement checks that gate each stage. */
const InternshipOverviewPanel: React.FC<{ detail: InternshipDetail }> = ({ detail }) => {
  const { internship: i, flags, summary, access } = detail;
  const reviewing = ['Submitted', 'Coordinator Review'].includes(i.status) && access !== 'owner';
  const tracking = ['Active', 'On Hold', 'Final Review', 'Completed'].includes(i.status);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {flags.length > 0 && (
          <div className="space-y-2">
            {flags.map((flag) => (
              <AlertBanner key={flag.code + flag.message} tone={flag.severity === 'error' ? 'error' : flag.severity === 'warning' ? 'neutral' : 'info'}>
                {flag.message}
              </AlertBanner>
            ))}
          </div>
        )}

        <Section title="Placement" icon={<Building2 className="h-5 w-5 text-primary" aria-hidden />}>
          <dl className="grid gap-4 md:grid-cols-2">
            <Field label="Company">{i.companyName}</Field>
            <Field label="Role">{i.role}</Field>
            <Field label="Dates">{formatDate(i.startDate)} – {formatDate(i.endDate)}</Field>
            <Field label="Work mode">{i.workMode}{i.location && ` · ${i.location}`}</Field>
            <Field label="Expected hours">{i.expectedHours} h</Field>
            {i.student && access !== 'owner' && <Field label="Student">{i.student.fullName} · {i.student.studentId} · {i.student.major}</Field>}
            <div className="sm:col-span-2"><Field label="Responsibilities"><span className="whitespace-pre-line">{i.description}</span></Field></div>
          </dl>
        </Section>

        <Section title="Company contact (reference only)" icon={<UserRound className="h-5 w-5 text-primary" aria-hidden />}>
          <dl className="grid gap-4 md:grid-cols-2">
            <Field label="Name">{i.companyContact.name}{i.companyContact.jobTitle && `, ${i.companyContact.jobTitle}`}</Field>
            <Field label="Email"><a className="text-primary underline-offset-2 hover:underline" href={`mailto:${i.companyContact.email}`}>{i.companyContact.email}</a></Field>
            {i.companyContact.phone && <Field label="Phone">{i.companyContact.phone}</Field>}
          </dl>
          <p className="mt-4 text-caption text-on-surface-variant">The company never uses the portal. A Coordinator may contact them outside it to verify the placement.</p>
        </Section>

        {(i.reviews.length > 0 || i.placementVerification || i.advisorRecommendation) && (
          <Section title="Verification and decisions" icon={<ShieldCheck className="h-5 w-5 text-primary" aria-hidden />}>
            <dl className="grid gap-4 md:grid-cols-2">
              {i.placementVerification && (
                <div className="sm:col-span-2">
                  <Field label="Placement verified">
                    {i.placementVerification.method} by {i.placementVerification.coordinator?.fullName ?? 'Coordinator'} on {formatDateTime(i.placementVerification.verifiedAt)}
                    <span className="mt-1 block text-on-surface-variant">{i.placementVerification.notes}</span>
                  </Field>
                </div>
              )}
              {i.advisorRecommendation && (
                <div className="sm:col-span-2">
                  <Field label="Advisor recommendation (advice, not the decision)">
                    {i.advisorRecommendation.recommendation} · {i.advisorRecommendation.advisor?.fullName} · {formatDateTime(i.advisorRecommendation.submittedAt)}
                    <span className="mt-1 block text-on-surface-variant">{i.advisorRecommendation.comments}</span>
                  </Field>
                </div>
              )}
            </dl>
            {i.reviews.length > 0 && (
              <ol className="mt-4 space-y-3 border-t border-outline-variant pt-4">
                {[...i.reviews].reverse().map((review) => (
                  <li key={review.reviewedAt + review.decision}>
                    <p className="text-body font-semibold text-on-surface">{review.stage === 'final' ? 'Final review' : 'Eligibility review'}: {review.decision}</p>
                    <p className="text-caption text-on-surface-variant">{review.coordinator?.fullName ?? 'Coordinator'} · {formatDateTime(review.reviewedAt)}</p>
                    {review.comments && <p className="mt-1 text-body text-on-surface">{review.comments}</p>}
                  </li>
                ))}
              </ol>
            )}
          </Section>
        )}
      </div>

      <div className="space-y-6">
        <Section title="People">
          <dl className="space-y-4">
            <Field label="Assigned advisor">{i.advisor ? i.advisor.fullName : 'Not assigned yet'}</Field>
            {!i.advisor && detail.suggestedAdvisor && access === 'coordinator' && <Field label="Student’s academic advisor">{detail.suggestedAdvisor.fullName}</Field>}
            {i.reviewer && <Field label="Reviewing Coordinator">{i.reviewer.fullName}</Field>}
          </dl>
        </Section>
        {tracking && (
          <Section title="Hours">
            <p className="text-h2 font-bold tabular-nums text-on-surface">{formatHours(summary.approvedHours)}</p>
            <p className="text-caption text-on-surface-variant">verified of {summary.minimumHours} required · {formatHours(summary.pendingHours)} awaiting review</p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-container-high" role="progressbar" aria-valuenow={summary.progressPercent} aria-valuemin={0} aria-valuemax={100} aria-label="Verified hours progress">
              <div className="h-full rounded-full bg-primary" style={{ width: `${summary.progressPercent}%` }} />
            </div>
          </Section>
        )}
        {reviewing && (
          <Section title="Eligibility checks"><CheckList label="Eligibility checks" checks={detail.eligibilityChecks} /></Section>
        )}
        {tracking && (
          <Section title="Completion requirements"><CheckList label="Completion requirements" checks={detail.completionChecks} /></Section>
        )}
      </div>
    </div>
  );
};

export default InternshipOverviewPanel;
