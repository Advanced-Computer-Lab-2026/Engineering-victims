import React, { useEffect, useId } from 'react';
import { X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import Badge, { type BadgeTone } from '../ui/Badge';
import CustomButton from '../ui/CustomButton';
import AlertBanner from '../ui/AlertBanner';
import type { HydratedPlanTeam, ProjectStatus } from '../../lib/projectMatchmakingService';

export const STATUS_TONE: Record<ProjectStatus, BadgeTone> = {
  Draft: 'neutral',
  Open: 'emerald',
  Notice: 'amber',
  Finalized: 'indigo',
};

export const STATUS_LABEL: Record<ProjectStatus, string> = {
  Draft: 'Draft',
  Open: 'Open for teams',
  Notice: '1-Day Notice',
  Finalized: 'Finalized',
};

export const PLAN_ACTION_META: Record<HydratedPlanTeam['proposedAction'], { label: string; tone: BadgeTone }> = {
  keep: { label: 'Staying intact', tone: 'emerald' },
  receive_merge: { label: 'Receiving merge', tone: 'indigo' },
  merge_into: { label: 'Merging into another team', tone: 'amber' },
  break_up: { label: 'Scheduled for breakup', tone: 'rose' },
  accept_small: { label: 'Accepted (small team)', tone: 'indigo' },
  new_autofill_team: { label: 'New autofill team', tone: 'indigo' },
};

export const ProjectStatusBadge: React.FC<{ status: ProjectStatus }> = ({ status }) => (
  <Badge tone={STATUS_TONE[status]} dot>
    {STATUS_LABEL[status]}
  </Badge>
);

export const formatDateTime = (value: string | null | undefined) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const formatCountdown = (targetIso: string | null | undefined) => {
  if (!targetIso) return null;
  const diff = new Date(targetIso).getTime() - Date.now();
  if (Number.isNaN(diff)) return null;
  if (diff <= 0) return 'Deadline reached';
  const hours = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  if (hours >= 48) {
    const days = Math.floor(hours / 24);
    return `${days}d ${hours % 24}h left`;
  }
  if (hours >= 1) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
};

export const errorText = (caught: unknown, fallback: string) =>
  caught instanceof Error && caught.message ? caught.message : fallback;

export const localInputValue = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export const ProjectTextArea: React.FC<
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string; error?: string }
> = ({ label, hint, error, id, className = '', ...props }) => {
  const generated = useId();
  const fieldId = id ?? generated;
  return (
    <div className={`flex w-full flex-col gap-1.5 ${className}`}>
      <label htmlFor={fieldId} className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
        {label}
      </label>
      <textarea
        id={fieldId}
        rows={3}
        aria-invalid={error ? true : undefined}
        {...props}
        className={`w-full resize-y rounded-lg border bg-surface-container-lowest px-3 py-3 text-body text-on-surface placeholder:text-on-surface-variant transition-colors focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60 ${
          error ? 'border-error focus:border-error focus:ring-error' : 'border-outline'
        }`}
      />
      {error ? (
        <p role="alert" className="text-caption text-error">{error}</p>
      ) : hint ? (
        <p className="text-caption text-on-surface-variant">{hint}</p>
      ) : null}
    </div>
  );
};

export const ProjectModal: React.FC<{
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
}> = ({
  open,
  title,
  description,
  icon,
  submitLabel,
  submitVariant = 'primary',
  isSaving,
  error,
  wide,
  onClose,
  onSubmit,
  children,
}) => {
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
    <div
      className="fixed inset-0 z-modal flex items-center justify-center bg-scrim/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
    >
      <form
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
        noValidate
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest shadow-elevation-3 ${
          wide ? 'max-w-2xl' : 'max-w-lg'
        }`}
      >
        <div className="flex items-start gap-3 border-b border-outline-variant px-6 py-4">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-container text-on-primary-container">
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-h3 font-semibold text-on-surface">
              {title}
            </h2>
            {description && <p className="mt-1 text-caption text-on-surface-variant">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close dialog"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {error && <AlertBanner tone="error">{error}</AlertBanner>}
          {children}
        </div>

        <div className="flex flex-wrap justify-end gap-3 border-t border-outline-variant px-6 py-4">
          <CustomButton type="button" variant="secondary" disabled={isSaving} onClick={onClose}>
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
