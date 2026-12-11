import React, { useEffect, useId } from 'react';
import { Check, CircleAlert, CircleDashed, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import Badge from '../ui/Badge';
import CustomButton from '../ui/CustomButton';
import AlertBanner from '../ui/AlertBanner';
import { LIFECYCLE, STATUS_TONE, lifecycleIndex } from '../../lib/internshipDisplay';
import type { Check as CheckItem, InternshipStatus } from '../../lib/internshipsService';

export const fieldClass =
  'w-full rounded-lg border border-outline bg-surface-container-lowest px-3 py-3 text-body text-on-surface placeholder:text-on-surface-variant transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60';

export const labelClass = 'text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant';

export const StatusBadge: React.FC<{ status: InternshipStatus }> = ({ status }) => (
  <Badge tone={STATUS_TONE[status]} dot>
    {status}
  </Badge>
);

/** Multi-line field with the same label, hint and error contract as CustomInput. */
export const TextArea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string }> = ({
  label,
  hint,
  error,
  id,
  className = '',
  ...props
}) => {
  const generated = useId();
  const fieldId = id ?? generated;
  const describedBy = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div className={`flex w-full flex-col gap-1.5 ${className}`}>
      <label htmlFor={fieldId} className={labelClass}>
        {label}
      </label>
      <textarea
        id={fieldId}
        rows={4}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...props}
        className={`${fieldClass} resize-y ${error ? 'border-error focus:border-error focus:ring-error' : ''}`}
      />
      {error ? (
        <p id={`${fieldId}-error`} role="alert" className="text-caption text-error">
          {error}
        </p>
      ) : hint ? (
        <p id={`${fieldId}-hint`} className="text-caption text-on-surface-variant">
          {hint}
        </p>
      ) : null}
    </div>
  );
};

/**
 * Modal form shell shared by every internship action, matching ExamPeriodDialog:
 * scrim, focus trap, Escape to close, and exactly one primary (submit) action.
 */
export const FormDialog: React.FC<{
  open: boolean;
  title: string;
  description?: string;
  icon: React.ReactNode;
  submitLabel: string;
  submitVariant?: 'primary' | 'danger';
  isSaving: boolean;
  error?: string | null;
  wide?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: React.ReactNode;
}> = ({ open, title, description, icon, submitLabel, submitVariant = 'primary', isSaving, error, wide, onClose, onSubmit, children }) => {
  const trapRef = useFocusTrap<HTMLFormElement>(open);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isSaving, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-toast flex items-center justify-center p-4">
      <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={isSaving ? undefined : onClose} aria-hidden />
      <form
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        className={`relative flex max-h-[90vh] w-full flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-elevation-3 ${wide ? 'max-w-2xl' : 'max-w-lg'}`}
      >
        <div className="flex items-start gap-3 border-b border-outline-variant p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary bg-primary-container text-on-primary-container">
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-body-lg font-bold text-on-surface">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-caption text-on-surface-variant">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="space-y-4 overflow-y-auto p-5">
          {error && (
            <AlertBanner tone="error" title="Not saved">
              {error}
            </AlertBanner>
          )}
          {children}
        </div>
        <div className="flex justify-end gap-2 border-t border-outline-variant p-5">
          <CustomButton variant="secondary" disabled={isSaving} onClick={onClose}>
            Cancel
          </CustomButton>
          <CustomButton type="submit" variant={submitVariant} isLoading={isSaving}>
            {submitLabel}
          </CustomButton>
        </div>
      </form>
    </div>
  );
};

/** Requirement list: met items are ticked, unmet ones say what is missing. */
export const CheckList: React.FC<{ checks: CheckItem[]; label: string }> = ({ checks, label }) => (
  <ul aria-label={label} className="space-y-2">
    {checks.map((check) => (
      <li key={check.key} className="flex items-start gap-3">
        <span
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
            check.met ? 'bg-success text-on-success' : 'border border-outline text-on-surface-variant'
          }`}
        >
          {check.met ? <Check className="h-3 w-3" aria-hidden /> : <CircleDashed className="h-3 w-3" aria-hidden />}
        </span>
        <span className="min-w-0">
          <span className="block text-body text-on-surface">
            {check.label}
            <span className="sr-only">{check.met ? ' (met)' : ' (not met)'}</span>
          </span>
          <span className="block text-caption text-on-surface-variant">{check.detail}</span>
        </span>
      </li>
    ))}
  </ul>
);

/** Horizontal lifecycle; alternative outcomes are named in place of the current step. */
export const LifecycleSteps: React.FC<{ status: InternshipStatus }> = ({ status }) => {
  const current = lifecycleIndex(status);
  const off = current === -1;
  return (
    <div>
      <ol className="grid grid-cols-5 gap-2" aria-label="Internship lifecycle">
        {LIFECYCLE.map((step, index) => {
          const state = status === 'Completed' || index < current ? 'done' : index === current ? 'current' : 'next';
          return (
            <li
              key={step.label}
              aria-current={state === 'current' ? 'step' : undefined}
              className={`flex items-center justify-center gap-2 rounded-lg px-2 py-2 md:justify-start md:px-3 ${state === 'current' ? 'bg-primary-container' : 'bg-surface-container-low'}`}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-caption font-semibold ${
                  state === 'done' ? 'bg-success text-on-success' : state === 'current' ? 'bg-primary text-on-primary' : 'border border-outline-variant text-on-surface-variant'
                }`}
              >
                {state === 'done' ? <Check className="h-3.5 w-3.5" aria-hidden /> : index + 1}
              </span>
              <span className={`sr-only text-caption md:not-sr-only ${state === 'current' ? 'font-semibold text-on-primary-container' : 'text-on-surface-variant'}`}>
                {step.label}
                {state !== 'next' && <span className="sr-only">{state === 'done' ? ' (done)' : ' (current)'}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {!off && (
        <p className="mt-2 text-caption font-semibold text-on-surface md:hidden" aria-hidden>
          Step {current + 1} of {LIFECYCLE.length}: {LIFECYCLE[current].label}
        </p>
      )}
      {off && (
        <p className="mt-2 flex items-center gap-2 text-caption text-on-surface-variant">
          <CircleAlert className="h-4 w-4" aria-hidden /> This internship left the lifecycle: {status}.
        </p>
      )}
    </div>
  );
};

/** Labelled read-only value, for record details. */
export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="min-w-0">
    <dt className={labelClass}>{label}</dt>
    <dd className="mt-1 break-words text-body text-on-surface">{children}</dd>
  </div>
);
