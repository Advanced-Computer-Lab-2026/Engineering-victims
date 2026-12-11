import React from 'react';
import { ArrowRight, CheckCircle2, Crown, GitMerge, Scissors, Users } from 'lucide-react';
import AlertBanner from '../ui/AlertBanner';
import Badge from '../ui/Badge';
import Card from '../ui/Card';
import type { ProjectDetailResponse } from '../../lib/projectMatchmakingService';
import { formatCountdown, formatDateTime } from './ProjectUi';

interface NoticePreviewBannerProps {
  detail: ProjectDetailResponse;
}

const NoticePreviewBanner: React.FC<NoticePreviewBannerProps> = ({ detail }) => {
  const { project, myNoticeStatus, noticePreviewTeam, viewer } = detail;
  if (project.status !== 'Notice' || !myNoticeStatus) return null;

  const tone =
    myNoticeStatus.kind === 'breaking_up' || myNoticeStatus.kind === 'unassigned'
      ? 'error'
      : myNoticeStatus.kind === 'merging_into'
        ? 'info'
        : 'success';

  const countdown = formatCountdown(project.noticeEndsAt);

  return (
    <section aria-labelledby="notice-status-heading" className="space-y-4">
      <AlertBanner tone={tone} title={`1-Day Notice Preview: ${myNoticeStatus.headline}`}>
        <div className="space-y-2">
          <p className="mb-0">{myNoticeStatus.detail}</p>
          <p className="mb-0 text-caption opacity-90">
            Teams finalize automatically at {formatDateTime(project.noticeEndsAt)}
            {countdown ? ` (${countdown})` : ''}. The Coordinator can still make manual adjustments during this notice period.
          </p>
        </div>
      </AlertBanner>

      {/* If student's team is scheduled for breakup, show where each teammate is moving */}
      {myNoticeStatus.kind === 'breaking_up' && (myNoticeStatus.teamMemberMoves?.length ?? 0) > 0 && (
        <Card className="p-5">
          <h3 id="notice-status-heading" className="flex items-center gap-2 text-h3 font-semibold text-on-surface">
            <Scissors className="h-5 w-5 text-on-surface-variant" aria-hidden />
            Planned reassignments from {myNoticeStatus.fromTeamName}
          </h3>
          <ul className="mt-3 divide-y divide-outline-variant rounded-lg border border-outline-variant">
            {myNoticeStatus.teamMemberMoves!.map((move) => (
              <li key={move.studentId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-body">
                <span className="font-medium text-on-surface">
                  {move.student.fullName}
                  {move.studentId === viewer.studentId && <Badge tone="neutral" className="ml-2">You</Badge>}
                </span>
                <span className="inline-flex items-center gap-2 text-caption text-on-surface-variant">
                  <ArrowRight className="h-4 w-4" aria-hidden />
                  <span className="font-semibold text-on-surface">{move.toTeamName}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Preview of the team the student will be in once finalized */}
      {noticePreviewTeam && (
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                {myNoticeStatus.kind === 'merging_into' || myNoticeStatus.kind === 'receiving_merge' ? (
                  <GitMerge className="h-5 w-5 text-primary" aria-hidden />
                ) : (
                  <CheckCircle2 className="h-5 w-5 text-primary" aria-hidden />
                )}
                <h3 className="text-h3 font-semibold text-on-surface">
                  Projected team: {noticePreviewTeam.name}
                </h3>
                <Badge tone="indigo">{noticePreviewTeam.members.length} / {project.maxTeamSize} members</Badge>
              </div>
              {noticePreviewTeam.leaderSelectionReason && (
                <p className="mt-1 text-caption text-on-surface-variant">
                  {noticePreviewTeam.leaderSelectionReason}
                </p>
              )}
            </div>
          </div>

          <ul className="mt-4 divide-y divide-outline-variant rounded-lg border border-outline-variant">
            {noticePreviewTeam.members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Users className="h-4 w-4 text-on-surface-variant" aria-hidden />
                  <span className="font-medium text-on-surface">{member.fullName}</span>
                  {member.id === noticePreviewTeam.leaderId && (
                    <Badge tone="indigo">
                      <Crown className="mr-1 inline h-3 w-3" aria-hidden />
                      Leader
                    </Badge>
                  )}
                  {member.id === viewer.studentId && <Badge tone="neutral">You</Badge>}
                </div>
                <span className="text-caption text-on-surface-variant">{member.studentId}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
};

export default NoticePreviewBanner;
