import React from 'react';
import { CalendarClock, CheckCircle2, Clock, MapPin, ShieldAlert } from 'lucide-react';
import {
  conflictStatusTone,
  conflictTypeLabel,
  formatExamDate,
  minutesLabel,
  severityTone,
} from '../../lib/examDisplay';
import type {
  StudentExamTimetableConflict,
  StudentExamTimetableExam,
  StudentExamTimetableResponse,
} from '../../lib/types';
import Badge, { type BadgeTone } from '../ui/Badge';
import Card from '../ui/Card';
import EmptyState from '../ui/EmptyState';

const conflictStateTone = (state: StudentExamTimetableExam['conflictState']): BadgeTone =>
  state === 'Clear'
    ? 'emerald'
    : state === 'Conflict'
      ? 'rose'
      : state === 'Under Review'
        ? 'amber'
        : 'sky';

const groupByDate = (exams: StudentExamTimetableExam[]) => {
  const map = new Map<string, StudentExamTimetableExam[]>();
  exams.forEach((exam) => {
    const list = map.get(exam.examDate) ?? [];
    list.push(exam);
    map.set(exam.examDate, list);
  });
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
};

/** One exam, as a student reads it: when, where, and whether it clashes. */
const ExamRow: React.FC<{ exam: StudentExamTimetableExam }> = ({ exam }) => (
  <li className="flex flex-wrap items-start gap-3 p-4">
    <div className="w-28 shrink-0">
      <p className="font-mono text-body font-semibold text-on-surface">
        {exam.startTime}–{exam.endTime}
      </p>
      <p className="mt-0.5 text-caption text-on-surface-variant">{exam.durationMinutes} min</p>
    </div>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-body font-semibold text-on-surface">
          <span className="font-mono text-primary">{exam.courseCode}</span> {exam.courseName}
        </p>
        <Badge tone="neutral">{exam.examType}</Badge>
        <Badge tone={conflictStateTone(exam.conflictState)} dot>
          {exam.conflictState}
        </Badge>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-on-surface-variant">
        <span className="inline-flex items-center gap-1">
          <MapPin className="h-3.5 w-3.5" aria-hidden />
          {exam.roomCode || 'Room to be announced'}
          {exam.building ? ` · ${exam.building}` : ''}
        </span>
        <span>{exam.sectionLabel}</span>
      </p>
    </div>
  </li>
);

const ConflictCard: React.FC<{ conflict: StudentExamTimetableConflict }> = ({ conflict }) => (
  <li className="p-4">
    <div className="flex flex-wrap items-center gap-2">
      <Badge tone={severityTone(conflict.severity)} dot>
        {conflict.severity}
      </Badge>
      <Badge tone="neutral">{conflictTypeLabel(conflict.conflictType)}</Badge>
      <Badge tone={conflictStatusTone(conflict.status)}>{conflict.status}</Badge>
      {conflict.isMandatory && <Badge tone="rose">Must be resolved before publishing</Badge>}
    </div>
    <p className="mt-2 text-body text-on-surface">{conflict.description}</p>
    <ul className="mt-2 space-y-1 text-caption text-on-surface-variant">
      {conflict.exams.map((exam) => (
        <li key={exam.id}>
          <span className="font-mono text-on-surface">{exam.courseCode}</span> · {formatExamDate(exam.examDate)} ·{' '}
          {exam.startTime}–{exam.endTime} · {exam.roomCode}
        </li>
      ))}
    </ul>
    {(conflict.overlapMinutes != null || conflict.gapMinutes != null) && (
      <p className="mt-1 text-caption text-on-surface-variant">
        {conflict.overlapMinutes != null
          ? `${minutesLabel(conflict.overlapMinutes)} of overlap`
          : `${minutesLabel(conflict.gapMinutes)} rest gap`}
      </p>
    )}
  </li>
);

interface StudentExamTimetableProps {
  data: StudentExamTimetableResponse;
  readOnlyLabel?: string;
}

/**
 * The student-facing timetable: only this student's exams, the live conflict
 * state of each, and the conflicts themselves. Advisors see exactly the same
 * component with no editing controls.
 */
const StudentExamTimetable: React.FC<StudentExamTimetableProps> = ({ data, readOnlyLabel }) => {
  const byDate = groupByDate(data.exams);
  const version = data.latestPublishedVersion ? `Version ${data.latestPublishedVersion.versionNumber}` : 'Unpublished draft';
  const period = data.period;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Exams', value: data.summary.totalExams, icon: <CalendarClock className="h-4 w-4" aria-hidden /> },
          { label: 'Open conflicts', value: data.summary.openConflicts, icon: <ShieldAlert className="h-4 w-4" aria-hidden /> },
          { label: 'Under review', value: data.summary.underReviewConflicts, icon: <Clock className="h-4 w-4" aria-hidden /> },
          {
            label: 'Cleared or accepted',
            value: data.summary.resolvedConflicts + data.summary.overriddenConflicts,
            icon: <CheckCircle2 className="h-4 w-4" aria-hidden />,
          },
        ].map((item) => (
          <Card key={item.label} className="p-4">
            <div className="flex items-center gap-2 text-on-surface-variant">
              {item.icon}
              <p className="text-caption font-medium uppercase tracking-eyebrow">{item.label}</p>
            </div>
            <p className="mt-1 text-h2 font-bold tabular-nums text-on-surface">{item.value}</p>
          </Card>
        ))}
      </div>

      {period && (
        <p className="text-caption text-on-surface-variant">
          {period.name} · {period.termLabel} · {formatExamDate(period.startDate)} – {formatExamDate(period.endDate)} · {version}
          {period.status !== 'Published' ? ' (students see only a published timetable)' : ''}
        </p>
      )}
      {readOnlyLabel && (
        <Badge tone="sky" icon={<ShieldAlert className="h-3.5 w-3.5" aria-hidden />}>
          {readOnlyLabel}
        </Badge>
      )}

      <section aria-labelledby="student-exam-list-heading">
        <h2 id="student-exam-list-heading" className="text-h3 font-bold text-on-surface">
          Exam timetable
        </h2>
        {byDate.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" aria-hidden />}
              title="No exams scheduled"
              description={
                period
                  ? 'No published exam events match your active course enrollments in this period.'
                  : 'There is no open exam period yet.'
              }
            />
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {byDate.map(([date, exams]) => (
              <Card key={date}>
                <div className="border-b border-outline-variant px-4 py-2.5">
                  <p className="text-body font-semibold text-on-surface">{formatExamDate(date)}</p>
                </div>
                <ul className="divide-y divide-outline-variant">
                  {exams.map((exam) => (
                    <ExamRow key={exam.id} exam={exam} />
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="student-exam-conflicts-heading">
        <h2 id="student-exam-conflicts-heading" className="text-h3 font-bold text-on-surface">
          Conflict status
        </h2>
        {data.conflicts.length === 0 ? (
          <p className="mt-3 rounded-xl border border-outline-variant bg-surface-container-low p-4 text-body text-on-surface-variant">
            No conflicts recorded for this period. The timetable is clear under the current policy.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-outline-variant overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low">
            {data.conflicts.map((conflict) => (
              <ConflictCard key={conflict.id} conflict={conflict} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default StudentExamTimetable;
