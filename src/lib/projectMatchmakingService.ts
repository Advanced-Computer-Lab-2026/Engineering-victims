import { apiFetch } from './api';
import type { Role } from './types';

export type ProjectStatus = 'Draft' | 'Open' | 'Notice' | 'Finalized';
export type TeamVisibility = 'Public' | 'Private';
export type TeamStatus = 'Active' | 'Merged' | 'Dissolved';

export interface ProjectCourseRef {
  id: string;
  code: string;
  name: string;
  majors?: string[];
}

export interface ProjectTermRef {
  id: string;
  academicYear: string;
  season: string;
}

export interface ProjectStats {
  totalTeamsCount: number;
  publicTeamsCount: number;
  privateTeamsCount: number;
  enrolledStudentsCount: number;
  groupedStudentsCount: number;
  unassignedStudentsCount?: number;
  autofillOptInCount: number;
  warningsCount: number;
}

export interface StudentNoticeFate {
  kind: 'kept' | 'receiving_merge' | 'merging_into' | 'breaking_up' | 'autofill_assigned' | 'accepted_small' | 'moved' | 'unassigned';
  headline: string;
  detail: string;
  fromTeamId?: string | null;
  fromTeamName?: string | null;
  finalTeamId: string | null;
  finalTeamName: string | null;
  teamMemberMoves?: HydratedMemberMove[];
}

export interface ProjectSummary {
  id: string;
  offeringId: string;
  course: ProjectCourseRef | null;
  term: ProjectTermRef | null;
  title: string;
  description: string;
  minTeamSize: number;
  maxTeamSize: number;
  autofillEnabled: boolean;
  formationDeadline: string;
  noticeWindowHours: number;
  status: ProjectStatus;
  publishedAt: string | null;
  noticeStartedAt: string | null;
  noticeEndsAt: string | null;
  finalizedAt: string | null;
  createdAt: string;
  stats?: ProjectStats;
  myState?: {
    inTeam: boolean;
    teamId: string | null;
    teamName: string | null;
    isLeader: boolean;
    autofillOptedIn: boolean;
    hasPendingPrivateRequest: boolean;
    noticeFate: StudentNoticeFate | null;
  } | null;
}

export interface ProjectMember {
  studentId: string;
  fullName: string;
  universityId: string;
  major: string;
  joinedAt: string;
  addedBy: string;
  isLeader: boolean;
}

export interface PendingJoinRequest {
  id: string;
  teamId: string;
  studentId: string;
  studentName: string;
  universityId: string;
  major: string;
  createdAt: string;
}

export interface ProjectTeamItem {
  id: string;
  name: string;
  visibility: TeamVisibility;
  leaderId: string;
  leaderName: string;
  memberCount: number;
  members: ProjectMember[];
  status: TeamStatus;
  acceptedUnderMin: boolean;
  origin: 'student' | 'autofill' | 'coordinator';
  resolutionSummary?: {
    action: string;
    targetTeamId?: string | null;
    targetTeamName?: string;
    note?: string;
  } | null;
  joinCode?: string | null;
  pendingRequests: PendingJoinRequest[];
  createdAt: string;
}

export interface StudentBrief {
  id: string;
  fullName: string;
  studentId: string;
  major: string;
  currentSemester?: number | null;
  studentType?: string;
  autofillOptedIn?: boolean;
}

export interface HydratedMemberMove {
  studentId: string;
  student: StudentBrief;
  fromTeamId: string | null;
  fromTeamName: string | null;
  toTeamId: string;
  toTeamName: string;
  reason: 'merge' | 'autofill_fill' | 'autofill_new_team' | 'breakup_reassign' | 'manual';
}

export interface HydratedPlanTeam {
  id: string;
  isNew: boolean;
  name: string;
  visibility: TeamVisibility;
  leaderId: string;
  leader: StudentBrief | null;
  memberIds: string[];
  members: StudentBrief[];
  originalMemberIds: string[];
  originalMembers: StudentBrief[];
  origin: 'student' | 'autofill' | 'coordinator';
  acceptedUnderMin: boolean;
  proposedAction: 'keep' | 'receive_merge' | 'merge_into' | 'break_up' | 'accept_small' | 'new_autofill_team';
  mergeTargetTeamId: string | null;
  mergeTargetTeamName: string | null;
  mergedFromTeamNames: string[];
  leaderSelectionReason: string | null;
  note: string;
}

export interface HydratedProposedPlan {
  generatedAt: string;
  autofillEnabled: boolean;
  seed: string;
  teams: HydratedPlanTeam[];
  memberMoves: HydratedMemberMove[];
  unassignedStudentIds: string[];
  unassignedStudents: StudentBrief[];
  warnings: string[];
  lastEditedBy?: string;
  lastEditedAt?: string;
}

export interface ProjectAuditItem {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  summary: string;
  timestamp: string;
}

export interface ProjectDetailResponse {
  project: ProjectSummary & { stats: ProjectStats };
  viewer: {
    role: Role;
    studentId: string | null;
    canManage: boolean;
    canOverrideNotice: boolean;
    canFinalize: boolean;
  };
  myTeam: ProjectTeamItem | null;
  myPendingRequests: { id: string; teamId: string; status: string; createdAt: string }[];
  autofillOptedIn: boolean;
  publicTeams: ProjectTeamItem[];
  myNoticeStatus: StudentNoticeFate | null;
  noticePreviewTeam: HydratedPlanTeam | null;
  allTeams: ProjectTeamItem[] | null;
  enrolledStudents?: StudentBrief[];
  unassignedStudents: StudentBrief[] | null;
  proposedPlan: HydratedProposedPlan | null;
  auditEvents: ProjectAuditItem[];
  message?: string;
}

export interface SetupOffering {
  offeringId: string;
  course: { id: string; code: string; name: string };
  term: { id: string; academicYear: string; season: string };
  enrolledCount: number;
}

export interface CreateProjectPayload {
  offeringId: string;
  title: string;
  description?: string;
  minTeamSize: number;
  maxTeamSize: number;
  autofillEnabled: boolean;
  formationDeadline: string;
  noticeWindowHours?: number;
  publishNow?: boolean;
}

export interface UpdateProjectPayload {
  title?: string;
  description?: string;
  minTeamSize?: number;
  maxTeamSize?: number;
  autofillEnabled?: boolean;
  formationDeadline?: string;
  noticeWindowHours?: number;
}

export type NoticeOverrideCommand =
  | { action: 'accept_small'; teamId: string }
  | { action: 'merge_teams'; sourceTeamId: string; targetTeamId: string; leaderId?: string }
  | { action: 'break_up_team'; teamId: string; assignments?: Record<string, string | null> }
  | { action: 'move_member'; studentId: string; toTeamId: string | null }
  | { action: 'set_leader'; teamId: string; leaderId: string }
  | { action: 'create_team'; name: string; memberIds: string[]; leaderId?: string; visibility?: TeamVisibility; acceptUnderMin?: boolean }
  | { action: 'rerun_autofill' };

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}`;

export const fetchProjects = (status?: ProjectStatus | 'all') => {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  return apiFetch<{ projects: ProjectSummary[] }>(`/api/projects${qs}`);
};

export const fetchSetupOfferings = () => apiFetch<{ offerings: SetupOffering[] }>('/api/projects/offerings');

export const createProject = (payload: CreateProjectPayload) =>
  apiFetch<{ project: ProjectSummary }>('/api/projects', { method: 'POST', body: JSON.stringify(payload) });

export const updateProject = (projectId: string, payload: UpdateProjectPayload) =>
  apiFetch<{ project: ProjectSummary }>(base(projectId), { method: 'PATCH', body: JSON.stringify(payload) });

export const publishProject = (projectId: string) =>
  apiFetch<{ project: ProjectSummary }>(`${base(projectId)}/publish`, { method: 'POST' });

export const fetchProjectDetail = (projectId: string) =>
  apiFetch<ProjectDetailResponse>(base(projectId));

export const startNoticeEarly = (projectId: string) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/start-notice`, { method: 'POST' });

export const applyNoticeOverride = (projectId: string, command: NoticeOverrideCommand) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/notice/override`, { method: 'POST', body: JSON.stringify(command) });

export const finalizeProjectNow = (projectId: string) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/finalize`, { method: 'POST' });

// Student team actions
export const hostTeam = (projectId: string, name: string, visibility: TeamVisibility) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/teams`, { method: 'POST', body: JSON.stringify({ name, visibility }) });

export const joinPublicTeam = (projectId: string, teamId: string) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/teams/${encodeURIComponent(teamId)}/join`, { method: 'POST' });

export const updateTeamSettings = (
  projectId: string,
  teamId: string,
  patch: { name?: string; visibility?: TeamVisibility; regenerateCode?: boolean }
) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/teams/${encodeURIComponent(teamId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });

export const leaveTeam = (projectId: string, teamId: string) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/teams/${encodeURIComponent(teamId)}/leave`, { method: 'POST' });

export const removeTeamMember = (projectId: string, teamId: string, studentId: string) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/teams/${encodeURIComponent(teamId)}/remove-member`, {
    method: 'POST',
    body: JSON.stringify({ studentId }),
  });

export const requestJoinByCode = (projectId: string, joinCode: string) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/join-by-code`, {
    method: 'POST',
    body: JSON.stringify({ joinCode }),
  });

export const decideJoinRequest = (projectId: string, requestId: string, decision: 'Approved' | 'Rejected', note = '') =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/join-requests/${encodeURIComponent(requestId)}/decide`, {
    method: 'POST',
    body: JSON.stringify({ decision, note }),
  });

export const withdrawJoinRequest = (projectId: string, requestId: string) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/join-requests/${encodeURIComponent(requestId)}`, {
    method: 'DELETE',
  });

export const setAutofillOptIn = (projectId: string, optIn: boolean) =>
  apiFetch<ProjectDetailResponse>(`${base(projectId)}/autofill`, {
    method: 'POST',
    body: JSON.stringify({ optIn }),
  });
