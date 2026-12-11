import React, { useEffect, useState } from 'react';
import { CalendarPlus, X } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { createExamPeriod, updateExamPeriod } from '../../lib/examService';
import type { ExamMeta, ExamPeriod, ExamType } from '../../lib/types';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import AlertBanner from '../ui/AlertBanner';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';

interface ExamPeriodDialogProps {
  open: boolean;
  period?: ExamPeriod | null;
  meta: ExamMeta;
  onClose: () => void;
  onSaved: (period: ExamPeriod) => void;
}

const ExamPeriodDialog: React.FC<ExamPeriodDialogProps> = ({ open, period, meta, onClose, onSaved }) => {
  const editing = Boolean(period);
  const trapRef = useFocusTrap<HTMLFormElement>(open);
  const [name, setName] = useState('');
  const [termId, setTermId] = useState('');
  const [examType, setExamType] = useState<ExamType>('Final');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(period?.name ?? '');
    setTermId(period?.termId ?? meta.terms[0]?.id ?? '');
    setExamType(period?.examType ?? 'Final');
    setStartDate(period?.startDate ?? '');
    setEndDate(period?.endDate ?? '');
    setError(null);
  }, [open, period, meta.terms]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isSaving, onClose]);

  if (!open) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (name.trim().length < 3) return setError('Give the exam period a name of at least 3 characters.');
    if (!termId) return setError('Select the academic term this exam period belongs to.');
    if (!startDate || !endDate) return setError('Enter both the first and last exam date.');
    if (startDate > endDate) return setError('The last exam date must be on or after the first.');

    setIsSaving(true);
    try {
      const response = editing
        ? await updateExamPeriod(period!.id, { name: name.trim(), examType, startDate, endDate })
        : await createExamPeriod({ name: name.trim(), termId, examType, startDate, endDate });
      onSaved(response.period);
    } catch (err) {
      setError((err as ApiError).message || 'Could not save the exam period.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-toast flex items-center justify-center p-4">
      <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={isSaving ? undefined : onClose} aria-hidden />
      <form
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-period-dialog-title"
        onSubmit={submit}
        className="relative flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-elevation-3"
      >
        <div className="flex items-start gap-3 border-b border-outline-variant p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary bg-primary-container text-on-primary-container">
            <CalendarPlus className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="exam-period-dialog-title" className="text-body-lg font-bold text-on-surface">
              {editing ? 'Edit exam period' : 'New exam period'}
            </h2>
            <p className="mt-0.5 text-caption text-on-surface-variant">
              {editing
                ? 'Changing the dates does not move existing exams until you edit them individually.'
                : 'A period is the date window every exam in this sitting must fall inside.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {error && <AlertBanner tone="error" title="The period was not saved">{error}</AlertBanner>}

          <CustomInput
            label="Period name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Spring 2026 Final Exams"
            maxLength={120}
            required
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Academic term"
              value={termId}
              onChange={(event) => setTermId(event.target.value)}
              options={meta.terms.map((term) => ({ value: term.id, label: term.label }))}
              placeholder="Select a term"
              disabled={editing}
            />
            <Select
              label="Exam type"
              value={examType}
              onChange={(event) => setExamType(event.target.value as ExamType)}
              options={meta.examTypes.map((type) => ({ value: type, label: type }))}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <CustomInput
              label="First exam date"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
              required
            />
            <CustomInput
              label="Last exam date"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(event) => setEndDate(event.target.value)}
              required
            />
          </div>
          {editing && (
            <p className="text-caption text-on-surface-variant">
              The academic term is fixed after creation so existing enrollments keep pointing at the same term.
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-outline-variant p-5">
          <CustomButton variant="secondary" disabled={isSaving} onClick={onClose}>
            Cancel
          </CustomButton>
          <CustomButton type="submit" isLoading={isSaving}>
            {editing ? 'Save changes' : 'Create period'}
          </CustomButton>
        </div>
      </form>
    </div>
  );
};

export default ExamPeriodDialog;
