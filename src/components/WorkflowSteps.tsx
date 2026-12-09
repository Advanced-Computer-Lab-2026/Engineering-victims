import React from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import Avatar from './Avatar';

/**
 * The advising workflow in order (server/services/workflowService.js). Labels
 * follow the pending-request names in studentsService. A change request only
 * happens when the student raises one, so that step says so.
 */
const STEPS = [
  { label: 'Draft', actor: 'advisor', statuses: ['Not Started', 'Draft', 'Reopened'] },
  { label: 'Student review', actor: 'student', statuses: ['Ready for Student Review'] },
  { label: 'Slot-change request, if raised', actor: 'advisor', statuses: ['Change Request Pending'] },
  { label: 'Extra-hours approval', actor: 'staff', statuses: ['Pending Approval'] },
  { label: 'Extra-hours payment', actor: 'student', statuses: ['Awaiting Payment Choice', 'Deferred to Next Installment'] },
  { label: 'Processing', actor: 'staff', statuses: ['Ready to Process', 'Processed'] },
] as const;

interface WorkflowStepsProps {
  workflowStatus: string;
  studentName: string;
  advisorName: string | null;
}

/** Vertical stepper for an advising student. Faces show who acts at each step; staff steps use an icon, since no name is known. */
const WorkflowSteps: React.FC<WorkflowStepsProps> = ({ workflowStatus, studentName, advisorName }) => {
  const current = STEPS.findIndex((step) => (step.statuses as readonly string[]).includes(workflowStatus));
  const finished = workflowStatus === 'Processed';

  return (
    <ol className="space-y-1">
      {STEPS.map((step, index) => {
        const state = finished || index < current ? 'done' : index === current ? 'current' : 'next';
        const who = step.actor === 'student' ? studentName : step.actor === 'advisor' ? advisorName : null;
        return (
          <li
            key={step.label}
            aria-current={state === 'current' ? 'step' : undefined}
            className={`flex items-center gap-3 rounded-lg px-2 py-1.5 ${state === 'current' ? 'bg-primary-container' : ''}`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-caption font-semibold ${
                state === 'done'
                  ? 'bg-success text-on-success'
                  : state === 'current'
                    ? 'bg-primary text-on-primary'
                    : 'border border-outline-variant text-on-surface-variant'
              }`}
            >
              {state === 'done' ? <Check className="h-3.5 w-3.5" aria-hidden /> : index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={`block text-body ${
                  state === 'current' ? 'font-semibold text-on-primary-container' : state === 'done' ? 'text-on-surface' : 'text-on-surface-variant'
                }`}
              >
                {step.label}
                <span className="sr-only">{state === 'done' ? ' (done)' : state === 'current' ? ' (current step)' : ''}</span>
              </span>
              <span className={`block text-caption ${state === 'current' ? 'text-on-primary-container' : 'text-on-surface-variant'}`}>
                {who ?? (step.actor === 'advisor' ? 'Advisor not assigned' : 'Coordinator or administrator')}
              </span>
            </span>
            {who ? (
              <Avatar name={who} size={28} />
            ) : (
              step.actor === 'staff' && <ShieldCheck className="h-5 w-5 shrink-0 text-on-surface-variant" aria-hidden />
            )}
          </li>
        );
      })}
    </ol>
  );
};

export default WorkflowSteps;
