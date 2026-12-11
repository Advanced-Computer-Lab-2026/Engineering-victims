import React, { useMemo, useState } from 'react';
import { CheckCheck, Clock, Plus, Trash2, XCircle } from 'lucide-react';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import ConfirmDialog from '../ui/ConfirmDialog';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import EmptyState from '../ui/EmptyState';
import Select from '../ui/Select';
import { FormDialog, TextArea, labelClass } from './InternshipUi';
import { REVIEW_TONE, errorText, formatDate, formatHours } from '../../lib/internshipDisplay';
import {
  ACCEPTED_FILE_TYPES,
  createHourLog,
  deleteHourLog,
  reviewHourLogs,
  uploadDocument,
  type HourLog,
  type HourLogInput,
  type InternshipDetail,
} from '../../lib/internshipsService';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Preview only: the server recalculates and is the authority (spec §8). */
const previewHours = (start: string, end: string, pause: number) => {
  const toMin = (v: string) => (/^\d{2}:\d{2}$/.test(v) ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) : null);
  const s = toMin(start);
  const e = toMin(end);
  if (s === null || e === null || e <= s) return null;
  const minutes = e - s - (Number(pause) || 0);
  return minutes > 0 ? Math.round((minutes / 60) * 100) / 100 : null;
};

const Stat: React.FC<{ label: string; value: string; hint?: string }> = ({ label, value, hint }) => (
  <div className="rounded-lg border border-outline-variant bg-surface-container-lowest px-4 py-3">
    <p className={labelClass}>{label}</p>
    <p className="mt-1 text-h3 font-semibold tabular-nums text-on-surface">{value}</p>
    {hint && <p className="text-caption text-on-surface-variant">{hint}</p>}
  </div>
);

/** FR-05: dated hour entries. Students log; the assigned advisor approves or rejects. */
const InternshipHoursPanel: React.FC<{ detail: InternshipDetail; onChanged: (notice: string) => void }> = ({ detail, onChanged }) => {
  const { internship, permissions: can, policy, summary, hourLogs, documents } = detail;
  const timesheets = documents.filter((d) => d.documentType === 'Signed timesheet' && d.reviewStatus !== 'Rejected');
  const blank: HourLogInput = { workDate: '', startTime: '09:00', endTime: '17:00', breakMinutes: 60, workMode: 'On-site', activities: '', evidenceDocumentId: timesheets[0]?.id };

  const [logOpen, setLogOpen] = useState(false);
  const [form, setForm] = useState<HourLogInput>(blank);
  const [newSheet, setNewSheet] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [decision, setDecision] = useState<'Approved' | 'Rejected' | null>(null);
  const [comment, setComment] = useState('');
  const [deleting, setDeleting] = useState<HourLog | null>(null);
  const [filter, setFilter] = useState<'all' | 'Submitted'>(can.canReviewHours ? 'Submitted' : 'all');

  const pending = hourLogs.filter((l) => l.status === 'Submitted');
  const rows = filter === 'Submitted' ? pending : hourLogs;
  const preview = previewHours(form.startTime, form.endTime, form.breakMinutes);
  const weekday = form.workDate ? new Date(`${form.workDate}T00:00:00Z`).getUTCDay() : null;
  const weekendWarning = weekday !== null && !policy.countWeekends && policy.weekendDays.includes(weekday) ? `${DAYS[weekday]} is a weekend day; policy does not count it.` : null;
  const selectedHours = useMemo(() => hourLogs.filter((l) => selected.has(l.id)).reduce((t, l) => t + l.hours, 0), [hourLogs, selected]);

  const set = <K extends keyof HourLogInput>(key: K, value: HourLogInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const saveLog = async () => {
    setSaving(true);
    setError(null);
    try {
      let evidenceDocumentId = form.evidenceDocumentId;
      if (newSheet) {
        const { document } = await uploadDocument(internship.id, newSheet, 'Signed timesheet', `Timesheet for ${form.workDate || 'hour entry'}`);
        evidenceDocumentId = document.id;
        setForm((f) => ({ ...f, evidenceDocumentId: document.id }));
        setNewSheet(null);
      }
      await createHourLog(internship.id, { ...form, breakMinutes: Number(form.breakMinutes) || 0, evidenceDocumentId: evidenceDocumentId || undefined });
      setLogOpen(false);
      onChanged('Hours logged. Your advisor reviews them against the timesheet.');
    } catch (caught) {
      setError(errorText(caught, 'The hours were not logged.'));
    } finally {
      setSaving(false);
    }
  };

  const review = async () => {
    if (!decision) return;
    setSaving(true);
    setError(null);
    try {
      await reviewHourLogs([...selected], decision, comment.trim());
      setSelected(new Set());
      setDecision(null);
      onChanged(`${decision === 'Approved' ? 'Approved' : 'Rejected'} ${formatHours(selectedHours)}. The student was notified.`);
    } catch (caught) {
      setError(errorText(caught, 'The review was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setSaving(true);
    setError(null);
    try {
      await deleteHourLog(deleting.id);
      setDeleting(null);
      onChanged('Hour entry deleted.');
    } catch (caught) {
      setError(errorText(caught, 'The entry was not deleted.'));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (id: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <Stat label="Verified" value={formatHours(summary.approvedHours)} hint={`of ${summary.minimumHours} required`} />
        <Stat label="Awaiting advisor" value={formatHours(summary.pendingHours)} hint={`${summary.pendingLogs} entr${summary.pendingLogs === 1 ? 'y' : 'ies'}`} />
        <Stat label="Rejected" value={formatHours(summary.rejectedHours)} hint="Not counted" />
        <Stat label="Expected" value={formatHours(summary.expectedHours)} hint="From registration" />
      </div>
      <div>
        <div className="mb-1 flex justify-between text-caption text-on-surface-variant">
          <span>Progress to the {summary.minimumHours}-hour minimum</span>
          <span className="tabular-nums">{summary.progressPercent}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-container-high" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={summary.progressPercent} aria-label="Verified hours progress">
          <div className="h-full rounded-full bg-primary" style={{ width: `${summary.progressPercent}%` }} />
        </div>
        <p className="mt-2 text-caption text-on-surface-variant">
          Only hours your advisor approves count. Policy: up to {policy.maxHoursPerDay} h a day{policy.countWeekends ? '' : ', no weekends'}{policy.countHolidays ? '' : ', no university holidays'}{policy.countRemoteWork ? ', remote work counts' : ', remote work does not count'}.
        </p>
      </div>

      {error && !logOpen && !decision && <AlertBanner tone="error" onDismiss={() => setError(null)}>{error}</AlertBanner>}

      <div className="flex flex-wrap items-center gap-2">
        {can.canLogHours && <CustomButton icon={<Plus className="h-4 w-4" />} onClick={() => { setForm(blank); setNewSheet(null); setError(null); setLogOpen(true); }}>Log hours</CustomButton>}
        {can.canReviewHours && (
          <>
            <CustomButton icon={<CheckCheck className="h-4 w-4" />} disabled={!selected.size} onClick={() => { setDecision('Approved'); setComment(''); setError(null); }}>
              Approve {selected.size ? `${selected.size} (${formatHours(selectedHours)})` : 'selected'}
            </CustomButton>
            <CustomButton variant="danger-ghost" icon={<XCircle className="h-4 w-4" />} disabled={!selected.size} onClick={() => { setDecision('Rejected'); setComment(''); setError(null); }}>
              Reject selected
            </CustomButton>
          </>
        )}
        <div className="ml-auto w-full sm:w-56">
          <Select label="Show" value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'Submitted')}
            options={[{ value: 'Submitted', label: `Awaiting review (${pending.length})` }, { value: 'all', label: `All entries (${hourLogs.length})` }]} />
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={<Clock className="h-6 w-6" />} title={filter === 'Submitted' ? 'Nothing awaiting review' : 'No hours logged yet'}
          description={can.canLogHours ? 'Log each working day with its start, end and break. Attach the company-signed timesheet that covers it.' : filter === 'Submitted' ? 'Every submitted entry has been reviewed.' : 'Hours appear here once tracking is active and the student logs them.'} />
      ) : (
        <Card className="overflow-hidden">
          {can.canReviewHours && pending.length > 0 && filter === 'Submitted' && (
            <label className="flex min-h-11 items-center gap-3 border-b border-outline-variant px-5 py-2 text-body text-on-surface">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={selected.size === pending.length}
                onChange={(e) => setSelected(e.target.checked ? new Set(pending.map((l) => l.id)) : new Set())} />
              Select all awaiting review
            </label>
          )}
          <ul>
            {rows.map((log) => {
              const lastReview = log.reviews[log.reviews.length - 1];
              const selectable = can.canReviewHours && log.status === 'Submitted';
              return (
                <li key={log.id} className="flex flex-wrap items-start gap-4 border-b border-outline-variant px-5 py-4 last:border-b-0">
                  {selectable && (
                    <input type="checkbox" className="mt-1 h-5 w-5 accent-primary" aria-label={`Select ${log.workDate} ${log.startTime} to ${log.endTime}`}
                      checked={selected.has(log.id)} onChange={() => toggle(log.id)} />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-on-surface">{formatDate(log.workDate)}</p>
                      <span className="text-body tabular-nums text-on-surface">{log.startTime}–{log.endTime}{log.breakMinutes ? `, ${log.breakMinutes} min break` : ''}</span>
                      <Badge tone="neutral">{formatHours(log.hours)}</Badge>
                      <Badge tone={REVIEW_TONE[log.status]} dot>{log.status === 'Submitted' ? 'Awaiting review' : log.status}</Badge>
                      {log.workMode === 'Remote' && <Badge tone="neutral">Remote</Badge>}
                    </div>
                    <p className="text-body text-on-surface">{log.activities}</p>
                    <p className="text-caption text-on-surface-variant">
                      Evidence: {log.evidenceDocument ? log.evidenceDocument.originalName : 'none attached'}
                      {lastReview && ` · ${lastReview.decision} by ${lastReview.reviewer?.fullName ?? 'advisor'}${lastReview.comment ? `: ${lastReview.comment}` : ''}`}
                    </p>
                  </div>
                  {can.canLogHours && log.status !== 'Approved' && (
                    <CustomButton variant="danger-ghost" size="sm" icon={<Trash2 className="h-4 w-4" />} onClick={() => { setDeleting(log); setError(null); }}>
                      Delete<span className="sr-only"> entry for {log.workDate}</span>
                    </CustomButton>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <FormDialog open={logOpen} wide title="Log hours" description="One entry per continuous shift. The server calculates hours from your times and break."
        icon={<Clock className="h-5 w-5" />} submitLabel="Submit hours" isSaving={saving} error={error} onClose={() => !saving && setLogOpen(false)} onSubmit={saveLog}>
        <div className="grid gap-4 md:grid-cols-2">
          <CustomInput label="Date worked" type="date" value={form.workDate} min={internship.startDate} max={internship.endDate} required
            hint={weekendWarning ?? `Within ${formatDate(internship.startDate)} – ${formatDate(internship.endDate)}`} onChange={(e) => set('workDate', e.target.value)} />
          <Select label="Where" value={form.workMode} options={[{ value: 'On-site', label: 'On-site' }, { value: 'Remote', label: 'Remote' }]} onChange={(e) => set('workMode', e.target.value as 'On-site' | 'Remote')} />
          <CustomInput label="Start" type="time" value={form.startTime} required onChange={(e) => set('startTime', e.target.value)} />
          <CustomInput label="End" type="time" value={form.endTime} required onChange={(e) => set('endTime', e.target.value)} />
          <CustomInput label="Break (minutes)" type="number" inputMode="numeric" min={0} value={String(form.breakMinutes)} onChange={(e) => set('breakMinutes', Number(e.target.value))} />
          <div className="flex flex-col justify-end rounded-lg bg-surface-container-low px-4 py-3">
            <p className={labelClass}>Working time</p>
            <p className="text-body-lg font-semibold tabular-nums text-on-surface" aria-live="polite">{preview === null ? 'Check the times' : formatHours(preview)}</p>
          </div>
        </div>
        <TextArea label="What you worked on" rows={3} value={form.activities} maxLength={1000} required onChange={(e) => set('activities', e.target.value)} placeholder="e.g. Bench testing ECU firmware and writing regression cases." />
        <fieldset className="space-y-3">
          <legend className={labelClass}>Company-signed timesheet{policy.requireTimesheetEvidence ? ' (required)' : ' (optional)'}</legend>
          {timesheets.length > 0 && (
            <Select label="Attach an uploaded timesheet" value={newSheet ? '' : form.evidenceDocumentId ?? ''} disabled={Boolean(newSheet)}
              placeholder="None" options={timesheets.map((t) => ({ value: t.id, label: `${t.originalName}${t.note ? ` · ${t.note}` : ''}` }))}
              onChange={(e) => set('evidenceDocumentId', e.target.value || undefined)} />
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="new-timesheet" className={labelClass}>{timesheets.length ? 'Or upload a new one' : 'Upload the timesheet'}</label>
            <input id="new-timesheet" type="file" accept={ACCEPTED_FILE_TYPES} onChange={(e) => setNewSheet(e.target.files?.[0] ?? null)}
              className="min-h-11 w-full rounded-lg border border-outline bg-surface-container-lowest px-3 py-2 text-body text-on-surface file:mr-3 file:rounded-md file:border-0 file:bg-surface-container file:px-3 file:py-1.5 file:text-on-surface focus:outline-none focus:ring-2 focus:ring-primary" />
          </div>
        </fieldset>
      </FormDialog>

      <FormDialog open={Boolean(decision)} title={decision === 'Approved' ? 'Approve hours' : 'Reject hours'}
        description={`${selected.size} entr${selected.size === 1 ? 'y' : 'ies'}, ${formatHours(selectedHours)}. ${decision === 'Approved' ? 'Approved hours count toward the verified total.' : 'Rejected hours never count.'}`}
        icon={decision === 'Approved' ? <CheckCheck className="h-5 w-5" /> : <XCircle className="h-5 w-5" />}
        submitLabel={decision === 'Approved' ? 'Approve hours' : 'Reject hours'} submitVariant={decision === 'Rejected' ? 'danger' : 'primary'}
        isSaving={saving} error={error} onClose={() => !saving && setDecision(null)} onSubmit={review}>
        <TextArea label={decision === 'Rejected' ? 'Reason for the student' : 'Comment (optional)'} value={comment} maxLength={1000} onChange={(e) => setComment(e.target.value)}
          placeholder={decision === 'Rejected' ? 'e.g. The signed timesheet shows 13:00–17:00 on this day, not 09:00–17:00.' : 'e.g. Matches the signed timesheet.'} />
      </FormDialog>

      <ConfirmDialog open={Boolean(deleting)} title="Delete this hour entry?" isLoading={saving} confirmLabel="Delete entry"
        message={<>{deleting && `${formatDate(deleting.workDate)}, ${deleting.startTime}–${deleting.endTime} (${formatHours(deleting.hours)}).`} You can log it again with the right times.{error && <span className="mt-2 block text-error">{error}</span>}</>}
        onCancel={() => !saving && setDeleting(null)} onConfirm={remove} />
    </div>
  );
};

export default InternshipHoursPanel;
