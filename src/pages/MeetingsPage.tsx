import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarPlus, Loader2, RotateCcw, Unplug, Video, XCircle } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import AlertBanner from '../components/ui/AlertBanner';
import Badge, { type BadgeTone } from '../components/ui/Badge';
import Card from '../components/ui/Card';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import CustomButton from '../components/ui/CustomButton';
import CustomInput from '../components/ui/CustomInput';
import EmptyState from '../components/ui/EmptyState';
import Select from '../components/ui/Select';
import { useSession } from '../hooks/useSession';
import {
  MEETING_DURATIONS,
  cancelMeeting,
  completeGoogleConnect,
  createMeeting,
  disconnectGoogle,
  fetchGoogleStatus,
  fetchMeetingStudents,
  fetchMeetings,
  startGoogleConnect,
  type GoogleStatus,
  type Meeting,
  type MeetingLinkSource,
  type MeetingStudent,
} from '../lib/meetingsService';

const STATE_KEY = 'googleMeetOAuthState';
/** The Join button turns primary this long before the start. */
const JOIN_EARLY_MS = 15 * 60000;

type Notice = { tone: 'error' | 'success'; message: string } | null;
const errorText = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

const dateTime = (value: string) =>
  new Date(value).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const timeOnly = (value: string) => new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
/** The value a datetime-local input expects, in the browser's own time zone. */
const localInputValue = (date: Date) =>
  new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

const serviceName = (meeting: Meeting) => {
  if (meeting.linkSource === 'google') return 'Google Meet';
  if (!meeting.joinUrl) return 'Online meeting';
  let host: string;
  try {
    host = new URL(meeting.joinUrl).hostname.toLowerCase();
  } catch {
    return 'Online meeting';
  }
  if (host === 'zoom.us' || host.endsWith('.zoom.us')) return 'Zoom';
  if (
    host === 'teams.microsoft.com' ||
    host.endsWith('.teams.microsoft.com') ||
    host === 'teams.live.com' ||
    host.endsWith('.teams.live.com')
  ) {
    return 'Microsoft Teams';
  }
  return 'Google Meet';
};

const phase = (meeting: Meeting, now: number): { label: string; tone: BadgeTone } => {
  if (meeting.status === 'Cancelled') return { label: 'Cancelled', tone: 'neutral' };
  const start = new Date(meeting.startsAt).getTime();
  const end = new Date(meeting.endsAt).getTime();
  if (now >= end) return { label: 'Ended', tone: 'neutral' };
  if (now >= start) return { label: 'Live now', tone: 'emerald' };
  if (now >= start - JOIN_EARLY_MS) return { label: 'Starting soon', tone: 'amber' };
  return { label: 'Upcoming', tone: 'indigo' };
};

const MeetingRow: React.FC<{
  meeting: Meeting;
  now: number;
  isStaff: boolean;
  onCancel: (meeting: Meeting) => void;
}> = ({ meeting, now, isStaff, onCancel }) => {
  const { label, tone } = phase(meeting, now);
  const open = meeting.status === 'Scheduled' && now < new Date(meeting.endsAt).getTime();
  const soon = open && now >= new Date(meeting.startsAt).getTime() - JOIN_EARLY_MS;
  const withWhom = isStaff
    ? meeting.student && `${meeting.student.fullName} · ${meeting.student.studentId}`
    : meeting.organizer && `${meeting.organizer.fullName} · ${meeting.organizer.role}`;

  return (
    <li className="flex flex-wrap items-center gap-4 border-b border-outline-variant px-5 py-4 last:border-b-0">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold text-on-surface">{meeting.topic}</p>
          <Badge tone={tone} dot>{label}</Badge>
        </div>
        <p className="text-body text-on-surface">
          {dateTime(meeting.startsAt)} – {timeOnly(meeting.endsAt)}
        </p>
        <p className="text-caption text-on-surface-variant">
          {withWhom ? `With ${withWhom}` : 'Participant no longer available'} · {serviceName(meeting)}
          {isStaff && meeting.organizer && ` · Organized by ${meeting.organizer.fullName}`}
        </p>
      </div>
      {open && (
        <div className="flex flex-wrap gap-2">
          {meeting.joinUrl?.startsWith('https://') && (
            <a
              href={meeting.joinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-4 py-2 text-body font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                soon
                  ? 'bg-primary text-on-primary shadow-elevation-1 hover:brightness-110'
                  : 'bg-surface-container text-on-surface ring-1 ring-inset ring-outline-variant hover:bg-surface-container-high'
              }`}
            >
              <Video className="h-4 w-4" aria-hidden />
              Join<span className="sr-only"> {meeting.topic} (opens in a new tab)</span>
            </a>
          )}
          {meeting.canCancel && (
            <CustomButton variant="danger-ghost" size="md" onClick={() => onCancel(meeting)} icon={<XCircle className="h-4 w-4" aria-hidden />}>
              Cancel
            </CustomButton>
          )}
        </div>
      )}
    </li>
  );
};

/** The organizer's Google account, which creates Meet links. */
const GoogleAccountRow: React.FC<{
  status: GoogleStatus | null;
  busy: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}> = ({ status, busy, onConnect, onDisconnect }) => {
  if (!status) return null;
  let text = 'Connect your Google account to create Google Meet links. You can always paste a link instead.';
  if (!status.configured) text = 'Google is not set up on this server, so paste a meeting link.';
  else if (status.needsReconnect) text = 'Google access expired. Disconnect, then connect again, or paste a link.';
  else if (status.connected) text = `Google connected${status.email ? ` as ${status.email}` : ''}. New Meet links appear in your Google Calendar.`;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3">
      <p className="text-body text-on-surface-variant">{text}</p>
      {status.configured && (status.connected ? (
        <CustomButton variant="secondary" size="sm" disabled={busy} onClick={onDisconnect} icon={<Unplug className="h-4 w-4" aria-hidden />}>
          Disconnect Google
        </CustomButton>
      ) : (
        <CustomButton variant="secondary" size="sm" disabled={busy} onClick={onConnect}>
          Connect Google
        </CustomButton>
      ))}
    </div>
  );
};

const ScheduleForm: React.FC<{
  students: MeetingStudent[];
  studentsLoading: boolean;
  isCoordinator: boolean;
  google: GoogleStatus | null;
  initialStudentId: string;
  onCreated: (meeting: Meeting) => void;
  onGoogleStatusStale: () => void;
  googleRow: React.ReactNode;
}> = ({ students, studentsLoading, isCoordinator, google, initialStudentId, onCreated, onGoogleStatusStale, googleRow }) => {
  const googleReady = Boolean(google?.configured && google.connected && !google.needsReconnect);
  const [studentId, setStudentId] = useState(initialStudentId);
  const [topic, setTopic] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [duration, setDuration] = useState('30');
  const [source, setSource] = useState<MeetingLinkSource>(googleReady ? 'google' : 'pasted');
  const [joinUrl, setJoinUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Follow the Google connection: never leave "Google" picked when it cannot work.
  useEffect(() => setSource(googleReady ? 'google' : 'pasted'), [googleReady]);
  useEffect(() => setStudentId(initialStudentId), [initialStudentId]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const start = new Date(startsAt);
    if (Number.isNaN(start.getTime())) return setError('Choose the date and time of the meeting.');
    setSaving(true);
    try {
      const meeting = await createMeeting({
        studentId,
        topic: topic.trim(),
        startsAt: start.toISOString(),
        durationMinutes: Number(duration),
        linkSource: source,
        ...(source === 'pasted' ? { joinUrl: joinUrl.trim() } : {}),
      });
      setTopic('');
      setStartsAt('');
      setJoinUrl('');
      onCreated(meeting);
    } catch (caught) {
      setError(errorText(caught, 'The meeting could not be scheduled.'));
      if (source === 'google') onGoogleStatusStale();
    } finally {
      setSaving(false);
    }
  };

  const radio = (value: MeetingLinkSource, label: string, hint: string, disabled = false) => (
    <label
      className={`flex min-h-11 flex-1 cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 ${
        source === value ? 'border-primary bg-primary-container' : 'border-outline-variant bg-surface-container-lowest'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <input
        type="radio"
        name="link-source"
        value={value}
        checked={source === value}
        disabled={disabled}
        onChange={() => setSource(value)}
        className="mt-1 h-4 w-4 accent-primary"
      />
      <span>
        <span className="block font-semibold text-on-surface">{label}</span>
        <span className="block text-caption text-on-surface-variant">{hint}</span>
      </span>
    </label>
  );

  return (
    <Card className="mb-8 p-5">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <h2 className="flex items-center gap-2 text-h3 font-semibold text-on-surface">
          <CalendarPlus className="h-5 w-5" aria-hidden />
          Schedule a meeting
        </h2>
        {studentsLoading ? (
          <p className="text-body text-on-surface-variant">Loading advising students…</p>
        ) : students.length === 0 ? (
          <p className="text-body text-on-surface-variant">
            {isCoordinator
              ? 'There are no active advising students available to schedule with yet.'
              : 'You have no advising students assigned, so there is nobody to meet yet.'}
          </p>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <Select
                label="Advising student"
                placeholder="Choose a student"
                required
                value={studentId}
                onChange={(event) => setStudentId(event.target.value)}
                options={students.map((student) => ({ value: student.id, label: `${student.fullName} · ${student.studentId}` }))}
              />
              <CustomInput
                label="Topic"
                required
                minLength={3}
                maxLength={120}
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                placeholder="e.g. Review your draft schedule"
              />
              <CustomInput
                label="Date and time"
                type="datetime-local"
                required
                min={localInputValue(new Date())}
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
                hint="Your own time zone."
              />
              <Select
                label="Length"
                value={duration}
                onChange={(event) => setDuration(event.target.value)}
                options={MEETING_DURATIONS.map((minutes) => ({ value: String(minutes), label: `${minutes} minutes` }))}
              />
            </div>

            <fieldset className="space-y-3">
              <legend className="mb-2 text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant">Meeting link</legend>
              {googleRow}
              <div className="flex flex-col gap-3 md:flex-row">
                {radio('google', 'Create a Google Meet link', 'Made in your Google Calendar when you schedule.', !googleReady)}
                {radio('pasted', 'Paste a meeting link', 'A Google Meet, Zoom or Microsoft Teams link you made yourself.')}
              </div>
              {source === 'pasted' && (
                <CustomInput
                  label="Link"
                  type="url"
                  required
                  value={joinUrl}
                  onChange={(event) => setJoinUrl(event.target.value)}
                  placeholder="https://meet.google.com/abc-defg-hij"
                  hint="Must start with https:// and be a Google Meet, Zoom or Microsoft Teams link."
                />
              )}
            </fieldset>

            {error && <AlertBanner tone="error" onDismiss={() => setError(null)}>{error}</AlertBanner>}

            <CustomButton
              type="submit"
              isLoading={saving}
              disabled={saving || !studentId || topic.trim().length < 3 || !startsAt || (source === 'pasted' && !joinUrl.trim())}
              icon={<CalendarPlus className="h-4 w-4" aria-hidden />}
            >
              Schedule meeting
            </CustomButton>
          </>
        )}
      </form>
    </Card>
  );
};

const MeetingsPage: React.FC = () => {
  const { user } = useSession();
  const isStaff = user?.role === 'Advisor' || user?.role === 'Coordinator';
  const [searchParams] = useSearchParams();
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [students, setStudents] = useState<MeetingStudent[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(isStaff);
  const [google, setGoogle] = useState<GoogleStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [toCancel, setToCancel] = useState<Meeting | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const oauthHandled = useRef(false);

  // Keeps "Live now" and the Join button in step with the clock.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setMeetings(await fetchMeetings());
      setNow(Date.now());
    } catch (error) {
      setLoadError(errorText(error, 'Meetings could not be loaded.'));
    }
  }, []);

  const loadStaffData = useCallback(async () => {
    try {
      const [studentList, status] = await Promise.all([fetchMeetingStudents(), fetchGoogleStatus()]);
      setStudents(studentList);
      setGoogle(status);
    } finally {
      setStudentsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Staff: finish a Google sign-in that returned here, then read the connection.
  useEffect(() => {
    if (!isStaff || oauthHandled.current) return;
    oauthHandled.current = true;
    const run = async () => {
      const url = new URL(window.location.href);
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const denied = url.searchParams.get('error');
      if (code || state || denied) {
        ['code', 'state', 'error', 'error_description', 'scope', 'authuser', 'prompt', 'hd'].forEach((key) => url.searchParams.delete(key));
        window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        const expected = sessionStorage.getItem(STATE_KEY);
        sessionStorage.removeItem(STATE_KEY);
        try {
          if (!state || !expected || state !== expected) throw new Error('Google sign-in could not be verified. Connect again in this tab.');
          if (denied) throw new Error('Google connection was cancelled. You can connect again or paste a link.');
          if (!code) throw new Error('Google did not return an authorization code. Connect again.');
          const result = await completeGoogleConnect(code, state);
          setNotice({ tone: 'success', message: result.message });
        } catch (error) {
          setNotice({ tone: 'error', message: errorText(error, 'Google could not be connected.') });
        }
      }
      try {
        await loadStaffData();
      } catch (error) {
        setNotice({ tone: 'error', message: errorText(error, 'Your students could not be loaded.') });
      }
    };
    void run();
  }, [isStaff, loadStaffData]);

  const connectGoogle = async () => {
    setGoogleBusy(true);
    setNotice(null);
    try {
      const result = await startGoogleConnect();
      const authUrl = new URL(result.url);
      if (authUrl.origin !== 'https://accounts.google.com' || authUrl.searchParams.get('redirect_uri') !== `${window.location.origin}/meetings`) {
        throw new Error('The Google redirect address does not match this application. Contact your administrator.');
      }
      sessionStorage.setItem(STATE_KEY, result.state);
      window.location.assign(result.url);
    } catch (error) {
      setNotice({ tone: 'error', message: errorText(error, 'Google could not be connected.') });
      setGoogleBusy(false);
    }
  };

  const disconnect = async () => {
    setGoogleBusy(true);
    setNotice(null);
    try {
      const result = await disconnectGoogle();
      setNotice({ tone: 'success', message: result.message });
      setGoogle(await fetchGoogleStatus());
    } catch (error) {
      setNotice({ tone: 'error', message: errorText(error, 'Google could not be disconnected.') });
    } finally {
      setGoogleBusy(false);
    }
  };

  const confirmCancel = async () => {
    if (!toCancel) return;
    setCancelling(true);
    try {
      const result = await cancelMeeting(toCancel.id);
      setNotice({ tone: 'success', message: result.message });
      await load();
    } catch (error) {
      setNotice({ tone: 'error', message: errorText(error, 'The meeting could not be cancelled.') });
    } finally {
      setCancelling(false);
      setToCancel(null);
    }
  };

  const [upcoming, past] = useMemo(() => {
    const list = meetings ?? [];
    const isOpen = (meeting: Meeting) => meeting.status === 'Scheduled' && new Date(meeting.endsAt).getTime() > now;
    return [list.filter(isOpen), list.filter((meeting) => !isOpen(meeting)).reverse()];
  }, [meetings, now]);

  const requestedStudent = searchParams.get('student') ?? '';
  const initialStudentId = students.some((student) => student.id === requestedStudent) ? requestedStudent : '';

  return (
    <>
      <PageHeader
        title="Meetings"
        description={
          isStaff
            ? 'Schedule online meetings with your advising students. The call runs in Google Meet, Zoom or Teams.'
            : 'Online meetings with your Advisor or Coordinator. Join opens the call in a new tab.'
        }
        meta={
          <CustomButton
            variant="secondary"
            size="sm"
            onClick={() => {
              void load();
              if (isStaff) void loadStaffData().catch(() => {});
            }}
            icon={<RotateCcw className="h-4 w-4" aria-hidden />}
          >
            Refresh
          </CustomButton>
        }
      />

      {notice && (
        <div className="mb-5">
          <AlertBanner tone={notice.tone} onDismiss={() => setNotice(null)}>{notice.message}</AlertBanner>
        </div>
      )}

      {isStaff && (
        <ScheduleForm
          students={students}
          studentsLoading={studentsLoading}
          isCoordinator={user?.role === 'Coordinator'}
          google={google}
          initialStudentId={initialStudentId}
          googleRow={<GoogleAccountRow status={google} busy={googleBusy} onConnect={() => void connectGoogle()} onDisconnect={() => void disconnect()} />}
          onGoogleStatusStale={() => void loadStaffData().catch(() => {})}
          onCreated={(meeting) => {
            setNotice({ tone: 'success', message: `"${meeting.topic}" is scheduled. The student was notified.` });
            void load();
          }}
        />
      )}

      {loadError ? (
        <AlertBanner tone="error" title="Meetings could not be loaded">
          {loadError}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void load()}>Try again</button>
        </AlertBanner>
      ) : meetings === null ? (
        <p className="flex items-center gap-2 text-body text-on-surface-variant" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading meetings…
        </p>
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="upcoming-meetings">
            <h2 id="upcoming-meetings" className="mb-3 text-h3 font-semibold text-on-surface">Upcoming ({upcoming.length})</h2>
            {upcoming.length ? (
              <Card><ul>{upcoming.map((meeting) => <MeetingRow key={meeting.id} meeting={meeting} now={now} isStaff={isStaff} onCancel={setToCancel} />)}</ul></Card>
            ) : (
              <EmptyState
                icon={<Video className="h-5 w-5" />}
                title="No upcoming meetings"
                description={isStaff ? 'Meetings you schedule appear here, with a Join button for both of you.' : 'When your Advisor or Coordinator schedules a meeting, it appears here and you get a notification.'}
              />
            )}
          </section>
          {past.length > 0 && (
            <section aria-labelledby="past-meetings">
              <h2 id="past-meetings" className="mb-3 text-h3 font-semibold text-on-surface">Past and cancelled ({past.length})</h2>
              <Card><ul>{past.map((meeting) => <MeetingRow key={meeting.id} meeting={meeting} now={now} isStaff={isStaff} onCancel={setToCancel} />)}</ul></Card>
            </section>
          )}
        </div>
      )}

      <ConfirmDialog
        open={toCancel !== null}
        tone="danger"
        title="Cancel this meeting?"
        message={toCancel ? `"${toCancel.topic}" on ${dateTime(toCancel.startsAt)} will be cancelled and the student notified. This cannot be undone.` : ''}
        confirmLabel="Cancel meeting"
        cancelLabel="Keep meeting"
        isLoading={cancelling}
        onConfirm={() => void confirmCancel()}
        onCancel={() => setToCancel(null)}
      />
    </>
  );
};

export default MeetingsPage;
