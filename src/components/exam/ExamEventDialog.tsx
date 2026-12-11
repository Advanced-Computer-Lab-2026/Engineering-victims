import React, { useEffect, useMemo, useState } from 'react';
import { CalendarClock, X } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { createExamEvent, updateExamEvent } from '../../lib/examService';
import type { ExamEvent, ExamMeta, ExamPeriod, ExamType } from '../../lib/types';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import AlertBanner from '../ui/AlertBanner';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';

interface ExamEventDialogProps {
  open: boolean;
  period: ExamPeriod;
  event?: ExamEvent | null;
  meta: ExamMeta;
  onClose: () => void;
  onSaved: (event: ExamEvent) => void;
}

const ExamEventDialog: React.FC<ExamEventDialogProps> = ({ open, period, event, meta, onClose, onSaved }) => {
  const editing = Boolean(event);
  const trapRef = useFocusTrap<HTMLFormElement>(open);
  const [courseId, setCourseId] = useState('');
  const [examType, setExamType] = useState<ExamType>(period.examType);
  const [examDate, setExamDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  const [roomId, setRoomId] = useState('');
  const [studyGroup, setStudyGroup] = useState('');
  const [groupNumber, setGroupNumber] = useState('');
  const [semester, setSemester] = useState('');
  const [invigilatorIds, setInvigilatorIds] = useState<string[]>([]);
  const [lockedDate, setLockedDate] = useState(false);
  const [lockedTime, setLockedTime] = useState(false);
  const [lockedRoom, setLockedRoom] = useState(false);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const courseOptions = useMemo(
    () => meta.courses.map((course) => ({ value: course.id, label: `${course.code} · ${course.name}` })),
    [meta.courses]
  );
  const roomOptions = useMemo(
    () => [
      { value: '', label: 'No room yet' },
      ...meta.rooms.map((room) => ({
        value: room.id,
        label: `${room.roomCode} · ${room.building} (${room.capacity} seats)${room.status === 'Available' ? '' : ` · ${room.status}`}`,
      })),
    ],
    [meta.rooms]
  );

  useEffect(() => {
    if (!open) return;
    setCourseId(event?.course?.id ?? '');
    setExamType(event?.examType ?? period.examType);
    setExamDate(event?.examDate ?? period.startDate);
    setStartTime(event?.startTime ?? '09:00');
    setEndTime(event?.endTime ?? '11:00');
    setRoomId(event?.room?.id ?? '');
    setStudyGroup(event?.cohortFilter?.studyGroup ?? '');
    setGroupNumber(event?.cohortFilter?.groupNumber != null ? String(event.cohortFilter.groupNumber) : '');
    setSemester(event?.cohortFilter?.semester != null ? String(event.cohortFilter.semester) : '');
    setInvigilatorIds((event?.invigilators ?? []).map((person) => person.id));
    setLockedDate(Boolean(event?.fixedConstraints?.lockedDate));
    setLockedTime(Boolean(event?.fixedConstraints?.lockedTime));
    setLockedRoom(Boolean(event?.fixedConstraints?.lockedRoom));
    setNotes(event?.fixedConstraints?.notes ?? '');
    setError(null);
  }, [open, event, period]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape' && !isSaving) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, isSaving, onClose]);

  if (!open) return null;

  const toggleInvigilator = (id: string) =>
    setInvigilatorIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );

  const submit = async (formEvent: React.FormEvent) => {
    formEvent.preventDefault();
    setError(null);
    if (!editing && !courseId) return setError('Choose the course this exam is for.');
    if (!examDate) return setError('Choose the exam date.');
    if (examDate < period.startDate || examDate > period.endDate) {
      return setError(`Choose a date between ${period.startDate} and ${period.endDate}.`);
    }
    if (!startTime || !endTime || endTime <= startTime) return setError('The end time must be after the start time.');

    const cohortFilter = {
      studyGroup: studyGroup || null,
      groupNumber: groupNumber === '' ? null : Number(groupNumber),
      semester: semester === '' ? null : Number(semester),
    };
    const fixedConstraints = { lockedDate, lockedTime, lockedRoom, notes: notes.trim() };

    setIsSaving(true);
    try {
      const response = editing
        ? await updateExamEvent(event!.id, {
            examDate,
            startTime,
            endTime,
            roomId: roomId || null,
            fixedConstraints,
            invigilatorIds,
          })
        : await createExamEvent({
            periodId: period.id,
            courseId,
            examDate,
            startTime,
            endTime,
            roomId: roomId || null,
            examType,
            cohortFilter,
            fixedConstraints,
            invigilatorIds,
          });
      onSaved(response.event);
    } catch (err) {
      setError((err as ApiError).message || 'Could not save the exam.');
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
        aria-labelledby="exam-event-dialog-title"
        onSubmit={submit}
        className="relative flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-outline-variant bg-surface-container-lowest shadow-elevation-3"
      >
        <div className="flex items-start gap-3 border-b border-outline-variant p-5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-primary bg-primary-container text-on-primary-container">
            <CalendarClock className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="exam-event-dialog-title" className="text-body-lg font-bold text-on-surface">
              {editing ? 'Edit exam' : 'Add an exam'}
            </h2>
            <p className="mt-0.5 text-caption text-on-surface-variant">
              {period.name} · {period.startDate} to {period.endDate}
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

        <div className="space-y-5 overflow-y-auto p-5">
          {error && <AlertBanner tone="error" title="The exam was not saved">{error}</AlertBanner>}

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Course"
              value={courseId}
              onChange={(change) => setCourseId(change.target.value)}
              options={courseOptions}
              placeholder="Select a course"
              disabled={editing}
            />
            <Select
              label="Exam type"
              value={examType}
              onChange={(change) => setExamType(change.target.value as ExamType)}
              options={meta.examTypes.map((type) => ({ value: type, label: type }))}
              disabled={editing}
            />
          </div>

          <fieldset>
            <legend className="mb-2 text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
              Who sits this exam
            </legend>
            <div className="grid gap-4 sm:grid-cols-3">
              <Select
                label="Study group"
                value={studyGroup}
                onChange={(change) => setStudyGroup(change.target.value)}
                options={meta.studyGroups.map((group) => ({ value: group, label: group }))}
                placeholder="All enrolled"
              />
              <CustomInput
                label="Group number"
                type="number"
                min={1}
                value={groupNumber}
                onChange={(change) => setGroupNumber(change.target.value)}
                placeholder="Any group"
              />
              <CustomInput
                label="Semester"
                type="number"
                min={1}
                max={10}
                value={semester}
                onChange={(change) => setSemester(change.target.value)}
                placeholder="Any semester"
              />
            </div>
            <p className="mt-1.5 text-caption text-on-surface-variant">
              Leave all three empty to include every active student enrolled in the course.
            </p>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-3">
            <CustomInput
              label="Exam date"
              type="date"
              min={period.startDate}
              max={period.endDate}
              value={examDate}
              onChange={(change) => setExamDate(change.target.value)}
              required
            />
            <CustomInput
              label="Start time"
              type="time"
              value={startTime}
              onChange={(change) => setStartTime(change.target.value)}
              required
            />
            <CustomInput
              label="End time"
              type="time"
              value={endTime}
              onChange={(change) => setEndTime(change.target.value)}
              required
            />
          </div>

          <div>
            <Select
              label="Room"
              value={roomId}
              onChange={(change) => setRoomId(change.target.value)}
              options={roomOptions}
            />
            <p className="mt-1 text-caption text-on-surface-variant">
              Only rooms with enough seats for every enrolled student pass validation.
            </p>
          </div>

          <fieldset>
            <legend className="mb-2 text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
              Invigilators
            </legend>
            {meta.staff.length === 0 ? (
              <p className="text-caption text-on-surface-variant">No active Advisors or Coordinators are available.</p>
            ) : (
              <div className="max-h-40 overflow-y-auto rounded-lg border border-outline-variant bg-surface-container-low p-2">
                <div className="grid gap-1 sm:grid-cols-2">
                  {meta.staff.map((person) => (
                    <label
                      key={person.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-body text-on-surface hover:bg-surface-container"
                    >
                      <input
                        type="checkbox"
                        checked={invigilatorIds.includes(person.id)}
                        onChange={() => toggleInvigilator(person.id)}
                        className="h-4 w-4 accent-primary"
                      />
                      <span className="min-w-0 flex-1 truncate">{person.fullName}</span>
                      <span className="text-caption text-on-surface-variant">{person.role}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <p className="mt-1.5 text-caption text-on-surface-variant">
              Optional. The conflict scan warns when the same person is assigned to overlapping exams.
            </p>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
              Fixed scheduling constraints
            </legend>
            <div className="flex flex-wrap gap-4">
              {[
                { label: 'Date is locked', checked: lockedDate, set: setLockedDate },
                { label: 'Time is locked', checked: lockedTime, set: setLockedTime },
                { label: 'Room is locked', checked: lockedRoom, set: setLockedRoom },
              ].map((option) => (
                <label key={option.label} className="flex min-h-11 cursor-pointer items-center gap-2 text-body text-on-surface">
                  <input
                    type="checkbox"
                    checked={option.checked}
                    onChange={(change) => option.set(change.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  {option.label}
                </label>
              ))}
            </div>
            <label htmlFor="exam-constraint-notes" className="mt-3 block text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
              Constraint notes (optional)
            </label>
            <textarea
              id="exam-constraint-notes"
              value={notes}
              onChange={(change) => setNotes(change.target.value)}
              rows={2}
              maxLength={300}
              placeholder="e.g. Shares a hall with the graduation rehearsal."
              className="mt-1.5 w-full resize-y rounded-lg border border-outline-variant bg-surface-container-low px-3 py-2.5 text-body text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </fieldset>
        </div>

        <div className="flex justify-end gap-2 border-t border-outline-variant p-5">
          <CustomButton variant="secondary" disabled={isSaving} onClick={onClose}>
            Cancel
          </CustomButton>
          <CustomButton type="submit" isLoading={isSaving}>
            {editing ? 'Save exam' : 'Add exam'}
          </CustomButton>
        </div>
      </form>
    </div>
  );
};

export default ExamEventDialog;
