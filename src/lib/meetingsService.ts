import { apiFetch } from './api';

export type MeetingLinkSource = 'google' | 'pasted';

export interface Meeting {
  id: string;
  topic: string;
  startsAt: string;
  endsAt: string;
  status: 'Scheduled' | 'Cancelled';
  linkSource: MeetingLinkSource;
  /** Null once the meeting is cancelled. */
  joinUrl: string | null;
  student: { id: string; fullName: string; studentId: string } | null;
  organizer: { fullName: string; role: string } | null;
  canCancel: boolean;
}

export interface MeetingStudent {
  id: string;
  fullName: string;
  studentId: string;
}

export interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  needsReconnect: boolean;
}

export interface NewMeeting {
  studentId: string;
  topic: string;
  /** ISO date-time. */
  startsAt: string;
  durationMinutes: number;
  linkSource: MeetingLinkSource;
  joinUrl?: string;
}

export const MEETING_DURATIONS = [15, 30, 45, 60, 90];

export const fetchMeetings = () => apiFetch<Meeting[]>('/api/meetings');
export const fetchMeetingStudents = () => apiFetch<MeetingStudent[]>('/api/meetings/students');
export const createMeeting = (meeting: NewMeeting) =>
  apiFetch<Meeting>('/api/meetings', { method: 'POST', body: JSON.stringify(meeting) });
export const cancelMeeting = (id: string) =>
  apiFetch<{ message: string }>(`/api/meetings/${encodeURIComponent(id)}/cancel`, { method: 'POST' });

export const fetchGoogleStatus = () => apiFetch<GoogleStatus>('/api/meetings/google');
export const startGoogleConnect = () =>
  apiFetch<{ url: string; state: string }>('/api/meetings/google/connect', { method: 'POST' });
export const completeGoogleConnect = (code: string, state: string) =>
  apiFetch<{ message: string }>('/api/meetings/google/complete', { method: 'POST', body: JSON.stringify({ code, state }) });
export const disconnectGoogle = () => apiFetch<{ message: string }>('/api/meetings/google', { method: 'DELETE' });
