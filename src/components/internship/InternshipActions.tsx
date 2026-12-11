import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Ban, ClipboardCheck, Gavel, Pause, Pencil, Play, Send, ShieldCheck, Undo2, UserPlus } from 'lucide-react';
import ConfirmDialog from '../ui/ConfirmDialog';
import CustomButton from '../ui/CustomButton';
import Select from '../ui/Select';
import { CheckList, FormDialog, TextArea, labelClass } from './InternshipUi';
import { errorText } from '../../lib/internshipDisplay';
import {
  RECOMMENDATIONS,
  VERIFICATION_METHODS,
  assignAdvisor,
  fetchAdvisors,
  finalReview,
  holdInternship,
  recordRecommendation,
  rejectInternship,
  requestChanges,
  resumeInternship,
  startReview,
  submitFinal,
  submitInternship,
  verifyPlacement,
  withdrawInternship,
  type InternshipDetail,
  type PersonRef,
} from '../../lib/internshipsService';

type DialogName = 'submit' | 'withdraw' | 'final' | 'changes' | 'reject' | 'verify' | 'assign' | 'hold' | 'decision' | 'recommend' | null;

const RadioCards: React.FC<{ name: string; legend: string; value: string; options: { value: string; label: string; hint?: string }[]; onChange: (v: string) => void }> = ({ name, legend, value, options, onChange }) => (
  <fieldset>
    <legend className={labelClass}>{legend}</legend>
    <div className="mt-2 grid gap-2">
      {options.map((option) => (
        <label key={option.value}
          className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 ${value === option.value ? 'border-primary bg-primary-container' : 'border-outline-variant bg-surface-container-lowest'}`}>
          <input type="radio" name={name} className="mt-1 h-4 w-4 accent-primary" checked={value === option.value} onChange={() => onChange(option.value)} />
          <span>
            <span className="block text-body font-medium text-on-surface">{option.label}</span>
            {option.hint && <span className="block text-caption text-on-surface-variant">{option.hint}</span>}
          </span>
        </label>
      ))}
    </div>
  </fieldset>
);

/**
 * The workflow actions the viewer may take now. The server computes
 * `permissions`; each view shows exactly one filled (primary) action.
 */
const InternshipActions: React.FC<{ detail: InternshipDetail; onChange: (detail: InternshipDetail, notice: string) => void }> = ({ detail, onChange }) => {
  const { internship, permissions: can } = detail;
  const [open, setOpen] = useState<DialogName>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [choice, setChoice] = useState('');
  const [advisorId, setAdvisorId] = useState('');
  const [advisors, setAdvisors] = useState<(PersonRef & { activeInternships: number })[] | null>(null);

  const needsAdvisors = open === 'verify' || open === 'assign';
  useEffect(() => {
    if (!needsAdvisors || advisors) return;
    fetchAdvisors().then((data) => setAdvisors(data.advisors)).catch((e) => setError(errorText(e, 'Advisors could not be loaded.')));
  }, [needsAdvisors, advisors]);

  const show = (name: DialogName, defaults: { choice?: string } = {}) => {
    setOpen(name);
    setError(null);
    setNote('');
    setChoice(defaults.choice ?? '');
    setAdvisorId(internship.advisor?.id ?? detail.suggestedAdvisor?.id ?? '');
  };
  const close = () => !saving && setOpen(null);
  const run = async (task: () => Promise<InternshipDetail>, notice: string) => {
    setSaving(true);
    setError(null);
    try {
      const next = await task();
      setOpen(null);
      onChange(next, notice);
    } catch (caught) {
      setError(errorText(caught, 'The action did not go through.'));
    } finally {
      setSaving(false);
    }
  };

  const advisorOptions = (advisors ?? []).map((a) => ({
    value: a.id,
    label: `${a.fullName}${a.id === detail.suggestedAdvisor?.id ? ' (student’s academic advisor)' : ''} · ${a.activeInternships} active`,
  }));
  const id = internship.id;
  // During tracking the final package stays a quiet secondary action until it is actually ready to send.
  const finalReady = detail.reports.some((r) => r.kind === 'Final' && ['Submitted', 'Approved'].includes(r.status))
    && detail.documents.some((d) => ['Completion letter', 'Evaluation form'].includes(d.documentType) && d.reviewStatus !== 'Rejected');

  // The single primary action for this state, if the viewer has one.
  const primary = can.canSubmit ? { label: internship.status === 'Changes Requested' ? 'Resubmit for verification' : 'Submit for verification', icon: <Send className="h-4 w-4" />, onClick: () => show('submit') }
    : can.canSubmitFinal && finalReady ? { label: 'Submit final package', icon: <Send className="h-4 w-4" />, onClick: () => show('final') }
    : can.canStartReview ? { label: 'Start eligibility review', icon: <ClipboardCheck className="h-4 w-4" />, onClick: () => run(() => startReview(id), 'Review started. Verify the placement next.') }
    : can.canDecideEligibility ? { label: 'Verify and approve', icon: <ShieldCheck className="h-4 w-4" />, onClick: () => show('verify', { choice: VERIFICATION_METHODS[0] }) }
    : can.canFinalReview ? { label: 'Record final decision', icon: <Gavel className="h-4 w-4" />, onClick: () => show('decision', { choice: 'Completed' }) }
    : can.canRecommend ? { label: internship.advisorRecommendation ? 'Revise recommendation' : 'Record recommendation', icon: <BadgeCheck className="h-4 w-4" />, onClick: () => show('recommend', { choice: RECOMMENDATIONS[0] }) }
    : can.canResume ? { label: 'Resume tracking', icon: <Play className="h-4 w-4" />, onClick: () => run(() => resumeInternship(id), 'Tracking resumed. The student was notified.') }
    : null;

  const hasActions = primary || can.canSubmitFinal || can.canEdit || can.canWithdraw || can.canDecideEligibility || can.canAssignAdvisor || can.canHold;
  if (!hasActions) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {primary && <CustomButton icon={primary.icon} isLoading={saving && !open} onClick={primary.onClick}>{primary.label}</CustomButton>}
      {can.canEdit && (
        <Link to={`/internships/${id}/edit`} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-surface-container px-4 py-2 text-body font-semibold text-on-surface ring-1 ring-inset ring-outline-variant hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <Pencil className="h-4 w-4" aria-hidden /> Edit details
        </Link>
      )}
      {can.canSubmitFinal && !finalReady && (
        <CustomButton variant="secondary" icon={<Send className="h-4 w-4" />} onClick={() => show('final')}>Submit final package</CustomButton>
      )}
      {can.canDecideEligibility && (
        <CustomButton variant="secondary" icon={<Undo2 className="h-4 w-4" />} onClick={() => show('changes')}>Request changes</CustomButton>
      )}
      {can.canAssignAdvisor && (
        <CustomButton variant="secondary" icon={<UserPlus className="h-4 w-4" />} onClick={() => show('assign')}>{internship.advisor ? 'Change advisor' : 'Assign advisor'}</CustomButton>
      )}
      {can.canHold && <CustomButton variant="secondary" icon={<Pause className="h-4 w-4" />} onClick={() => show('hold')}>Put on hold</CustomButton>}
      {can.canDecideEligibility && <CustomButton variant="danger-ghost" icon={<Ban className="h-4 w-4" />} onClick={() => show('reject')}>Reject</CustomButton>}
      {can.canWithdraw && <CustomButton variant="danger-ghost" icon={<Ban className="h-4 w-4" />} onClick={() => show('withdraw')}>Withdraw</CustomButton>}
      {error && !open && <p role="alert" className="w-full text-caption text-error">{error}</p>}

      <ConfirmDialog open={open === 'submit'} tone="warning" title="Submit for verification?" isLoading={saving}
        message={<>A Coordinator checks the details against your documents and may contact {internship.companyContact.name} at the company. You cannot edit the details while it is under review.{error && <span className="mt-2 block text-error">{error}</span>}</>}
        confirmLabel="Submit" onCancel={close} onConfirm={() => run(() => submitInternship(id), 'Submitted. A Coordinator will verify the placement.')} />

      <ConfirmDialog open={open === 'final'} tone="warning" title="Submit the final package?" isLoading={saving}
        message={<>Your advisor reviews the final report and the company’s completion evidence, then a Coordinator records the official outcome. You cannot log more hours unless the Coordinator asks for more evidence.{error && <span className="mt-2 block text-error">{error}</span>}</>}
        confirmLabel="Submit final package" onCancel={close} onConfirm={() => run(() => submitFinal(id), 'Final package submitted for review.')} />

      <FormDialog open={open === 'withdraw'} title="Withdraw this internship?" description="Withdrawal is final. Hours and reports stay on the record but nothing more can be added."
        icon={<Ban className="h-5 w-5" />} submitLabel="Withdraw internship" submitVariant="danger" isSaving={saving} error={error} onClose={close}
        onSubmit={() => run(() => withdrawInternship(id, note), 'Internship withdrawn.')}>
        <TextArea label="Reason (optional)" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="e.g. The company cancelled the internship programme." />
      </FormDialog>

      <FormDialog open={open === 'changes'} title="Request changes" description="The record goes back to the student. Say exactly what to fix or upload."
        icon={<Undo2 className="h-5 w-5" />} submitLabel="Send to student" isSaving={saving} error={error} onClose={close}
        onSubmit={() => run(() => requestChanges(id, note), 'Changes requested. The student was notified.')}>
        <TextArea label="What needs to change" value={note} maxLength={2000} required onChange={(e) => setNote(e.target.value)} placeholder="e.g. Upload the signed internship agreement; the offer letter alone does not show the dates." />
      </FormDialog>

      <FormDialog open={open === 'reject'} title="Reject this internship?" description="The student sees your reason. They would need to register a new internship."
        icon={<Ban className="h-5 w-5" />} submitLabel="Reject internship" submitVariant="danger" isSaving={saving} error={error} onClose={close}
        onSubmit={() => run(() => rejectInternship(id, note), 'Internship rejected. The student was notified.')}>
        <TextArea label="Reason" value={note} maxLength={2000} required onChange={(e) => setNote(e.target.value)} placeholder="e.g. The placement is unpaid volunteering, which does not meet internship rules." />
      </FormDialog>

      <FormDialog open={open === 'verify'} wide title="Verify placement and approve tracking"
        description="Record how you confirmed the placement is real. Pending offer letters and agreements are accepted with this approval."
        icon={<ShieldCheck className="h-5 w-5" />} submitLabel="Approve for tracking" isSaving={saving} error={error} onClose={close}
        onSubmit={() => run(() => verifyPlacement(id, { method: choice, notes: note, advisorId: advisorId || undefined }), 'Placement verified. Tracking is active and the advisor was notified.')}>
        <CheckList label="Eligibility checks" checks={detail.eligibilityChecks} />
        <Select label="Verification method" value={choice} options={VERIFICATION_METHODS.map((m) => ({ value: m, label: m }))} onChange={(e) => setChoice(e.target.value)} />
        <TextArea label="Verification notes" value={note} maxLength={2000} required onChange={(e) => setNote(e.target.value)}
          placeholder={`e.g. Called ${internship.companyContact.name}; confirmed role, dates and supervisor.`} />
        <Select label="Assigned advisor" value={advisorId} placeholder={advisors ? 'Choose an advisor' : 'Loading advisors…'} options={advisorOptions} onChange={(e) => setAdvisorId(e.target.value)} />
      </FormDialog>

      <FormDialog open={open === 'assign'} title={internship.advisor ? 'Change advisor' : 'Assign advisor'}
        description="The advisor reviews this student’s hour logs and reports and recommends completion."
        icon={<UserPlus className="h-5 w-5" />} submitLabel="Assign advisor" isSaving={saving} error={error} onClose={close}
        onSubmit={() => run(() => assignAdvisor(id, advisorId), 'Advisor assigned and notified.')}>
        <Select label="Advisor" value={advisorId} placeholder={advisors ? 'Choose an advisor' : 'Loading advisors…'} options={advisorOptions} onChange={(e) => setAdvisorId(e.target.value)} />
      </FormDialog>

      <FormDialog open={open === 'hold'} title="Put tracking on hold" description="The student cannot log hours or reports until you resume."
        icon={<Pause className="h-5 w-5" />} submitLabel="Put on hold" isSaving={saving} error={error} onClose={close}
        onSubmit={() => run(() => holdInternship(id, note), 'Tracking paused. The student was notified.')}>
        <TextArea label="Reason" value={note} maxLength={2000} required onChange={(e) => setNote(e.target.value)} placeholder="e.g. The company paused the programme for two weeks; awaiting confirmation of the new end date." />
      </FormDialog>

      <FormDialog open={open === 'recommend'} title="Advisor recommendation"
        description="Your recommendation advises the Coordinator; it is not the university’s completion decision."
        icon={<BadgeCheck className="h-5 w-5" />} submitLabel="Record recommendation" isSaving={saving} error={error} onClose={close}
        onSubmit={() => run(() => recordRecommendation(id, choice, note), 'Recommendation recorded. Coordinators were notified.')}>
        <RadioCards name="recommendation" legend="Recommendation" value={choice} onChange={setChoice}
          options={[{ value: 'Recommend completion', label: 'Recommend completion', hint: 'Needs an approved final report and no pending hours.' }, { value: 'Do not recommend', label: 'Do not recommend' }]} />
        <TextArea label="Comments for the Coordinator" value={note} maxLength={2000} required onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. Hours match the signed timesheets; the final report shows clear learning outcomes." />
      </FormDialog>

      <FormDialog open={open === 'decision'} wide title="Final decision" description="The official university outcome. The student and advisor are notified."
        icon={<Gavel className="h-5 w-5" />} submitLabel="Record decision" submitVariant={choice === 'Rejected' ? 'danger' : 'primary'} isSaving={saving} error={error} onClose={close}
        onSubmit={() => run(() => finalReview(id, choice, note), `Decision recorded: ${choice}.`)}>
        <CheckList label="Completion requirements" checks={detail.completionChecks} />
        {internship.advisorRecommendation && (
          <p className="rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3 text-body text-on-surface">
            <span className="font-semibold">{internship.advisorRecommendation.advisor?.fullName ?? 'Advisor'}:</span> {internship.advisorRecommendation.recommendation}. {internship.advisorRecommendation.comments}
          </p>
        )}
        <RadioCards name="decision" legend="Outcome" value={choice} onChange={setChoice} options={[
          { value: 'Completed', label: 'Completed', hint: detail.completionChecks.every((c) => c.met) ? 'All requirements are met.' : 'Blocked until every requirement above is met.' },
          { value: 'Additional evidence required', label: 'Additional evidence required', hint: 'Returns the internship to tracking so the student can add evidence.' },
          { value: 'Rejected', label: 'Rejected', hint: 'Final. The internship does not count.' },
        ]} />
        <TextArea label={choice === 'Completed' ? 'Comments (optional)' : 'Reason for the student'} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)}
          hint={choice === 'Completed' && internship.advisorRecommendation?.recommendation === 'Do not recommend' ? 'The advisor did not recommend completion; explain why you are completing it (20+ characters).' : undefined} />
      </FormDialog>
    </div>
  );
};

export default InternshipActions;
