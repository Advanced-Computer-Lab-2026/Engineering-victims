import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { ApiError } from '../../lib/api';
import {
  createExamChangeRequest,
  fetchExamSuggestions,
  generateExamSuggestions,
  overrideExamConflict,
} from '../../lib/examService';
import {
  conflictStatusTone,
  conflictTypeLabel,
  formatExamDate,
  severityTone,
} from '../../lib/examDisplay';
import type { ExamConflictGroup, ExamMeta, ExamSuggestion } from '../../lib/types';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';

interface ExamConflictDrawerProps {
  group: ExamConflictGroup | null;
  meta: ExamMeta;
  canResolve: boolean;
  onClose: () => void;
  onChanged: () => void;
}

const ConstraintRow: React.FC<{ ok: boolean; label: string }> = ({ ok, label }) => (
  <li className="flex items-center gap-2 text-caption">
    {ok ? (
      <Check className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
    ) : (
      <X className="h-3.5 w-3.5 shrink-0 text-error" aria-hidden />
    )}
    <span className={ok ? 'text-on-surface' : 'text-error'}>{label}</span>
  </li>
);

const ExamConflictDrawer: React.FC<ExamConflictDrawerProps> = ({ group, meta, canResolve, onClose, onChanged }) => {
  const trapRef = useFocusTrap<HTMLElement>(Boolean(group));
  const [suggestions, setSuggestions] = useState<ExamSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<ExamSuggestion | null>(null);
  const [proposedDate, setProposedDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [roomId, setRoomId] = useState('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [revalidation, setRevalidation] = useState<{
    valid: boolean;
    blockers: string[];
    warnings: string[];
    affectedStudentsCount: number;
  } | null>(null);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [isOverriding, setIsOverriding] = useState(false);

  const sampleConflictId = group?.sampleConflictId ?? null;
  const openConflicts = group?.affectedStudents.filter((student) => ['Open', 'Under Review'].includes(student.status)) ?? [];

  useEffect(() => {
    if (!sampleConflictId) return;
    setSuggestions([]);
    setSelected(null);
    setError(null);
    setNotice(null);
    setRevalidation(null);
    setOverrideOpen(false);
    setOverrideReason('');
    setIsLoading(true);
    fetchExamSuggestions(sampleConflictId)
      .then((response) => setSuggestions(response.suggestions))
      .catch((err: ApiError) => setError(err.message || 'Could not load alternative slots.'))
      .finally(() => setIsLoading(false));
  }, [sampleConflictId]);

  useEffect(() => {
    if (!group) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting && !isOverriding) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [group, isSubmitting, isOverriding, onClose]);

  if (!group) return null;

  const generate = async () => {
    if (!sampleConflictId) return;
    setIsGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const response = await generateExamSuggestions(sampleConflictId);
      setSuggestions(response.suggestions);
      setNotice(
        response.suggestions.length > 0
          ? `${response.suggestions.length} conflict-free slot(s) found. Each one was checked against every student enrolled in the affected exam.`
          : 'No conflict-free slot exists inside this exam period with the current rooms and locks. Record an authorized override or adjust the constraints.'
      );
    } catch (err) {
      setError((err as ApiError).message || 'Could not generate alternative slots.');
    } finally {
      setIsGenerating(false);
    }
  };

  const chooseSuggestion = (suggestion: ExamSuggestion) => {
    setSelected(suggestion);
    setProposedDate(suggestion.proposedDate);
    setStartTime(suggestion.startTime);
    setEndTime(suggestion.endTime);
    setRoomId(suggestion.roomId ?? '');
    setReason(
      `Move ${suggestion.targetExam?.courseCode ?? 'the exam'} to ${formatExamDate(suggestion.proposedDate)} ${suggestion.startTime}–${suggestion.endTime} to clear the ${conflictTypeLabel(group.conflictType).toLowerCase()}.`
    );
    setRevalidation(null);
    setNotice(null);
    setOverrideOpen(false);
  };

  const submitChange = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected?.targetExam) return;
    setError(null);
    setNotice(null);
    if (!proposedDate || !startTime || !endTime) {
      setError('Choose the proposed date and both times.');
      return;
    }
    if (reason.trim().length < 3) {
      setError('Explain why this change is needed.');
      return;
    }
    const room = meta.rooms.find((entry) => entry.id === roomId);

    setIsSubmitting(true);
    try {
      const response = await createExamChangeRequest({
        examId: selected.targetExam.id,
        conflictId: group.affectedStudents[0]?.conflictId ?? null,
        proposedDate,
        startTime,
        endTime,
        roomId: room?.id ?? null,
        roomCode: room?.roomCode ?? selected.roomCode,
        reason: reason.trim(),
      });
      setRevalidation(response.revalidation);
      if (response.revalidation.valid) {
        setNotice('Change request submitted for approval. The affected conflicts are now Under Review.');
        setSelected(null);
        onChanged();
      } else {
        setNotice(null);
      }
    } catch (err) {
      const apiError = err as ApiError;
      setError(apiError.message || 'Could not submit the change request.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const overrideGroup = async () => {
    setOverrideError(null);
    if (overrideReason.trim().length < 5) {
      setOverrideError('Record a justification of at least 5 characters.');
      return;
    }
    if (openConflicts.length === 0) return;

    setIsOverriding(true);
    let completed = 0;
    try {
      for (const student of openConflicts) {
        await overrideExamConflict(student.conflictId, overrideReason.trim());
        completed += 1;
      }
      setNotice(
        `${completed} conflict${completed === 1 ? '' : 's'} overridden. The reason is attached to every affected student record.`
      );
      setOverrideOpen(false);
      setOverrideReason('');
      onChanged();
    } catch (err) {
      setOverrideError(
        completed > 0
          ? `${completed} conflict(s) were overridden, then the server rejected the next one: ${(err as ApiError).message}`
          : (err as ApiError).message || 'Could not record the override.'
      );
    } finally {
      setIsOverriding(false);
    }
  };

  return (
    <div className="fixed inset-0 z-modal flex justify-end">
      <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={onClose} aria-hidden />
      <aside
        ref={trapRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-conflict-drawer-title"
        className="relative flex h-full w-full max-w-2xl flex-col border-l border-outline-variant bg-surface-container-lowest shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-outline-variant p-5">
          <div className="min-w-0">
            <p className="text-caption font-semibold uppercase tracking-eyebrow text-primary">Conflict group</p>
            <h2 id="exam-conflict-drawer-title" className="mt-1 text-h3 font-bold text-on-surface">
              {conflictTypeLabel(group.conflictType)}
            </h2>
            <p className="mt-1 text-caption text-on-surface-variant">
              {group.affectedStudents.length} affected student{group.affectedStudents.length === 1 ? '' : 's'} ·{' '}
              {group.exams.map((exam) => exam.courseCode).join(' / ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close conflict details"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={severityTone(group.severity)} dot>
              {group.severity} severity
            </Badge>
            <Badge tone={group.isMandatory ? 'rose' : 'neutral'}>
              {group.isMandatory ? 'Mandatory — blocks publishing' : 'Advisory'}
            </Badge>
            {group.openCount > 0 && <Badge tone="rose">{group.openCount} open</Badge>}
            {group.underReviewCount > 0 && <Badge tone="amber">{group.underReviewCount} under review</Badge>}
            {group.overriddenCount > 0 && <Badge tone="sky">{group.overriddenCount} overridden</Badge>}
          </div>

          {error && (
            <AlertBanner tone="error" title="The last action did not complete" onDismiss={() => setError(null)}>
              {error}
            </AlertBanner>
          )}
          {notice && (
            <AlertBanner tone="success" title="Saved" onDismiss={() => setNotice(null)}>
              {notice}
            </AlertBanner>
          )}

          <section aria-labelledby="conflict-exams-heading">
            <h3 id="conflict-exams-heading" className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
              Exams involved
            </h3>
            <ul className="mt-2 divide-y divide-outline-variant rounded-xl border border-outline-variant bg-surface-container-low">
              {group.exams.map((exam) => (
                <li key={exam.id} className="p-3">
                  <p className="text-body font-semibold text-on-surface">
                    <span className="font-mono text-primary">{exam.courseCode}</span> {exam.courseName}
                  </p>
                  <p className="mt-0.5 text-caption text-on-surface-variant">
                    {formatExamDate(exam.examDate)} · {exam.startTime}–{exam.endTime} · {exam.roomCode}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="affected-students-heading">
            <h3 id="affected-students-heading" className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
              Affected students
            </h3>
            <ul className="mt-2 max-h-64 divide-y divide-outline-variant overflow-y-auto rounded-xl border border-outline-variant bg-surface-container-low">
              {group.affectedStudents.map((entry) => (
                <li key={entry.conflictId} className="flex flex-wrap items-start gap-2 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-body text-on-surface">
                      {entry.student?.fullName ?? 'Student record unavailable'}
                      {entry.student?.studentId ? (
                        <span className="ml-2 font-mono text-caption text-on-surface-variant">{entry.student.studentId}</span>
                      ) : null}
                    </p>
                    <p className="mt-0.5 text-caption text-on-surface-variant">{entry.description}</p>
                    {entry.overrideReason && (
                      <p className="mt-1 text-caption text-on-surface">
                        <span className="font-semibold">Override reason:</span> {entry.overrideReason}
                      </p>
                    )}
                  </div>
                  <Badge tone={conflictStatusTone(entry.status)} dot>
                    {entry.status}
                  </Badge>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="suggestions-heading">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 id="suggestions-heading" className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
                  Alternative slots
                </h3>
                <p className="mt-0.5 text-caption text-on-surface-variant">
                  Checked against every student enrolled in the moved exam, not only the student above.
                </p>
              </div>
              {canResolve && (
                <CustomButton
                  variant="secondary"
                  size="sm"
                  icon={suggestions.length > 0 ? <RefreshCw className="h-4 w-4" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
                  isLoading={isGenerating}
                  onClick={() => void generate()}
                >
                  {suggestions.length > 0 ? 'Regenerate' : 'Generate slots'}
                </CustomButton>
              )}
            </div>

            {isLoading ? (
              <p className="mt-3 flex items-center gap-2 rounded-xl border border-outline-variant bg-surface-container-low p-4 text-body text-on-surface-variant">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Loading suggestions…
              </p>
            ) : suggestions.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-outline-variant bg-surface-container-low p-4 text-caption text-on-surface-variant">
                No saved suggestions. {canResolve ? 'Generate slots to search the whole exam period.' : 'The Coordinator can generate alternatives.'}
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {suggestions.map((suggestion, index) => (
                  <li
                    key={suggestion.id}
                    className={`rounded-xl border p-3 ${
                      selected?.id === suggestion.id ? 'border-primary bg-primary-container/40' : 'border-outline-variant bg-surface-container-low'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-body font-semibold text-on-surface">
                          #{index + 1} · {formatExamDate(suggestion.proposedDate)} · {suggestion.startTime}–{suggestion.endTime}
                        </p>
                        <p className="mt-0.5 text-caption text-on-surface-variant">
                          {suggestion.targetExam?.courseCode ?? 'Exam'} · Room {suggestion.roomCode || 'TBA'}
                          {suggestion.roomCapacity != null ? ` (${suggestion.roomCapacity} seats)` : ''} ·{' '}
                          {suggestion.affectedStudentsCount} student warning(s)
                        </p>
                      </div>
                      {canResolve && (
                        <CustomButton
                          variant={selected?.id === suggestion.id ? 'secondary' : 'primary'}
                          size="sm"
                          icon={<ArrowRight className="h-4 w-4" aria-hidden />}
                          onClick={() => chooseSuggestion(suggestion)}
                        >
                          Propose
                        </CustomButton>
                      )}
                    </div>
                    {suggestion.constraintResults.notes.length > 0 && (
                      <p className="mt-2 text-caption text-on-surface-variant">
                        {suggestion.constraintResults.notes.join(' ')}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {selected?.targetExam && (
            <form onSubmit={submitChange} className="space-y-3 rounded-xl border border-primary bg-surface-container-low p-4">
              <h3 className="text-body font-bold text-on-surface">
                Submit a change request for {selected.targetExam.courseCode}
              </h3>
              <p className="text-caption text-on-surface-variant">
                The approval step re-runs every constraint below against the live timetable before applying it.
              </p>

              <div className="grid gap-3 sm:grid-cols-3">
                <CustomInput
                  label="Date"
                  type="date"
                  value={proposedDate}
                  onChange={(event) => setProposedDate(event.target.value)}
                  required
                />
                <CustomInput
                  label="Start"
                  type="time"
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                  required
                />
                <CustomInput
                  label="End"
                  type="time"
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                  required
                />
              </div>

              <Select
                label="Room"
                value={roomId}
                onChange={(event) => setRoomId(event.target.value)}
                options={[
                  { value: '', label: 'Keep proposed room / no room' },
                  ...meta.rooms.map((room) => ({
                    value: room.id,
                    label: `${room.roomCode} · ${room.building} (${room.capacity} seats)${room.status === 'Available' ? '' : ` · ${room.status}`}`,
                  })),
                ]}
              />

              <label className="block text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant" htmlFor="exam-change-reason">
                Reason for the change
              </label>
              <textarea
                id="exam-change-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                maxLength={1000}
                className="w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-body text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                required
              />

              {revalidation && (
                <AlertBanner tone={revalidation.valid ? 'success' : 'error'} title={revalidation.valid ? 'Ready for approval' : 'The slot failed revalidation'}>
                  {revalidation.valid ? (
                    <p>Clear for all {revalidation.affectedStudentsCount} student warning(s) checked and every enrolled student.</p>
                  ) : (
                    <ul className="list-disc space-y-1 pl-4">
                      {revalidation.blockers.map((blocker) => (
                        <li key={blocker}>{blocker}</li>
                      ))}
                    </ul>
                  )}
                  {revalidation.warnings.length > 0 && (
                    <ul className="mt-1 list-disc space-y-1 pl-4">
                      {revalidation.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  )}
                </AlertBanner>
              )}

              <div className="flex flex-wrap justify-end gap-2">
                <CustomButton variant="secondary" size="sm" onClick={() => setSelected(null)}>
                  Cancel
                </CustomButton>
                <CustomButton type="submit" size="sm" isLoading={isSubmitting} icon={<ArrowRight className="h-4 w-4" aria-hidden />}>
                  Submit for approval
                </CustomButton>
              </div>
            </form>
          )}

          {canResolve && openConflicts.length > 0 && (
            <section aria-labelledby="override-heading" className="rounded-xl border border-warning bg-warning-container/40 p-4">
              <h3 id="override-heading" className="flex items-center gap-2 text-body font-bold text-on-surface">
                <ShieldCheck className="h-4 w-4" aria-hidden />
                Authorized override
              </h3>
              <p className="mt-1 text-caption text-on-surface-variant">
                An override marks {openConflicts.length} open conflict(s) as accepted without moving an exam. Publishing is
                allowed only when every mandatory conflict is resolved or has a recorded override.
              </p>
              {!overrideOpen ? (
                <div className="mt-3">
                  <CustomButton
                    variant="secondary"
                    size="sm"
                    icon={<AlertTriangle className="h-4 w-4" aria-hidden />}
                    onClick={() => setOverrideOpen(true)}
                  >
                    Record an override
                  </CustomButton>
                </div>
              ) : (
                <div className="mt-3 space-y-2">
                  {overrideError && <AlertBanner tone="error">{overrideError}</AlertBanner>}
                  <label htmlFor="exam-override-reason" className="block text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
                    Justification (required)
                  </label>
                  <textarea
                    id="exam-override-reason"
                    value={overrideReason}
                    onChange={(event) => setOverrideReason(event.target.value)}
                    rows={3}
                    maxLength={1000}
                    className="w-full resize-y rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-body text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
                    placeholder="e.g. Registrar approved the shared hall and staggered start times."
                  />
                  <div className="flex flex-wrap justify-end gap-2">
                    <CustomButton variant="secondary" size="sm" disabled={isOverriding} onClick={() => setOverrideOpen(false)}>
                      Cancel
                    </CustomButton>
                    <CustomButton
                      variant="danger"
                      size="sm"
                      isLoading={isOverriding}
                      icon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
                      onClick={() => void overrideGroup()}
                    >
                      Record override
                    </CustomButton>
                  </div>
                </div>
              )}
            </section>
          )}

          {selected && (
            <p className="text-caption text-on-surface-variant">
              {selected.constraintResults.zeroNewStudentConflicts ? (
                <span className="inline-flex items-center gap-1 text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> No new student conflicts
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-error">
                  <XCircle className="h-3.5 w-3.5" aria-hidden /> Creates student conflicts
                </span>
              )}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant p-4">
          <div className="flex flex-wrap gap-2">
            {selected && (
              <>
                <ConstraintRow ok={selected.constraintResults.insidePeriod} label="Inside period" />
                <ConstraintRow ok={selected.constraintResults.durationPreserved} label="Duration kept" />
                <ConstraintRow ok={selected.constraintResults.fixedConstraintsRespected} label="Locks respected" />
                <ConstraintRow ok={selected.constraintResults.zeroNewStudentConflicts} label="No new conflicts" />
              </>
            )}
          </div>
          <CustomButton variant="secondary" size="sm" onClick={onClose}>
            Close
          </CustomButton>
        </div>
      </aside>
    </div>
  );
};

export default ExamConflictDrawer;
