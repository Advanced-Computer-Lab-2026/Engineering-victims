import React, { useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Shuffle,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import ConfirmDialog from '../ui/ConfirmDialog';
import CustomButton from '../ui/CustomButton';
import CustomInput from '../ui/CustomInput';
import EmptyState from '../ui/EmptyState';
import {
  decideJoinRequest,
  hostTeam,
  joinPublicTeam,
  leaveTeam,
  removeTeamMember,
  requestJoinByCode,
  setAutofillOptIn,
  updateTeamSettings,
  withdrawJoinRequest,
  type ProjectDetailResponse,
  type ProjectTeamItem,
  type TeamVisibility,
} from '../../lib/projectMatchmakingService';
import { ProjectModal, errorText } from './ProjectUi';

interface StudentFormationPanelProps {
  detail: ProjectDetailResponse;
  onUpdated: (next: ProjectDetailResponse, message: string) => void;
}

const StudentFormationPanel: React.FC<StudentFormationPanelProps> = ({ detail, onUpdated }) => {
  const { project, viewer, myTeam, myPendingRequests, autofillOptedIn, publicTeams } = detail;
  const isOpen = project.status === 'Open';
  const isLeader = Boolean(myTeam && viewer.studentId && myTeam.leaderId === viewer.studentId);

  const [hostOpen, setHostOpen] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [visibility, setVisibility] = useState<TeamVisibility>('Public');

  const [codeOpen, setCodeOpen] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [confirmLeave, setConfirmLeave] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<{ studentId: string; fullName: string } | null>(null);
  const [teamToJoin, setTeamToJoin] = useState<ProjectTeamItem | null>(null);

  const runAction = async (key: string, fn: () => Promise<ProjectDetailResponse>, successMessage: string) => {
    setBusyAction(key);
    setPanelError(null);
    setDialogError(null);
    try {
      const next = await fn();
      onUpdated(next, next.message || successMessage);
      return true;
    } catch (caught) {
      const msg = errorText(caught, 'That action could not be completed.');
      setPanelError(msg);
      setDialogError(msg);
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleHostSubmit = async () => {
    if (teamName.trim().length < 2) {
      setDialogError('Team name must be at least 2 characters.');
      return;
    }
    const ok = await runAction(
      'host',
      () => hostTeam(project.id, teamName.trim(), visibility),
      `Team "${teamName.trim()}" created. You are the team leader.`
    );
    if (ok) {
      setHostOpen(false);
      setTeamName('');
      setVisibility('Public');
    }
  };

  const handleCodeSubmit = async () => {
    if (joinCodeInput.trim().length < 4) {
      setDialogError('Enter the private team code shared by the team leader.');
      return;
    }
    const ok = await runAction(
      'code',
      () => requestJoinByCode(project.id, joinCodeInput.trim()),
      'Join request sent to the team leader for approval.'
    );
    if (ok) {
      setCodeOpen(false);
      setJoinCodeInput('');
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <div className="space-y-6">
      {panelError && !hostOpen && !codeOpen && (
        <AlertBanner tone="error" onDismiss={() => setPanelError(null)}>
          {panelError}
        </AlertBanner>
      )}

      {/* Student's current status / team card OR 2/3 formation options */}
      {myTeam ? (
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-h3 font-semibold text-on-surface">{myTeam.name}</h2>
                <Badge tone={myTeam.visibility === 'Private' ? 'amber' : 'emerald'} dot>
                  {myTeam.visibility}
                </Badge>
                <Badge tone={myTeam.memberCount >= project.minTeamSize ? 'emerald' : 'amber'}>
                  {myTeam.memberCount} / {project.maxTeamSize} members
                  {myTeam.memberCount < project.minTeamSize ? ` (min ${project.minTeamSize})` : ''}
                </Badge>
                {myTeam.acceptedUnderMin && <Badge tone="indigo">Accepted small team</Badge>}
              </div>
              <p className="text-caption text-on-surface-variant">
                {isLeader
                  ? 'You are the team leader.'
                  : `Team leader: ${myTeam.leaderName}`}
                {myTeam.memberCount < project.minTeamSize && isOpen && (
                  <>
                    {' · '}
                    Needs {project.minTeamSize - myTeam.memberCount} more member
                    {project.minTeamSize - myTeam.memberCount === 1 ? '' : 's'} before the deadline to meet the minimum.
                  </>
                )}
              </p>
            </div>

            {isOpen && (
              <div className="flex flex-wrap gap-2">
                {isLeader && (
                  <CustomButton
                    variant="secondary"
                    size="sm"
                    isLoading={busyAction === 'visibility'}
                    icon={myTeam.visibility === 'Private' ? <Globe className="h-4 w-4" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
                    onClick={() =>
                      void runAction(
                        'visibility',
                        () => updateTeamSettings(project.id, myTeam.id, { visibility: myTeam.visibility === 'Private' ? 'Public' : 'Private' }),
                        `Team switched to ${myTeam.visibility === 'Private' ? 'Public' : 'Private'}.`
                      )
                    }
                  >
                    Make {myTeam.visibility === 'Private' ? 'Public' : 'Private'}
                  </CustomButton>
                )}
                <CustomButton
                  variant="danger-ghost"
                  size="sm"
                  icon={<LogOut className="h-4 w-4" aria-hidden />}
                  onClick={() => setConfirmLeave(true)}
                >
                  Leave team
                </CustomButton>
              </div>
            )}
          </div>

          {/* Private team code box — visible ONLY to the Team Leader */}
          {isLeader && myTeam.visibility === 'Private' && myTeam.joinCode && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3">
              <div>
                <p className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
                  Private team code (leader only)
                </p>
                <p className="mt-0.5 font-mono text-body-lg font-bold tracking-wider text-on-surface">
                  {myTeam.joinCode}
                </p>
                <p className="text-caption text-on-surface-variant">
                  Share this code with teammates. When they enter it, you receive a join request to approve.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <CustomButton
                  variant="secondary"
                  size="sm"
                  icon={copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  onClick={() => void handleCopyCode(myTeam.joinCode || '')}
                >
                  {copied ? 'Copied' : 'Copy code'}
                </CustomButton>
                {isOpen && (
                  <CustomButton
                    variant="ghost"
                    size="sm"
                    isLoading={busyAction === 'regen'}
                    icon={<RefreshCw className="h-4 w-4" aria-hidden />}
                    onClick={() =>
                      void runAction(
                        'regen',
                        () => updateTeamSettings(project.id, myTeam.id, { regenerateCode: true }),
                        'Generated a new private team code.'
                      )
                    }
                  >
                    New code
                  </CustomButton>
                )}
              </div>
            </div>
          )}

          {/* Members roster */}
          <div className="mt-5">
            <h3 className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
              Team members
            </h3>
            <ul className="mt-2 divide-y divide-outline-variant rounded-lg border border-outline-variant">
              {myTeam.members.map((member) => (
                <li key={member.studentId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-on-surface">{member.fullName}</span>
                      {member.isLeader && (
                        <Badge tone="indigo">
                          <Crown className="mr-1 inline h-3 w-3" aria-hidden />
                          Leader
                        </Badge>
                      )}
                      {member.studentId === viewer.studentId && <Badge tone="neutral">You</Badge>}
                    </div>
                    <p className="text-caption text-on-surface-variant">
                      {member.universityId}
                      {member.major ? ` · ${member.major}` : ''}
                    </p>
                  </div>
                  {isOpen && isLeader && !member.isLeader && (
                    <CustomButton
                      variant="danger-ghost"
                      size="sm"
                      icon={<UserMinus className="h-4 w-4" aria-hidden />}
                      onClick={() => setMemberToRemove({ studentId: member.studentId, fullName: member.fullName })}
                    >
                      Remove
                    </CustomButton>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Pending private join requests queue — Team Leader only */}
          {isOpen && isLeader && myTeam.pendingRequests.length > 0 && (
            <div className="mt-5">
              <h3 className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
                Pending join requests ({myTeam.pendingRequests.length})
              </h3>
              <ul className="mt-2 divide-y divide-outline-variant rounded-lg border border-outline-variant bg-surface-container-low">
                {myTeam.pendingRequests.map((req) => (
                  <li key={req.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <p className="font-medium text-on-surface">{req.studentName}</p>
                      <p className="text-caption text-on-surface-variant">
                        {req.universityId}
                        {req.major ? ` · ${req.major}` : ''} · Entered your private team code
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <CustomButton
                        variant="primary"
                        size="sm"
                        disabled={myTeam.memberCount >= project.maxTeamSize}
                        isLoading={busyAction === `approve-${req.id}`}
                        icon={<Check className="h-4 w-4" aria-hidden />}
                        onClick={() =>
                          void runAction(
                            `approve-${req.id}`,
                            () => decideJoinRequest(project.id, req.id, 'Approved'),
                            `Approved ${req.studentName} to join ${myTeam.name}.`
                          )
                        }
                      >
                        Approve
                      </CustomButton>
                      <CustomButton
                        variant="danger-ghost"
                        size="sm"
                        isLoading={busyAction === `reject-${req.id}`}
                        icon={<X className="h-4 w-4" aria-hidden />}
                        onClick={() =>
                          void runAction(
                            `reject-${req.id}`,
                            () => decideJoinRequest(project.id, req.id, 'Rejected'),
                            `Declined ${req.studentName}'s join request.`
                          )
                        }
                      >
                        Decline
                      </CustomButton>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      ) : isOpen ? (
        /* Student is not in a team yet -> show 2 or 3 options depending on autofillEnabled */
        <section aria-labelledby="formation-options-heading" className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="formation-options-heading" className="text-h3 font-semibold text-on-surface">
              Choose how to form your team
            </h2>
            <p className="text-caption text-on-surface-variant">
              {project.autofillEnabled ? '3 options available' : '2 options available (autofill is off)'}
            </p>
          </div>

          {myPendingRequests.length > 0 && (
            <AlertBanner tone="info" title="Private team join request pending">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  You entered a private team code and are waiting for the team leader to approve your request.
                </span>
                <CustomButton
                  variant="secondary"
                  size="sm"
                  isLoading={busyAction === `withdraw-${myPendingRequests[0].id}`}
                  onClick={() =>
                    void runAction(
                      `withdraw-${myPendingRequests[0].id}`,
                      () => withdrawJoinRequest(project.id, myPendingRequests[0].id),
                      'Join request withdrawn.'
                    )
                  }
                >
                  Withdraw request
                </CustomButton>
              </div>
            </AlertBanner>
          )}

          <div className={`grid gap-4 ${project.autofillEnabled ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
            {/* Option 1: Join a team (Public list or Private code) */}
            <Card className="flex flex-col justify-between p-5">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-primary">
                  <UserPlus className="h-5 w-5" aria-hidden />
                  <h3 className="text-body-lg font-semibold text-on-surface">1. Join a team</h3>
                </div>
                <p className="text-caption text-on-surface-variant">
                  Pick any open public team from the list below, or enter a private team code to send a request to its team leader.
                </p>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <CustomButton
                  variant="secondary"
                  size="sm"
                  icon={<KeyRound className="h-4 w-4" aria-hidden />}
                  onClick={() => {
                    setDialogError(null);
                    setCodeOpen(true);
                  }}
                >
                  Enter private code
                </CustomButton>
              </div>
            </Card>

            {/* Option 2: Host a team */}
            <Card className="flex flex-col justify-between p-5">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-primary">
                  <Plus className="h-5 w-5" aria-hidden />
                  <h3 className="text-body-lg font-semibold text-on-surface">2. Host a team</h3>
                </div>
                <p className="text-caption text-on-surface-variant">
                  Create a new team as Team Leader. Make it Public so classmates can browse and join, or Private with an invite code.
                </p>
              </div>
              <div className="mt-4">
                <CustomButton
                  variant="primary"
                  size="sm"
                  icon={<Plus className="h-4 w-4" aria-hidden />}
                  onClick={() => {
                    setDialogError(null);
                    setHostOpen(true);
                  }}
                >
                  Host a team
                </CustomButton>
              </div>
            </Card>

            {/* Option 3: Autofill (only when autofillEnabled === true) */}
            {project.autofillEnabled && (
              <Card className="flex flex-col justify-between p-5">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-primary">
                      <Shuffle className="h-5 w-5" aria-hidden />
                      <h3 className="text-body-lg font-semibold text-on-surface">3. Autofill</h3>
                    </div>
                    {autofillOptedIn && <Badge tone="indigo" dot>Opted in</Badge>}
                  </div>
                  <p className="text-caption text-on-surface-variant">
                    Let the system place you into an incomplete team (or a new team) right after the formation deadline. You can still join or host anytime before the deadline.
                  </p>
                </div>
                <div className="mt-4">
                  <CustomButton
                    variant={autofillOptedIn ? 'secondary' : 'secondary'}
                    size="sm"
                    isLoading={busyAction === 'autofill'}
                    icon={<Shuffle className="h-4 w-4" aria-hidden />}
                    onClick={() =>
                      void runAction(
                        'autofill',
                        () => setAutofillOptIn(project.id, !autofillOptedIn),
                        autofillOptedIn
                          ? 'Removed from autofill opt-in list.'
                          : 'You are queued for post-deadline autofill.'
                      )
                    }
                  >
                    {autofillOptedIn ? 'Cancel autofill opt-in' : 'Opt into autofill'}
                  </CustomButton>
                </div>
              </Card>
            )}
          </div>
        </section>
      ) : null}

      {/* Public Teams directory */}
      <section aria-labelledby="public-teams-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="public-teams-heading" className="text-h3 font-semibold text-on-surface">
              Public teams ({publicTeams.length})
            </h2>
            <p className="text-caption text-on-surface-variant">
              {project.stats.totalTeamsCount} total team{project.stats.totalTeamsCount === 1 ? '' : 's'} created in this project
              {project.stats.privateTeamsCount > 0
                ? ` (${project.stats.publicTeamsCount} public, ${project.stats.privateTeamsCount} private)`
                : ''}
              .
            </p>
          </div>
          {isOpen && !myTeam && (
            <CustomButton
              variant="secondary"
              size="sm"
              icon={<KeyRound className="h-4 w-4" aria-hidden />}
              onClick={() => {
                setDialogError(null);
                setCodeOpen(true);
              }}
            >
              Join private team by code
            </CustomButton>
          )}
        </div>

        {publicTeams.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6" aria-hidden />}
            title="No public teams yet"
            description={
              project.stats.privateTeamsCount > 0
                ? `There ${project.stats.privateTeamsCount === 1 ? 'is' : 'are'} ${project.stats.privateTeamsCount} private team${project.stats.privateTeamsCount === 1 ? '' : 's'} created. Host a public team or enter a private team code.`
                : 'Be the first to host a team for this project.'
            }
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {publicTeams.map((team) => {
              const isMine = myTeam?.id === team.id;
              const isFull = team.memberCount >= project.maxTeamSize;
              const canJoin = isOpen && !myTeam && !isFull;
              return (
                <Card key={team.id} className="flex flex-col justify-between p-5">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-body-lg font-semibold text-on-surface">{team.name}</h3>
                          {isMine && <Badge tone="indigo">Your team</Badge>}
                        </div>
                        <p className="text-caption text-on-surface-variant">Leader: {team.leaderName}</p>
                      </div>
                      <Badge tone={isFull ? 'neutral' : team.memberCount >= project.minTeamSize ? 'emerald' : 'amber'}>
                        {team.memberCount} / {project.maxTeamSize}
                      </Badge>
                    </div>

                    <ul className="flex flex-wrap gap-1.5">
                      {team.members.map((member) => (
                        <li
                          key={member.studentId}
                          className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container-low px-2.5 py-1 text-caption text-on-surface"
                        >
                          {member.isLeader && <Crown className="h-3 w-3 text-primary" aria-hidden />}
                          <span>{member.fullName}</span>
                          {member.universityId && (
                            <span className="text-on-surface-variant">({member.universityId})</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {isOpen && !isMine && (
                    <div className="mt-4 flex items-center justify-between border-t border-outline-variant pt-3">
                      <span className="text-caption text-on-surface-variant">
                        {isFull
                          ? 'Team is full'
                          : `${project.maxTeamSize - team.memberCount} seat${project.maxTeamSize - team.memberCount === 1 ? '' : 's'} left`}
                      </span>
                      <CustomButton
                        variant="secondary"
                        size="sm"
                        disabled={!canJoin}
                        onClick={() => setTeamToJoin(team)}
                      >
                        {myTeam ? 'Already in a team' : isFull ? 'Full' : 'Join team'}
                      </CustomButton>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Host Team Modal */}
      <ProjectModal
        open={hostOpen}
        title="Host a new team"
        description="You become the Team Leader. Public teams appear in the list for classmates; Private teams can only be requested with a generated team code."
        icon={<Plus className="h-5 w-5" aria-hidden />}
        submitLabel="Create team"
        isSaving={busyAction === 'host'}
        error={dialogError}
        onClose={() => !busyAction && setHostOpen(false)}
        onSubmit={handleHostSubmit}
      >
        <CustomInput
          label="Team name"
          required
          minLength={2}
          maxLength={80}
          value={teamName}
          onChange={(e) => setTeamName(e.target.value)}
          placeholder="e.g. Byte Builders"
        />

        <fieldset className="space-y-2">
          <legend className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
            Team visibility
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['Public', 'Private'] as TeamVisibility[]).map((opt) => (
              <label
                key={opt}
                className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 ${
                  visibility === opt
                    ? 'border-primary bg-primary-container'
                    : 'border-outline-variant bg-surface-container-lowest'
                }`}
              >
                <input
                  type="radio"
                  name="team-visibility"
                  value={opt}
                  checked={visibility === opt}
                  onChange={() => setVisibility(opt)}
                  className="mt-1 h-4 w-4 accent-primary"
                />
                <span>
                  <span className="block text-body font-semibold text-on-surface">{opt}</span>
                  <span className="block text-caption text-on-surface-variant">
                    {opt === 'Public'
                      ? 'Visible to all enrolled classmates; anyone can join while seats remain.'
                      : 'Hidden from the list. Classmates must enter your team code and wait for your approval.'}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </ProjectModal>

      {/* Enter Private Code Modal */}
      <ProjectModal
        open={codeOpen}
        title="Join a private team with code"
        description="Enter the code shared by the team leader. Your join request will be sent to the team leader for approval."
        icon={<KeyRound className="h-5 w-5" aria-hidden />}
        submitLabel="Send join request"
        isSaving={busyAction === 'code'}
        error={dialogError}
        onClose={() => !busyAction && setCodeOpen(false)}
        onSubmit={handleCodeSubmit}
      >
        <CustomInput
          label="Private team code"
          required
          value={joinCodeInput}
          onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
          placeholder="e.g. DEMO-7742"
          hint="Codes are case-insensitive. The team leader will be notified right away."
        />
      </ProjectModal>

      {/* Confirmations */}
      <ConfirmDialog
        open={Boolean(teamToJoin)}
        tone="warning"
        title={`Join ${teamToJoin?.name ?? 'this team'}?`}
        message="You will immediately become a member of this public team. Any pending private requests or autofill opt-in will be cleared."
        confirmLabel="Join team"
        isLoading={busyAction === 'join-public'}
        onCancel={() => !busyAction && setTeamToJoin(null)}
        onConfirm={async () => {
          if (!teamToJoin) return;
          const target = teamToJoin;
          const ok = await runAction(
            'join-public',
            () => joinPublicTeam(project.id, target.id),
            `You joined ${target.name}.`
          );
          if (ok) setTeamToJoin(null);
        }}
      />

      <ConfirmDialog
        open={confirmLeave}
        title={`Leave ${myTeam?.name ?? 'your team'}?`}
        message={
          myTeam && myTeam.memberCount === 1
            ? 'You are the only member, so leaving will dissolve the team.'
            : isLeader
              ? 'Leadership will transfer to the next longest-standing member.'
              : 'You can join another team, host your own, or opt into autofill before the deadline.'
        }
        confirmLabel="Leave team"
        isLoading={busyAction === 'leave'}
        onCancel={() => !busyAction && setConfirmLeave(false)}
        onConfirm={async () => {
          if (!myTeam) return;
          const ok = await runAction('leave', () => leaveTeam(project.id, myTeam.id), 'You left the team.');
          if (ok) setConfirmLeave(false);
        }}
      />

      <ConfirmDialog
        open={Boolean(memberToRemove)}
        title={`Remove ${memberToRemove?.fullName ?? 'member'}?`}
        message="They will be notified and can join another team before the deadline."
        confirmLabel="Remove member"
        isLoading={busyAction === 'remove-member'}
        onCancel={() => !busyAction && setMemberToRemove(null)}
        onConfirm={async () => {
          if (!myTeam || !memberToRemove) return;
          const target = memberToRemove;
          const ok = await runAction(
            'remove-member',
            () => removeTeamMember(project.id, myTeam.id, target.studentId),
            `Removed ${target.fullName} from ${myTeam.name}.`
          );
          if (ok) setMemberToRemove(null);
        }}
      />
    </div>
  );
};

export default StudentFormationPanel;
