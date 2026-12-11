import React, { useEffect, useState } from 'react';
import { MessageSquareWarning, X } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { createExamIssue, EXAM_ISSUE_TYPES } from '../../lib/examService';
import type { ExamIssueType, StudentExamTimetableExam, StudentExamTimetableResponse } from '../../lib/types';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import AlertBanner from '../ui/AlertBanner';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';

interface ExamIssueDialogProps {
  open: boolean;
  data: StudentExamTimetableResponse;
  onClose: () => void;
  onSubmitted: (message: string) => void;
}

const ExamIssueDialog: React.FC<ExamIssueDialogProps> = ({ open, data, onClose, onSubmitted }) => {
  const trapRef = useFocusTrap<HTMLFormElement>(open);
  const [examId, setExamId] = useState('');
  const [issueType, setIssueType] = useState<ExamIssueType>('Missing Exam');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setExamId('');
    setIssueType('Missing Exam');
    setDescription('');
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isSubmitting, onClose]);

  if (!open) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (description.trim().length < 5) {
      setError('Describe the problem in at least 5 characters so the Coordinator can act on it.');
      return;
    }
    setIsSubmitting(true);
    try {
      await createExamIssue({
        periodId: data.period?.id ?? null,
        examId: examId || null,
        issueType,
        description: description.trim(),
      });
      onSubmitted('Issue reported. The Coordinator has been notified and can respond from the Student Issues tab.');
    } catch (err) {
      setError((err as ApiError).message || 'Could not submit the report.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const examOptions: Array<{ value: string; label: string }> = [
    { value: '', label: 'Not tied to a specific exam' },
    ...data.exams.map((exam: StudentExamTimetableExam) => ({
      value: exam.id,
      label: `${exam.courseCode} · ${exam.examDate} ${exam.startTime}`,
    })),
  ];

  return (
    <div className="fixed inset-0 z-toast flex items-center justify-center p-4">
      <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={isSubmitting ? undefined : onClose} aria-hidden />
      <form
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-issue-dialog-title"
        onSubmit={submit}
        className="relative flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-elevation-3"
      >
        <div className="flex items-start gap-3 border-b border-outline-variant p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary bg-primary-container text-on-primary-container">
            <MessageSquareWarning className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="exam-issue-dialog-title" className="text-body-lg font-bold text-on-surface">
              Report an exam timetable issue
            </h2>
            <p className="mt-0.5 text-caption text-on-surface-variant">
              {data.period?.name ?? 'No exam period selected'} · goes to the Coordinator, not to a public board.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {error && (
            <AlertBanner tone="error" title="The report was not submitted">
              {error}
            </AlertBanner>
          )}

          <Select
            label="Exam (optional)"
            value={examId}
            onChange={(event) => setExamId(event.target.value)}
            options={examOptions}
          />

          <Select
            label="What is wrong?"
            value={issueType}
            onChange={(event) => setIssueType(event.target.value as ExamIssueType)}
            options={EXAM_ISSUE_TYPES.map((type) => ({ value: type, label: type }))}
          />

          <div>
            <CustomInput
              label="Description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="What did you expect, and what does the timetable show instead?"
              maxLength={1000}
              required
            />
            <p className="mt-1 text-right text-caption text-on-surface-variant">{description.length}/1000</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-outline-variant p-5">
          <CustomButton variant="secondary" disabled={isSubmitting} onClick={onClose}>
            Cancel
          </CustomButton>
          <CustomButton type="submit" isLoading={isSubmitting}>
            Submit report
          </CustomButton>
        </div>
      </form>
    </div>
  );
};

export default ExamIssueDialog;
