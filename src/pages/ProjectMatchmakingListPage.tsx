import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Clock, FolderPlus, RotateCcw, Shuffle, Users } from 'lucide-react';
import FilterTabs from '../components/FilterTabs';
import PageHeader from '../components/PageHeader';
import AlertBanner from '../components/ui/AlertBanner';
import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import CustomButton from '../components/ui/CustomButton';
import EmptyState from '../components/ui/EmptyState';
import ProjectConfigDialog from '../components/project/ProjectConfigDialog';
import { ProjectStatusBadge, errorText, formatCountdown, formatDateTime } from '../components/project/ProjectUi';
import { usePageTitle } from '../hooks/usePageTitle';
import { useSession } from '../hooks/useSession';
import { fetchProjects, type ProjectStatus, type ProjectSummary } from '../lib/projectMatchmakingService';

const ProjectMatchmakingListPage: React.FC = () => {
  usePageTitle('Group Projects');
  const { user } = useSession();
  const navigate = useNavigate();
  const isCoordinator = user?.role === 'Coordinator';
  const isStudent = user?.role === 'Student';

  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [filter, setFilter] = useState<'all' | ProjectStatus>('all');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetchProjects(filter);
      setProjects(res.projects);
    } catch (caught) {
      setLoadError(errorText(caught, 'Could not load group projects.'));
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const filterTabs = isStudent
    ? [
        { value: 'all', label: 'All' },
        { value: 'Open', label: 'Open' },
        { value: 'Notice', label: '1-Day Notice' },
        { value: 'Finalized', label: 'Finalized' },
      ]
    : [
        { value: 'all', label: 'All' },
        { value: 'Draft', label: 'Draft' },
        { value: 'Open', label: 'Open' },
        { value: 'Notice', label: '1-Day Notice' },
        { value: 'Finalized', label: 'Finalized' },
      ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Group Projects"
        description={
          isStudent
            ? 'Form or join project teams for your enrolled courses, or opt into post-deadline autofill.'
            : isCoordinator
              ? 'Create course project matchmakings, configure team sizes and autofill, and review 1-day notice merges.'
              : 'Read-only overview of course group project matchmakings and team rosters.'
        }
        meta={
          <div className="flex flex-wrap gap-2">
            <CustomButton
              variant="secondary"
              size="sm"
              onClick={() => void load()}
              icon={<RotateCcw className="h-4 w-4" aria-hidden />}
            >
              Refresh
            </CustomButton>
            {isCoordinator && (
              <CustomButton
                variant="primary"
                size="sm"
                onClick={() => setCreateOpen(true)}
                icon={<FolderPlus className="h-4 w-4" aria-hidden />}
              >
                Create project
              </CustomButton>
            )}
          </div>
        }
      />

      {notice && (
        <AlertBanner tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </AlertBanner>
      )}

      <FilterTabs
        label="Filter projects by status"
        value={filter}
        onChange={(value) => setFilter(value as 'all' | ProjectStatus)}
        tabs={filterTabs}
      />

      {loadError ? (
        <AlertBanner tone="error" title="Group projects could not be loaded">
          {loadError}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>
            Try again
          </button>
        </AlertBanner>
      ) : projects === null ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((key) => (
            <Card key={key} className="h-44 animate-pulse bg-surface-container-low p-5" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" aria-hidden />}
          title={filter === 'all' ? 'No group projects yet' : `No ${filter.toLowerCase()} projects`}
          description={
            isStudent
              ? 'None of your enrolled courses have a published group project matchmaking right now.'
              : isCoordinator
                ? 'Create a project matchmaking for a published course offering to let enrolled students form teams.'
                : 'No group project matchmakings match this filter.'
          }
          action={
            isCoordinator && filter === 'all'
              ? { label: 'Create project', onClick: () => setCreateOpen(true) }
              : undefined
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {projects.map((project) => {
            const stats = project.stats;
            const deadlineIso = project.status === 'Notice' ? project.noticeEndsAt : project.formationDeadline;
            const countdown = project.status === 'Finalized' ? null : formatCountdown(deadlineIso);
            const myState = project.myState;

            return (
              <Card key={project.id} className="flex flex-col justify-between p-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-caption font-semibold uppercase tracking-eyebrow text-primary">
                        {project.course?.code} · {project.term?.academicYear} {project.term?.season}
                      </p>
                      <h2 className="mt-0.5 text-h3 font-semibold text-on-surface">{project.title}</h2>
                    </div>
                    <ProjectStatusBadge status={project.status} />
                  </div>

                  {project.description && (
                    <p className="line-clamp-2 text-caption text-on-surface-variant">{project.description}</p>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <Badge tone="neutral">
                      Size: {project.minTeamSize}–{project.maxTeamSize}
                    </Badge>
                    <Badge tone={project.autofillEnabled ? 'indigo' : 'neutral'}>
                      <Shuffle className="mr-1 inline h-3 w-3" aria-hidden />
                      Autofill {project.autofillEnabled ? 'ON' : 'OFF'}
                    </Badge>
                    {stats && (
                      <Badge tone="neutral">
                        <Users className="mr-1 inline h-3 w-3" aria-hidden />
                        {stats.totalTeamsCount} team{stats.totalTeamsCount === 1 ? '' : 's'} created
                        {stats.privateTeamsCount > 0 ? ` (${stats.privateTeamsCount} private)` : ''}
                      </Badge>
                    )}
                    {stats && stats.warningsCount > 0 && !isStudent && (
                      <Badge tone="amber">{stats.warningsCount} to review</Badge>
                    )}
                  </div>

                  {/* Student's personal status pill */}
                  {isStudent && myState && (
                    <div className="rounded-lg bg-surface-container-low px-3 py-2 text-caption text-on-surface">
                      {project.status === 'Notice' && myState.noticeFate ? (
                        <span className="font-medium">{myState.noticeFate.headline}</span>
                      ) : myState.inTeam ? (
                        <span>
                          In team <strong className="font-semibold">{myState.teamName}</strong>
                          {myState.isLeader ? ' (Leader)' : ''}
                        </span>
                      ) : myState.hasPendingPrivateRequest ? (
                        <span>Pending private team join request</span>
                      ) : myState.autofillOptedIn ? (
                        <span>Queued for post-deadline autofill</span>
                      ) : (
                        <span className="text-on-surface-variant">Not in a team yet</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-3">
                  <span className="inline-flex items-center gap-1.5 text-caption text-on-surface-variant">
                    <Clock className="h-3.5 w-3.5" aria-hidden />
                    {project.status === 'Finalized'
                      ? `Finalized ${formatDateTime(project.finalizedAt)}`
                      : project.status === 'Notice'
                        ? `Notice ends ${formatDateTime(project.noticeEndsAt)}${countdown ? ` · ${countdown}` : ''}`
                        : `Deadline ${formatDateTime(project.formationDeadline)}${countdown ? ` · ${countdown}` : ''}`}
                  </span>
                  <Link
                    to={`/projects/${project.id}`}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-body font-semibold text-primary transition-colors hover:bg-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Open
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <ProjectConfigDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={(created, message) => {
          setCreateOpen(false);
          setNotice(message);
          navigate(`/projects/${created.id}`);
        }}
      />
    </div>
  );
};

export default ProjectMatchmakingListPage;
