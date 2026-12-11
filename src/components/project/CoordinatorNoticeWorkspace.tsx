import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCheck,
  Crown,
  GitMerge,
  Plus,
  RotateCcw,
  Scissors,
  ShieldCheck,
  Users,
} from 'lucide-react';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import ConfirmDialog from '../ui/ConfirmDialog';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import Select from '../ui/Select';
import {
  applyNoticeOverride,
  finalizeProjectNow,
  type HydratedPlanTeam,
  type NoticeOverrideCommand,
  type ProjectDetailResponse,
  type StudentBrief,
} from '../../lib/projectMatchmakingService';
import { PLAN_ACTION_META, ProjectModal, errorText, formatCountdown, formatDateTime } from './ProjectUi';

interface CoordinatorNoticeWorkspaceProps {
  detail: ProjectDetailResponse;
  onUpdated: (next: ProjectDetailResponse, message: string) => void;
}

const CoordinatorNoticeWorkspace: React.FC<CoordinatorNoticeWorkspaceProps> = ({ detail, onUpdated }) => {
  const { project, viewer, proposedPlan } = detail;
  const canEdit = viewer.canOverrideNotice;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const [mergeSource, setMergeSource] = useState<HydratedPlanTeam | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState('');

  const [breakupTeam, setBreakupTeam] = useState<HydratedPlanTeam | null>(null);
  const [breakupMap, setBreakupMap] = useState<Record<string, string>>({});

  const [moveStudent, setMoveStudent] = useState<{ student: StudentBrief; fromTeamId: string | null } | null>(null);
  const [moveTargetId, setMoveTargetId] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamMembers, setNewTeamMembers] = useState<string[]>([]);
  const [acceptNewUnderMin, setAcceptNewUnderMin] = useState(true);

  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [confirmRerun, setConfirmRerun] = useState(false);

  const activePlanTeams = useMemo(
    () => (proposedPlan?.teams ?? []).filter((t) => t.members.length > 0),
    [proposedPlan]
  );
  const dissolvedPlanTeams = useMemo(
    () => (proposedPlan?.teams ?? []).filter((t) => t.members.length === 0),
    [proposedPlan]
  );

  if (!proposedPlan) {
    return (
      <AlertBanner tone="info" title="No notice plan generated yet">
        The autofill & merge preview appears once formation closes and the 1-day notice period begins.
      </AlertBanner>
    );
  }

  const runOverride = async (command: NoticeOverrideCommand, fallbackMsg: string) => {
    setBusy(true);
    setError(null);
    setDialogError(null);
    try {
      const next = await applyNoticeOverride(project.id, command);
      onUpdated(next, next.message || fallbackMsg);
      return true;
    } catch (caught) {
      const msg = errorText(caught, 'Override could not be applied.');
      setError(msg);
      setDialogError(msg);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleFinalize = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await finalizeProjectNow(project.id);
      setConfirmFinalize(false);
      onUpdated(next, 'Project teams finalized and all enrolled students have been notified.');
    } catch (caught) {
      setError(errorText(caught, 'Could not finalize project teams.'));
    } finally {
      setBusy(false);
    }
  };

  const countdown = formatCountdown(project.noticeEndsAt);

  return (
    <div className="space-y-6">
      {error && (
        <AlertBanner tone="error" onDismiss={() => setError(null)}>
          {error}
        </AlertBanner>
      )}

      {/* Top notice status & Coordinator primary actions */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="text-h3 font-semibold text-on-surface">1-Day Notice Review & Manual Overrides</h2>
            <p className="text-caption text-on-surface-variant">
              Auto-finalizes at {formatDateTime(project.noticeEndsAt)}
              {countdown ? ` (${countdown})` : ''}. Students see their live proposed team fate below.
              {canEdit
                ? ' You can accept small teams as-is, merge or break up any team, move individual students, or finalize early.'
                : ' Read-only oversight view.'}
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <CustomButton
                variant="secondary"
                size="sm"
                disabled={busy}
                icon={<Plus className="h-4 w-4" aria-hidden />}
                onClick={() => {
                  setDialogError(null);
                  setNewTeamName('');
                  setNewTeamMembers(proposedPlan.unassignedStudents.map((s) => s.id));
                  setAcceptNewUnderMin(true);
                  setCreateOpen(true);
                }}
              >
                Create manual team
              </CustomButton>
              {project.autofillEnabled && (
                <CustomButton
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  icon={<RotateCcw className="h-4 w-4" aria-hidden />}
                  onClick={() => setConfirmRerun(true)}
                >
                  Re-run autofill
                </CustomButton>
              )}
              <CustomButton
                variant="primary"
                size="sm"
                disabled={busy}
                icon={<CheckCheck className="h-4 w-4" aria-hidden />}
                onClick={() => setConfirmFinalize(true)}
              >
                Finalize teams now
              </CustomButton>
            </div>
          )}
        </div>

        {proposedPlan.warnings.length > 0 && (
          <div className="mt-4">
            <AlertBanner tone="error" title={`Items needing review (${proposedPlan.warnings.length})`}>
              <ul className="list-disc space-y-1 pl-5">
                {proposedPlan.warnings.map((w, idx) => (
                  <li key={`${idx}-${w}`}>{w}</li>
                ))}
              </ul>
            </AlertBanner>
          </div>
        )}
      </Card>

      {/* Active projected teams */}
      <section aria-labelledby="projected-teams-heading" className="space-y-3">
        <h3 id="projected-teams-heading" className="text-h3 font-semibold text-on-surface">
          Projected active teams ({activePlanTeams.length})
        </h3>
        <div className="grid gap-4 lg:grid-cols-2">
          {activePlanTeams.map((team) => {
            const meta = PLAN_ACTION_META[team.proposedAction];
            const underMin = team.members.length < project.minTeamSize;
            const overMax = team.members.length > project.maxTeamSize;
            return (
              <Card key={team.id} className="flex flex-col justify-between p-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-body-lg font-semibold text-on-surface">{team.name}</h4>
                        <Badge tone={meta.tone} dot>{meta.label}</Badge>
                        {team.visibility === 'Private' && <Badge tone="neutral">Private</Badge>}
                      </div>
                      {team.note && <p className="mt-1 text-caption text-on-surface-variant">{team.note}</p>}
                    </div>
                    <Badge tone={overMax ? 'rose' : underMin && !team.acceptedUnderMin ? 'amber' : 'emerald'}>
                      {team.members.length} / {project.maxTeamSize}
                      {underMin ? ` (min ${project.minTeamSize})` : ''}
                    </Badge>
                  </div>

                  <ul className="divide-y divide-outline-variant rounded-lg border border-outline-variant">
                    {team.members.map((member) => {
                      const isLeader = member.id === team.leaderId;
                      return (
                        <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                          <div className="min-w-0">
                            <span className="font-medium text-on-surface">{member.fullName}</span>
                            {isLeader && (
                              <Badge tone="indigo" className="ml-2">
                                <Crown className="mr-1 inline h-3 w-3" aria-hidden />
                                Leader
                              </Badge>
                            )}
                            <span className="ml-2 text-caption text-on-surface-variant">{member.studentId}</span>
                          </div>
                          {canEdit && (
                            <div className="flex flex-wrap gap-1">
                              {!isLeader && (
                                <CustomButton
                                  variant="ghost"
                                  size="sm"
                                  disabled={busy}
                                  onClick={() =>
                                    void runOverride(
                                      { action: 'set_leader', teamId: team.id, leaderId: member.id },
                                      `Set ${member.fullName} as leader of ${team.name}.`
                                    )
                                  }
                                >
                                  Make leader
                                </CustomButton>
                              )}
                              <CustomButton
                                variant="ghost"
                                size="sm"
                                disabled={busy}
                                icon={<ArrowRightLeft className="h-3.5 w-3.5" aria-hidden />}
                                onClick={() => {
                                  setDialogError(null);
                                  setMoveStudent({ student: member, fromTeamId: team.id });
                                  setMoveTargetId('');
                                }}
                              >
                                Move
                              </CustomButton>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {canEdit && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-outline-variant pt-3">
                    {underMin && !team.acceptedUnderMin && (
                      <CustomButton
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
                        onClick={() =>
                          void runOverride(
                            { action: 'accept_small', teamId: team.id },
                            `Accepted ${team.name} under minimum size.`
                          )
                        }
                      >
                        Accept small team
                      </CustomButton>
                    )}
                    {activePlanTeams.length > 1 && (
                      <CustomButton
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        icon={<GitMerge className="h-4 w-4" aria-hidden />}
                        onClick={() => {
                          setDialogError(null);
                          setMergeSource(team);
                          const firstOther = activePlanTeams.find((t) => t.id !== team.id);
                          setMergeTargetId(firstOther?.id || '');
                        }}
                      >
                        Merge into…
                      </CustomButton>
                    )}
                    <CustomButton
                      variant="danger-ghost"
                      size="sm"
                      disabled={busy}
                      icon={<Scissors className="h-4 w-4" aria-hidden />}
                      onClick={() => {
                        setDialogError(null);
                        setBreakupTeam(team);
                        const initial: Record<string, string> = {};
                        team.members.forEach((m) => { initial[m.id] = ''; });
                        setBreakupMap(initial);
                      }}
                    >
                      Break up
                    </CustomButton>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </section>

      {/* Teams slated to merge or break up */}
      {dissolvedPlanTeams.length > 0 && (
        <section aria-labelledby="dissolved-teams-heading" className="space-y-3">
          <h3 id="dissolved-teams-heading" className="text-h3 font-semibold text-on-surface">
            Teams scheduled to merge or break up ({dissolvedPlanTeams.length})
          </h3>
          <div className="grid gap-4 lg:grid-cols-2">
            {dissolvedPlanTeams.map((team) => {
              const meta = PLAN_ACTION_META[team.proposedAction];
              return (
                <Card key={team.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-body-lg font-semibold text-on-surface">{team.name}</h4>
                        <Badge tone={meta.tone} dot>{meta.label}</Badge>
                      </div>
                      <p className="mt-1 text-caption text-on-surface-variant">{team.note}</p>
                    </div>
                    {canEdit && !team.isNew && team.originalMembers.length > 0 && (
                      <CustomButton
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
                        onClick={() =>
                          void runOverride(
                            { action: 'accept_small', teamId: team.id },
                            `Restored and accepted "${team.name}" as a small team.`
                          )
                        }
                      >
                        Keep as small team
                      </CustomButton>
                    )}
                  </div>
                  {team.originalMembers.length > 0 && (
                    <p className="mt-3 text-caption text-on-surface-variant">
                      Original members: {team.originalMembers.map((m) => `${m.fullName} (${m.studentId})`).join(', ')}
                    </p>
                  )}
                </Card>
              );
            })}
          </div>
        </section>
      )}

      {/* Unassigned students pool */}
      <section aria-labelledby="unassigned-pool-heading" className="space-y-3">
        <h3 id="unassigned-pool-heading" className="text-h3 font-semibold text-on-surface">
          Unassigned enrolled students ({proposedPlan.unassignedStudents.length})
        </h3>
        {proposedPlan.unassignedStudents.length === 0 ? (
          <Card className="p-4">
            <p className="mb-0 text-body text-on-surface-variant">
              Every enrolled student is assigned to a team in the current plan.
            </p>
          </Card>
        ) : (
          <Card className="p-4">
            <ul className="divide-y divide-outline-variant">
              {proposedPlan.unassignedStudents.map((stu) => (
                <li key={stu.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div>
                    <span className="font-medium text-on-surface">{stu.fullName}</span>
                    <span className="ml-2 text-caption text-on-surface-variant">
                      {stu.studentId}{stu.major ? ` · ${stu.major}` : ''}
                    </span>
                  </div>
                  {canEdit && activePlanTeams.length > 0 && (
                    <CustomButton
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      icon={<Users className="h-4 w-4" aria-hidden />}
                      onClick={() => {
                        setDialogError(null);
                        setMoveStudent({ student: stu, fromTeamId: null });
                        setMoveTargetId(activePlanTeams[0]?.id || '');
                      }}
                    >
                      Assign to team
                    </CustomButton>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      {/* Modals for Coordinator manual actions */}
      <ProjectModal
        open={Boolean(mergeSource)}
        title={`Merge "${mergeSource?.name ?? ''}" into another team`}
        description="All members of the source team will move into the chosen destination team."
        icon={<GitMerge className="h-5 w-5" aria-hidden />}
        submitLabel="Merge teams"
        isSaving={busy}
        error={dialogError}
        onClose={() => !busy && setMergeSource(null)}
        onSubmit={async () => {
          if (!mergeSource || !mergeTargetId) return setDialogError('Choose a destination team.');
          const ok = await runOverride(
            { action: 'merge_teams', sourceTeamId: mergeSource.id, targetTeamId: mergeTargetId },
            `Merged "${mergeSource.name}".`
          );
          if (ok) setMergeSource(null);
        }}
      >
        <Select
          label="Destination team (keeps its name and leader)"
          required
          value={mergeTargetId}
          placeholder="Choose destination team"
          onChange={(e) => setMergeTargetId(e.target.value)}
          options={activePlanTeams
            .filter((t) => t.id !== mergeSource?.id)
            .map((t) => ({
              value: t.id,
              label: `${t.name} (${t.members.length}/${project.maxTeamSize} members)`,
            }))}
        />
      </ProjectModal>

      <ProjectModal
        open={Boolean(breakupTeam)}
        title={`Break up "${breakupTeam?.name ?? ''}"`}
        description="Assign each member to an existing team or leave blank to place them in the unassigned pool."
        icon={<Scissors className="h-5 w-5" aria-hidden />}
        submitLabel="Break up team"
        submitVariant="danger"
        isSaving={busy}
        error={dialogError}
        onClose={() => !busy && setBreakupTeam(null)}
        onSubmit={async () => {
          if (!breakupTeam) return;
          const assignments: Record<string, string | null> = {};
          for (const m of breakupTeam.members) {
            assignments[m.id] = breakupMap[m.id] || null;
          }
          const ok = await runOverride(
            { action: 'break_up_team', teamId: breakupTeam.id, assignments },
            `Broke up "${breakupTeam.name}".`
          );
          if (ok) setBreakupTeam(null);
        }}
      >
        <div className="space-y-3">
          {(breakupTeam?.members ?? []).map((m) => (
            <Select
              key={m.id}
              label={`${m.fullName} (${m.studentId})`}
              value={breakupMap[m.id] ?? ''}
              placeholder="Leave in unassigned pool"
              onChange={(e) => setBreakupMap((prev) => ({ ...prev, [m.id]: e.target.value }))}
              options={activePlanTeams
                .filter((t) => t.id !== breakupTeam?.id)
                .map((t) => ({
                  value: t.id,
                  label: `${t.name} (${t.members.length}/${project.maxTeamSize})`,
                }))}
            />
          ))}
        </div>
      </ProjectModal>

      <ProjectModal
        open={Boolean(moveStudent)}
        title={`Move ${moveStudent?.student.fullName ?? 'student'}`}
        description="Move this student to any active team in the plan, or to the unassigned pool."
        icon={<ArrowRightLeft className="h-5 w-5" aria-hidden />}
        submitLabel="Move student"
        isSaving={busy}
        error={dialogError}
        onClose={() => !busy && setMoveStudent(null)}
        onSubmit={async () => {
          if (!moveStudent) return;
          const ok = await runOverride(
            { action: 'move_member', studentId: moveStudent.student.id, toTeamId: moveTargetId || null },
            `Updated assignment for ${moveStudent.student.fullName}.`
          );
          if (ok) setMoveStudent(null);
        }}
      >
        <Select
          label="Destination team"
          value={moveTargetId}
          placeholder="Unassigned pool"
          onChange={(e) => setMoveTargetId(e.target.value)}
          options={activePlanTeams
            .filter((t) => t.id !== moveStudent?.fromTeamId)
            .map((t) => ({
              value: t.id,
              label: `${t.name} (${t.members.length}/${project.maxTeamSize})`,
            }))}
        />
      </ProjectModal>

      <ProjectModal
        open={createOpen}
        title="Create manual team"
        description="Group selected enrolled students into a new team during the notice window."
        icon={<Plus className="h-5 w-5" aria-hidden />}
        submitLabel="Create team"
        isSaving={busy}
        error={dialogError}
        onClose={() => !busy && setCreateOpen(false)}
        onSubmit={async () => {
          if (newTeamName.trim().length < 2) return setDialogError('Enter a team name (at least 2 characters).');
          if (!newTeamMembers.length) return setDialogError('Select at least one enrolled student.');
          const ok = await runOverride(
            {
              action: 'create_team',
              name: newTeamName.trim(),
              memberIds: newTeamMembers,
              acceptUnderMin: acceptNewUnderMin,
            },
            `Created team "${newTeamName.trim()}".`
          );
          if (ok) setCreateOpen(false);
        }}
      >
        <CustomInput
          label="Team name"
          required
          value={newTeamName}
          onChange={(e) => setNewTeamName(e.target.value)}
          placeholder="e.g. Coordinator Assigned Group 1"
        />
        <fieldset className="space-y-2">
          <legend className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
            Select enrolled students
          </legend>
          <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-outline-variant p-3">
            {(detail.enrolledStudents ?? []).map((stu) => {
              const checked = newTeamMembers.includes(stu.id);
              return (
                <label key={stu.id} className="flex cursor-pointer items-center gap-2.5 py-1 text-body text-on-surface">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setNewTeamMembers((prev) =>
                        checked ? prev.filter((id) => id !== stu.id) : [...prev, stu.id]
                      )
                    }
                    className="h-4 w-4 accent-primary"
                  />
                  <span>{stu.fullName}</span>
                  <span className="text-caption text-on-surface-variant">({stu.studentId})</span>
                </label>
              );
            })}
          </div>
        </fieldset>
        <label className="flex cursor-pointer items-center gap-2.5 text-caption text-on-surface-variant">
          <input
            type="checkbox"
            checked={acceptNewUnderMin}
            onChange={(e) => setAcceptNewUnderMin(e.target.checked)}
            className="h-4 w-4 accent-primary"
          />
          Accept this team even if below minimum size ({project.minTeamSize})
        </label>
      </ProjectModal>

      <ConfirmDialog
        open={confirmRerun}
        tone="warning"
        title="Re-run autofill preview?"
        message="This recalculates merges, fills, and smallest-team breakups from the original teams while keeping any teams you already marked 'Accepted small team'."
        confirmLabel="Re-run autofill"
        isLoading={busy}
        onCancel={() => !busy && setConfirmRerun(false)}
        onConfirm={async () => {
          const ok = await runOverride({ action: 'rerun_autofill' }, 'Autofill preview recalculated.');
          if (ok) setConfirmRerun(false);
        }}
      />

      <ConfirmDialog
        open={confirmFinalize}
        tone="warning"
        title="Finalize all project teams now?"
        message="All proposed merges, autofill placements, and breakups will be permanently committed and every enrolled student will be notified of their final team."
        confirmLabel="Finalize teams"
        isLoading={busy}
        onCancel={() => !busy && setConfirmFinalize(false)}
        onConfirm={handleFinalize}
      />
    </div>
  );
};

export default CoordinatorNoticeWorkspace;
