import React, { useEffect, useState } from 'react';
import { NotebookPen } from 'lucide-react';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';
import { FormDialog, TextArea, labelClass } from './InternshipUi';
import { errorText } from '../../lib/internshipDisplay';
import { createReport, fieldErrorsOf, updateReport, type ProgressReport, type ReportInput, type ReportKind, type ReportView } from '../../lib/internshipsService';

/**
 * Write or edit a progress report (FR-06). A new report can stay a draft so
 * the student can ask an Advising Student for feedback before submitting it.
 */
const ReportEditorDialog: React.FC<{
  open: boolean;
  internship: { id: string; startDate: string; endDate: string };
  report?: ProgressReport | null;
  allowFinal: boolean;
  onClose: () => void;
  onSaved: (view: ReportView, notice: string) => void;
}> = ({ open, internship, report, allowFinal, onClose, onSaved }) => {
  const editing = Boolean(report);
  const [form, setForm] = useState<ReportInput>({ kind: 'Periodic', periodStart: '', periodEnd: '', summary: '', learningOutcomes: '' });
  const [submitNow, setSubmitNow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setForm(report
      ? { kind: report.kind, periodStart: report.periodStart, periodEnd: report.periodEnd, summary: report.summary, learningOutcomes: report.learningOutcomes }
      : { kind: 'Periodic', periodStart: '', periodEnd: '', summary: '', learningOutcomes: '' });
    setSubmitNow(false);
    setError(null);
    setErrors({});
  }, [open, report]);

  const set = <K extends keyof ReportInput>(key: K, value: ReportInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    setSaving(true);
    setError(null);
    setErrors({});
    try {
      const view = editing ? await updateReport(report!.id, form) : await createReport(internship.id, { ...form, submit: submitNow });
      onSaved(view, editing ? 'Report saved.' : submitNow ? 'Report submitted to your advisor.' : 'Draft saved. Share it for peer feedback or submit it when ready.');
    } catch (caught) {
      setErrors(fieldErrorsOf(caught));
      setError(errorText(caught, 'The report was not saved.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog open={open} wide title={editing ? 'Edit report' : 'Write a progress report'}
      description="Summarize the work in the period and what you learned. Your advisor reviews it against your hours and evidence."
      icon={<NotebookPen className="h-5 w-5" />} submitLabel={editing ? 'Save report' : submitNow ? 'Submit report' : 'Save draft'}
      isSaving={saving} error={error} onClose={() => !saving && onClose()} onSubmit={save}>
      <div className="grid gap-4 md:grid-cols-3">
        <Select label="Report type" value={form.kind} disabled={editing}
          options={[{ value: 'Periodic', label: 'Periodic' }, ...(allowFinal || form.kind === 'Final' ? [{ value: 'Final', label: 'Final report' }] : [])]}
          onChange={(e) => set('kind', e.target.value as ReportKind)} />
        <CustomInput label="Period start" type="date" value={form.periodStart} min={internship.startDate} max={internship.endDate} error={errors.periodStart} onChange={(e) => set('periodStart', e.target.value)} />
        <CustomInput label="Period end" type="date" value={form.periodEnd} min={form.periodStart || internship.startDate} max={internship.endDate} error={errors.periodEnd} onChange={(e) => set('periodEnd', e.target.value)} />
      </div>
      <TextArea label="Summary of work" rows={6} value={form.summary} maxLength={6000} error={errors.summary} hint="At least 40 characters."
        placeholder="e.g. Built a CAN diagnostics harness and automated three regression suites for the body controller." onChange={(e) => set('summary', e.target.value)} />
      <TextArea label="Learning outcomes" rows={4} value={form.learningOutcomes} maxLength={4000} error={errors.learningOutcomes} hint="At least 20 characters."
        placeholder="e.g. AUTOSAR basics, CANoe scripting, writing traceable test cases." onChange={(e) => set('learningOutcomes', e.target.value)} />
      {!editing && (
        <fieldset>
          <legend className={labelClass}>When it is saved</legend>
          <div className="mt-2 grid gap-2 md:grid-cols-2">
            {[{ value: false, label: 'Keep as a draft', hint: 'Only you see it; you can share it with an Advising Student for feedback.' },
              { value: true, label: 'Submit to my advisor', hint: 'The advisor approves it or asks for changes.' }].map((option) => (
              <label key={option.label} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 ${submitNow === option.value ? 'border-primary bg-primary-container' : 'border-outline-variant bg-surface-container-lowest'}`}>
                <input type="radio" name="report-submit" className="mt-1 h-4 w-4 accent-primary" checked={submitNow === option.value} onChange={() => setSubmitNow(option.value)} />
                <span>
                  <span className="block text-body font-medium text-on-surface">{option.label}</span>
                  <span className="block text-caption text-on-surface-variant">{option.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </FormDialog>
  );
};

export default ReportEditorDialog;
