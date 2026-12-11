import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Clock,
  Crown,
  History,
  Lock,
  Play,
  RotateCcw,
  Send,
  Settings,
  Shuffle,
  Users,
} from 'lucide-react';
import FilterTabs from '../components/FilterTabs';
import AlertBanner from '../components/ui/AlertBanner';
import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import CustomButton from '../components/ui/CustomButton';
import EmptyState from '../components/ui/EmptyState';
import CoordinatorNoticeWorkspace from '../components/project/CoordinatorNoticeWorkspace';
import NoticePreviewBanner from '../components/project/NoticePreviewBanner';
import ProjectConfigDialog from '../components/project/ProjectConfigDialog';
import { ProjectStatusBadge, errorText, formatCountdown, formatDateTime } from '../components/project/ProjectUi';
import StudentFormationPanel from '../components/project/StudentFormationPanel';
import { usePageTitle } from '../hooks/usePageTitle';
import { ApiError } from '../lib/api';
import {
  fetchProjectDetail,
  publishProject,
  startNoticeEarly,
  type ProjectDetailResponse,
} from '../lib/projectMatchmakingService';

const ProjectMatchmakingDetailPage: React.FC = () => {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [tab, setTab] = useState<string>('main');
  const [editOpen, setEditOpen] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [confirmStartNotice, setConfirmStartNotice] = useState(false);
  const [busy, setBusy] = useState(false);

  usePageTitle(detail ? `${detail.project.course?.code ?? 'Project'} · Group Projects` : 'Group Project');

  const load = useCallback(async () => {
    try {
      const data = await fetchProjectDetail(projectId);
      setDetail(data);
      setLoadError(null);
    } catch (caught) {
      setLoadError({
        status: caught instanceof ApiError ? caught.status : 0,
        message: errorText(caught, 'Could not load project matchmaking details.'),
      });
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loadError) {
    return (
      <div className="space-y-4">
        <Link
          to="/projects"
          className="inline-flex min-h-11 items-center gap-1.5 text-body font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to Group Projects
        </Link>
        <AlertBanner tone="error" title={loadError.status === 403 ? 'Access restricted' : 'Project could not be loaded'}>
          {loadError.message}{' '}
          {loadError.status !== 403 && loadError.status !== 404 && (
            <button type="button" className="font-semibold underline" onClick={() => void load()}>
              Try again
            </button>
          )}
        </AlertBanner>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="space-y-4">
        <Card className="h-32 animate-pulse bg-surface-container-low p-5" />
        <Card className="h-64 animate-pulse bg-surface-container-low p-5" />
      </div>
    );
  }

  const { project, viewer } = detail;
  const isStudent = viewer.role === 'Student';
  const stats = project.stats;
  const deadlineTarget = project.status === 'Notice' ? project.noticeEndsAt : project.formationDeadline;
  const countdown = project.status === 'Finalized' ? null : formatCountdown(deadlineTarget);

  const handlePublish = async () => {
    setBusy(true);
    try {
      await publishProject(project.id);
      setConfirmPublish(false);
      setNotice({ tone: 'success', message: 'Project published. Enrolled students have been notified.' });
      await load();
    } catch (caught) {
      setNotice({ tone: 'error', message: errorText(caught, 'Could not publish project.') });
    } finally {
      setBusy(false);
    }
  };

  const handleStartNotice = async () => {
    setBusy(true);
    try {
      const next = await startNoticeEarly(project.id);
      setDetail(next);
      setConfirmStartNotice(false);
      setTab('notice');
      setNotice({ tone: 'success', message: 'Formation closed. 1-day notice preview generated and students notified.' });
    } catch (caught) {
      setNotice({ tone: 'error', message: errorText(caught, 'Could not start the 1-day notice period.') });
    } finally {
      setBusy(false);
    }
  };

  const staffTabs = [
    ...(project.status === 'Notice'
      ? [{ value: 'notice', label: `1-Day Notice Plan${stats.warningsCount ? ` (${stats.warningsCount})` : ''}` }]
      : []),
    { value: 'main', label: `Teams (${stats.totalTeamsCount})` },
    { value: 'unassigned', label: `Unassigned (${detail.unassignedStudents?.length ?? 0})` },
    { value: 'audit', label: `History (${detail.auditEvents.length})` },
  ];

  const activeStaffTab =
    tab === 'main' && project.status === 'Notice' && !staffTabs.some((t) => t.value === 'main')
      ? 'notice'
      : staffTabs.some((t) => t.value === tab)
        ? tab
        : project.status === 'Notice'
          ? 'notice'
          : 'main';

  return (
    <div className="space-y-6">
      {/* Reversible breadcrumb + Header */}
      <div className="space-y-3">
        <Link
          to="/projects"
          className="inline-flex min-h-11 items-center gap-1.5 text-body font-semibold text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to Group Projects
        </Link>

        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-caption font-semibold uppercase tracking-eyebrow text-primary">
                {project.course?.code} · {project.course?.name}
              </span>
              <span className="text-caption text-on-surface-variant">
                ({project.term?.academicYear} {project.term?.season})
              </span>
              <ProjectStatusBadge status={project.status} />
            </div>
            <h1 className="text-h2 font-bold tracking-tight text-on-surface md:text-h1">{project.title}</h1>
            {project.description && (
              <p className="max-w-3xl text-body text-on-surface-variant">{project.description}</p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <CustomButton
              variant="secondary"
              size="sm"
              onClick={() => void load()}
              icon={<RotateCcw className="h-4 w-4" aria-hidden />}
            >
              Refresh
            </CustomButton>
            {viewer.canManage && ['Draft', 'Open'].includes(project.status) && (
              <CustomButton
                variant="secondary"
                size="sm"
                onClick={() => setEditOpen(true)}
                icon={<Settings className="h-4 w-4" aria-hidden />}
              >
                Edit settings
              </CustomButton>
            )}
            {viewer.canManage && project.status === 'Draft' && (
              <CustomButton
                variant="primary"
                size="sm"
                onClick={() => setConfirmPublish(true)}
                icon={<Send className="h-4 w-4" aria-hidden />}
              >
                Publish
              </CustomButton>
            )}
            {viewer.canManage && project.status === 'Open' && (
              <CustomButton
                variant="primary"
                size="sm"
                onClick={() => setConfirmStartNotice(true)}
                icon={<Play className="h-4 w-4" aria-hidden />}
              >
                Close formation & start 1-day notice
              </CustomButton>
            )}
          </div>
        </header>
      </div>

      {notice && (
        <AlertBanner tone={notice.tone} onDismiss={() => setNotice(null)}>
          {notice.message}
        </AlertBanner>
      )}

      {/* Always-visible stat strip (total teams ALWAYS includes private teams) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">Teams created</p>
          <p className="mt-1 text-h2 font-bold tabular-nums text-on-surface">{stats.totalTeamsCount}</p>
          <p className="text-caption text-on-surface-variant">
            {stats.publicTeamsCount} public · {stats.privateTeamsCount} private
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">Team size rule</p>
          <p className="mt-1 text-h2 font-bold tabular-nums text-on-surface">
            {project.minTeamSize}–{project.maxTeamSize}
          </p>
          <p className="text-caption text-on-surface-variant">
            Min {project.minTeamSize}, max {project.maxTeamSize} students
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">Autofill</p>
          <p className="mt-1 flex items-center gap-2 text-h3 font-bold text-on-surface">
            <Shuffle className="h-5 w-5 text-primary" aria-hidden />
            {project.autofillEnabled ? 'Enabled' : 'Disabled'}
          </p>
          <p className="text-caption text-on-surface-variant">
            {project.autofillEnabled
              ? `${stats.autofillOptInCount} explicit opt-in${stats.autofillOptInCount === 1 ? '' : 's'}`
              : 'Manual formation only'}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">
            {project.status === 'Notice' ? '1-Day notice ends' : project.status === 'Finalized' ? 'Finalized' : 'Formation deadline'}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-body font-semibold text-on-surface">
            <Clock className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            {project.status === 'Finalized' ? formatDateTime(project.finalizedAt) : formatDateTime(deadlineTarget)}
          </p>
          <p className="text-caption text-on-surface-variant">
            {countdown || `${stats.groupedStudentsCount} / ${stats.enrolledStudentsCount} students grouped`}
          </p>
        </Card>
      </div>

      {/* Role-specific workspace */}
      {isStudent ? (
        <div className="space-y-6">
          {project.status === 'Notice' && <NoticePreviewBanner detail={detail} />}
          {project.status === 'Finalized' && (
            <AlertBanner tone={detail.myTeam ? 'success' : 'error'} title={detail.myTeam ? `Finalized: you are in ${detail.myTeam.name}` : 'Teams finalized'}>
              {detail.myTeam
                ? 'Team rosters are now locked for this project.'
                : 'Teams are finalized and you were not placed in a team. Please contact your Coordinator.'}
            </AlertBanner>
          )}
          <StudentFormationPanel
            detail={detail}
            onUpdated={(next, message) => {
              setDetail(next);
              setNotice({ tone: 'success', message });
            }}
          />
        </div>
      ) : (
        /* Staff View (Coordinator full control; Administrator / Advisor read-only) */
        <div className="space-y-6">
          <FilterTabs
            label="Project workspace sections"
            value={activeStaffTab}
            onChange={setTab}
            tabs={staffTabs}
          />

          {activeStaffTab === 'notice' && project.status === 'Notice' && (
            <CoordinatorNoticeWorkspace
              detail={detail}
              onUpdated={(next, message) => {
                setDetail(next);
                setNotice({ tone: 'success', message });
              }}
            />
          )}

          {activeStaffTab === 'main' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-h3 font-semibold text-on-surface">
                  All teams ({(detail.allTeams ?? []).filter((t) => t.status === 'Active').length} active)
                </h2>
                <p className="text-caption text-on-surface-variant">
                  {stats.groupedStudentsCount} of {stats.enrolledStudentsCount} enrolled students currently in a team.
                </p>
              </div>
              {(detail.allTeams ?? []).length === 0 ? (
                <EmptyState
                  icon={<Users className="h-6 w-6" aria-hidden />}
                  title="No teams created yet"
                  description="Students can create public or private teams once the project is published."
                />
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {(detail.allTeams ?? []).map((team) => (
                    <Card key={team.id} className="p-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-body-lg font-semibold text-on-surface">{team.name}</h3>
                            <Badge tone={team.visibility === 'Private' ? 'amber' : 'emerald'} dot>
                              {team.visibility === 'Private' && <Lock className="mr-1 inline h-3 w-3" aria-hidden />}
                              {team.visibility}
                            </Badge>
                            {team.status !== 'Active' && <Badge tone="neutral">{team.status}</Badge>}
                            {team.acceptedUnderMin && <Badge tone="indigo">Accepted small</Badge>}
                          </div>
                          <p className="mt-0.5 text-caption text-on-surface-variant">
                            Leader: {team.leaderName} · Origin: {team.origin}
                          </p>
                        </div>
                        <Badge tone={team.memberCount >= project.minTeamSize ? 'emerald' : 'amber'}>
                          {team.memberCount} / {project.maxTeamSize}
                        </Badge>
                      </div>

                      {team.resolutionSummary?.note && (
                        <p className="mt-2 text-caption text-on-surface-variant">{team.resolutionSummary.note}</p>
                      )}

                      {team.members.length > 0 && (
                        <ul className="mt-3 divide-y divide-outline-variant rounded-lg border border-outline-variant">
                          {team.members.map((m) => (
                            <li key={m.studentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-body">
                              <span className="flex items-center gap-1.5 font-medium text-on-surface">
                                {m.isLeader && <Crown className="h-3.5 w-3.5 text-primary" aria-hidden />}
                                {m.fullName}
                              </span>
                              <span className="text-caption text-on-surface-variant">{m.universityId}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Card>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeStaffTab === 'unassigned' && (
            <Card className="p-5">
              <h2 className="text-h3 font-semibold text-on-surface">
                Unassigned enrolled students ({detail.unassignedStudents?.length ?? 0})
              </h2>
              {(detail.unassignedStudents?.length ?? 0) === 0 ? (
                <p className="mt-2 text-body text-on-surface-variant">All enrolled students belong to a team.</p>
              ) : (
                <ul className="mt-3 divide-y divide-outline-variant">
                  {(detail.unassignedStudents ?? []).map((stu) => (
                    <li key={stu.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <span className="font-medium text-on-surface">{stu.fullName}</span>
                        <span className="ml-2 text-caption text-on-surface-variant">
                          {stu.studentId}{stu.major ? ` · ${stu.major}` : ''}
                        </span>
                      </div>
                      {stu.autofillOptedIn && <Badge tone="indigo" dot>Autofill opt-in</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {activeStaffTab === 'audit' && (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-h3 font-semibold text-on-surface">
                <History className="h-5 w-5 text-on-surface-variant" aria-hidden />
                Activity history
              </h2>
              {detail.auditEvents.length === 0 ? (
                <p className="mt-2 text-body text-on-surface-variant">No recorded events yet.</p>
              ) : (
                <ol className="mt-3 divide-y divide-outline-variant">
                  {detail.auditEvents.map((ev) => (
                    <li key={ev.id} className="py-3 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-body font-medium text-on-surface">{ev.summary}</span>
                        <time className="text-caption text-on-surface-variant" dateTime={ev.timestamp}>
                          {formatDateTime(ev.timestamp)}
                        </time>
                      </div>
                      <p className="text-caption text-on-surface-variant">
                        {ev.actorName} ({ev.actorRole}) · {ev.action}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          )}
        </div>
      )}

      {/* Coordinator dialogs */}
      <ProjectConfigDialog
        open={editOpen}
        project={project}
        onClose={() => setEditOpen(false)}
        onSaved={(_updated, message) => {
          setEditOpen(false);
          setNotice({ tone: 'success', message });
          void load();
        }}
      />

      <ConfirmDialog
        open={confirmPublish}
        tone="warning"
        title={`Publish "${project.title}"?`}
        message="All students enrolled in this course offering will be notified and can begin forming teams immediately."
        confirmLabel="Publish matchmaking"
        isLoading={busy}
        onCancel={() => !busy && setConfirmPublish(false)}
        onConfirm={handlePublish}
      />

      <ConfirmDialog
        open={confirmStartNotice}
        tone="warning"
        title="Close team formation and start 1-day notice now?"
        message={
          project.autofillEnabled
            ? 'Student team edits will lock immediately, the autofill/merge/breakup preview will be calculated, and enrolled students will see their projected team fate during the 1-day notice window.'
            : 'Student team edits will lock immediately and enter the 1-day notice review window so you can arrange remaining teams manually.'
        }
        confirmLabel="Start 1-day notice"
        isLoading={busy}
        onCancel={() => !busy && setConfirmStartNotice(false)}
        onConfirm={handleStartNotice}
      />
    </div>
  );
};

export default ProjectMatchmakingDetailPage;
