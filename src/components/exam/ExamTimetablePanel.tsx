import React, { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  CalendarPlus,
  DoorOpen,
  FileSpreadsheet,
  Loader2,
  Pencil,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { ApiError } from '../../lib/api';
import { cancelExamEvent, fetchExamEvents } from '../../lib/examService';
import { eventStatusTone, formatExamDate, formatExamTime } from '../../lib/examDisplay';
import type { ExamEvent, ExamMeta, ExamPeriod } from '../../lib/types';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import ConfirmDialog from '../ui/ConfirmDialog';
import CustomButton from '../ui/CustomButton';
import EmptyState from '../ui/EmptyState';
import ExamEventDialog from './ExamEventDialog';
import ExamImportDialog from './ExamImportDialog';
import ExamRoomsDialog from './ExamRoomsDialog';

interface ExamTimetablePanelProps {
  period: ExamPeriod;
  meta: ExamMeta;
  canManage: boolean;
  canManageRooms: boolean;
  onChanged: () => void;
  onRefreshMeta: () => void;
  onNotice: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const ExamTimetablePanel: React.FC<ExamTimetablePanelProps> = ({
  period,
  meta,
  canManage,
  canManageRooms,
  onChanged,
  onRefreshMeta,
  onNotice,
}) => {
  const [events, setEvents] = useState<ExamEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<ExamEvent | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<ExamEvent | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  const load = useCallback(
    async (refresh = false) => {
      if (refresh) setIsRefreshing(true);
      else setIsLoading(true);
      setError(null);
      try {
        const response = await fetchExamEvents(period.id);
        setEvents(response.events);
      } catch (err) {
        setError((err as ApiError).message || 'Could not load the exam timetable.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [period.id]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditingEvent(null);
    setDialogOpen(true);
  };

  const openEdit = (event: ExamEvent) => {
    setEditingEvent(event);
    setDialogOpen(true);
  };

  const handleSaved = (message: string) => {
    setDialogOpen(false);
    setEditingEvent(null);
    onNotice('success', message);
    void load(true);
    onChanged();
  };

  const cancelExam = async () => {
    if (!cancelTarget) return;
    setIsCancelling(true);
    try {
      await cancelExamEvent(cancelTarget.id);
      setCancelTarget(null);
      onNotice('success', `${cancelTarget.course?.code ?? 'The exam'} was cancelled. Publish again to update the student timetable.`);
      void load(true);
      onChanged();
    } catch (err) {
      onNotice('error', (err as ApiError).message || 'Could not cancel the exam.');
    } finally {
      setIsCancelling(false);
    }
  };

  const activeCount = events.filter((event) => event.status !== 'Cancelled').length;
  const needsReview = events.filter((event) => event.status === 'Needs Review').length;

  return (
    <section aria-labelledby="exam-timetable-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="exam-timetable-heading" className="text-h3 font-bold text-on-surface">
            {period.name} timetable
          </h2>
          <p className="mt-0.5 text-caption text-on-surface-variant">
            {formatExamDate(period.startDate)} – {formatExamDate(period.endDate)} · {activeCount} active exam
            {activeCount === 1 ? '' : 's'}
            {needsReview > 0 ? ` · ${needsReview} need review` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CustomButton
            variant="secondary"
            size="sm"
            icon={<RotateCcw className="h-4 w-4" aria-hidden />}
            isLoading={isRefreshing}
            onClick={() => void load(true)}
          >
            Refresh
          </CustomButton>
          {canManageRooms && (
            <CustomButton
              variant="secondary"
              size="sm"
              icon={<DoorOpen className="h-4 w-4" aria-hidden />}
              onClick={() => setRoomsOpen(true)}
            >
              Rooms
            </CustomButton>
          )}
          {canManage && (
            <>
              <CustomButton
                variant="secondary"
                size="sm"
                icon={<FileSpreadsheet className="h-4 w-4" aria-hidden />}
                onClick={() => setImportOpen(true)}
              >
                Import CSV
              </CustomButton>
              <CustomButton
                size="sm"
                icon={<CalendarPlus className="h-4 w-4" aria-hidden />}
                onClick={openCreate}
              >
                Add exam
              </CustomButton>
            </>
          )}
        </div>
      </div>

      {period.status === 'Published' && (
        <AlertBanner tone="info" title="This timetable is published">
          Students keep seeing the last published version until you publish again. Every change here is recorded in the
          audit log.
        </AlertBanner>
      )}

      {error && (
        <AlertBanner tone="error" title="The timetable could not be loaded" onDismiss={() => setError(null)}>
          {error}
          <div className="mt-2">
            <CustomButton variant="secondary" size="sm" onClick={() => void load()}>
              Try again
            </CustomButton>
          </div>
        </AlertBanner>
      )}

      {isLoading ? (
        <Card role="status" className="flex items-center justify-center gap-2 p-12 text-body text-on-surface-variant">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          Loading exam events…
        </Card>
      ) : events.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-5 w-5" aria-hidden />}
          title="No exams scheduled in this period"
          description={
            canManage
              ? 'Add exams one at a time or import the whole sitting from a CSV file.'
              : 'The Coordinator has not added exam events to this period yet.'
          }
          action={canManage ? { label: 'Add the first exam', onClick: openCreate } : undefined}
        />
      ) : (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant px-4 py-3">
            <p className="text-caption font-semibold uppercase tracking-eyebrow text-on-surface-variant">
              Scheduled exams
            </p>
            <p className="text-caption text-on-surface-variant">{events.length} row(s), cancelled included</p>
          </div>
          <ul className="divide-y divide-outline-variant">
            {events.map((event) => {
              const cancelled = event.status === 'Cancelled';
              return (
                <li key={event.id} className={`p-4 ${cancelled ? 'opacity-60' : ''}`}>
                  <div className="flex flex-wrap items-start gap-4">
                    <div className="w-32 shrink-0">
                      <p className="text-body font-semibold text-on-surface">{formatExamDate(event.examDate)}</p>
                      <p className="mt-0.5 font-mono text-caption text-on-surface-variant">
                        {formatExamTime(event.startTime, event.endTime)}
                      </p>
                      <p className="mt-0.5 text-caption text-on-surface-variant">{event.durationMinutes} min</p>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-body font-semibold text-on-surface">
                          <span className="font-mono text-primary">{event.course?.code ?? 'COURSE'}</span>{' '}
                          {event.course?.name ?? ''}
                        </p>
                        <Badge tone={eventStatusTone(event.status)} dot>
                          {event.status}
                        </Badge>
                        <Badge tone="neutral">{event.examType}</Badge>
                      </div>
                      <p className="mt-1 text-caption text-on-surface-variant">
                        {event.sectionLabel} · {event.enrolledCount} enrolled · Room {event.roomCode || 'TBA'}
                        {event.room ? ` (${event.room.building}, ${event.room.capacity} seats)` : ''}
                      </p>
                      {event.invigilators.length > 0 && (
                        <p className="mt-1 text-caption text-on-surface-variant">
                          Invigilators: {event.invigilators.map((person) => person.fullName).join(', ')}
                        </p>
                      )}
                      {(event.fixedConstraints.notes ||
                        event.fixedConstraints.lockedDate ||
                        event.fixedConstraints.lockedTime ||
                        event.fixedConstraints.lockedRoom) && (
                        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-caption text-on-surface-variant">
                          {event.fixedConstraints.lockedDate && <span>Date locked</span>}
                          {event.fixedConstraints.lockedTime && <span>Time locked</span>}
                          {event.fixedConstraints.lockedRoom && <span>Room locked</span>}
                          {event.fixedConstraints.notes && <span>{event.fixedConstraints.notes}</span>}
                        </p>
                      )}
                    </div>

                    {canManage && !cancelled && (
                      <div className="flex shrink-0 flex-wrap gap-1">
                        <CustomButton
                          variant="ghost"
                          size="sm"
                          icon={<Pencil className="h-4 w-4" aria-hidden />}
                          onClick={() => openEdit(event)}
                        >
                          Edit
                        </CustomButton>
                        <CustomButton
                          variant="danger-ghost"
                          size="sm"
                          icon={<Trash2 className="h-4 w-4" aria-hidden />}
                          onClick={() => setCancelTarget(event)}
                        >
                          Cancel
                        </CustomButton>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {dialogOpen && (
        <ExamEventDialog
          open={dialogOpen}
          period={period}
          event={editingEvent}
          meta={meta}
          onClose={() => {
            setDialogOpen(false);
            setEditingEvent(null);
          }}
          onSaved={() => handleSaved(editingEvent ? 'Exam updated.' : 'Exam added to the timetable.')}
        />
      )}

      <ExamImportDialog
        open={importOpen}
        periodId={period.id}
        periodName={period.name}
        onClose={() => setImportOpen(false)}
        onImported={(count) => {
          setImportOpen(false);
          onNotice('success', `Imported ${count} exam event(s). Run a conflict scan to check every student timetable.`);
          void load(true);
          onChanged();
        }}
      />

      <ExamRoomsDialog
        open={roomsOpen}
        meta={meta}
        onClose={() => setRoomsOpen(false)}
        onChanged={onRefreshMeta}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        tone="danger"
        title="Cancel this exam?"
        message={
          cancelTarget ? (
            <>
              <strong>{cancelTarget.course?.code}</strong> on {formatExamDate(cancelTarget.examDate)} at{' '}
              {cancelTarget.startTime} will stop appearing in new scans and student timetables after the next publish.
              The exam record stays in the audit history.
            </>
          ) : (
            ''
          )
        }
        confirmLabel="Cancel exam"
        cancelLabel="Keep exam"
        isLoading={isCancelling}
        onConfirm={() => void cancelExam()}
        onCancel={() => setCancelTarget(null)}
      />
    </section>
  );
};

export default ExamTimetablePanel;
