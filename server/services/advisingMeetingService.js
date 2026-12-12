const crypto = require('crypto');
const mongoose = require('mongoose');
const AdvisingMeeting = require('../models/AdvisingMeeting');
const Student = require('../models/Student');
const Connection = require('../models/CalendarConnection');
const google = require('./googleCalendarClient');
const { timezone } = require('./calendarScheduleService');
const { notifyByEmail } = require('./notificationService');

const DURATIONS = [15, 30, 45, 60, 90];
const MAX_DAYS_AHEAD = 120;
// A pasted link must open a known meeting service, never an arbitrary page.
const MEETING_HOSTS = ['meet.google.com', 'zoom.us', 'teams.microsoft.com', 'teams.live.com'];

const fail = (status, message) => Object.assign(new Error(message), { status });
const idOf = (value) => String(value?._id ?? value ?? '');
const when = (date) => {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone(), dateStyle: 'medium', timeStyle: 'short',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'UTC', dateStyle: 'medium', timeStyle: 'short',
    }).format(date);
  }
};

const isMeetingUrl = (value) => {
  if (typeof value !== 'string' || value.length > 500) return false;
  let url;
  try { url = new URL(value.trim()); } catch { return false; }
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    MEETING_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
};

/** An Advisor works with the advising students assigned to them; a Coordinator with all. */
const studentFilter = (account) => ({
  studentType: 'Advising Student',
  isActive: true,
  ...(account.role === 'Advisor' ? { assignedAdvisor: account._id } : {}),
});
const canCancel = (account, meeting) =>
  account.role === 'Coordinator' || idOf(meeting.organizer) === idOf(account._id);

const serialize = (meeting, account, now = new Date()) => ({
  id: idOf(meeting),
  topic: meeting.topic,
  startsAt: meeting.startsAt,
  endsAt: meeting.endsAt,
  status: meeting.status,
  linkSource: meeting.linkSource,
  // A cancelled meeting keeps its history but no longer offers a way in.
  joinUrl: meeting.status === 'Scheduled' ? meeting.joinUrl : null,
  student: meeting.student && {
    id: idOf(meeting.student), fullName: meeting.student.fullName, studentId: meeting.student.studentId,
  },
  organizer: meeting.organizer && { fullName: meeting.organizer.fullName, role: meeting.organizer.role },
  canCancel: meeting.status === 'Scheduled' && meeting.endsAt > now && canCancel(account, meeting),
});

function parseInput(body = {}, now = new Date()) {
  const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
  if (topic.length < 3 || topic.length > 120) throw fail(400, 'Enter a topic of 3 to 120 characters.');
  const startsAt = new Date(typeof body.startsAt === 'string' ? body.startsAt : NaN);
  if (Number.isNaN(startsAt.getTime())) throw fail(400, 'Choose a valid start date and time.');
  if (startsAt.getTime() < now.getTime() - 60000) throw fail(400, 'Choose a start time in the future.');
  if (startsAt.getTime() - now.getTime() > MAX_DAYS_AHEAD * 86400000) {
    throw fail(400, `Meetings can be scheduled up to ${MAX_DAYS_AHEAD} days ahead.`);
  }
  const duration = Number(body.durationMinutes);
  if (!DURATIONS.includes(duration)) throw fail(400, `Choose a length of ${DURATIONS.join(', ')} minutes.`);
  if (!['google', 'pasted'].includes(body.linkSource)) {
    throw fail(400, 'Choose whether to create a Google Meet link or paste one.');
  }
  if (body.linkSource === 'pasted' && !isMeetingUrl(body.joinUrl)) {
    throw fail(400, 'Paste an https link from Google Meet, Zoom or Microsoft Teams.');
  }
  return {
    topic,
    startsAt,
    endsAt: new Date(startsAt.getTime() + duration * 60000),
    linkSource: body.linkSource,
    joinUrl: body.linkSource === 'pasted' ? body.joinUrl.trim() : null,
  };
}

/** Creates an event with a Meet link in the organizer's own Google Calendar. */
async function createGoogleMeet(userId, input, student) {
  if (!google.isConfigured()) throw fail(409, 'Google is not set up on this server. Paste a meeting link instead.');
  const connection = await Connection.findOne({ user: userId }).select('+refreshToken');
  if (!connection) throw fail(409, 'Connect Google first, or paste a meeting link.');
  if (connection.needsReconnect) {
    throw fail(409, 'Google access expired. Disconnect and connect Google again, or paste a meeting link.');
  }
  let token;
  let event;
  try {
    token = await google.accessToken(google.decrypt(connection.refreshToken));
    event = await google.eventRequest(token, 'POST', '', {
      summary: `Advising meeting: ${input.topic}`,
      description: `With ${student.fullName} (${student.studentId}). Scheduled in GUC Advising Hub.`,
      start: { dateTime: input.startsAt.toISOString() },
      end: { dateTime: input.endsAt.toISOString() },
      conferenceData: {
        createRequest: { requestId: crypto.randomUUID(), conferenceSolutionKey: { type: 'hangoutsMeet' } },
      },
    }, '?conferenceDataVersion=1');
    // Google can take a moment to attach the Meet link; read the event once more.
    if (!event.hangoutLink && event.id) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      event = await google.eventRequest(token, 'GET', event.id);
    }
  } catch (error) {
    if (error.needsReconnect) await Connection.updateOne({ user: userId }, { $set: { needsReconnect: true } });
    const reason = error.status ? error.message : 'Google could not create the Meet link.';
    throw fail(error.status || 503, `${reason} You can paste a meeting link instead.`);
  }
  if (!isMeetingUrl(event.hangoutLink)) {
    if (event.id) await google.eventRequest(token, 'DELETE', event.id).catch(() => {});
    throw fail(502, 'Google did not return a Meet link. Try again, or paste a meeting link.');
  }
  return { joinUrl: event.hangoutLink, googleEventId: event.id, token };
}

/** Best effort: a cancelled meeting should not stay in the organizer's calendar. */
async function removeGoogleEvent(organizerId, eventId) {
  let connection = null;
  try {
    connection = await Connection.findOne({ user: organizerId }).select('+refreshToken');
    if (!connection) return false;
    const token = await google.accessToken(google.decrypt(connection.refreshToken));
    await google.eventRequest(token, 'DELETE', eventId);
    return true;
  } catch (error) {
    if (error.needsReconnect && connection) {
      await Connection.updateOne({ _id: connection._id }, { $set: { needsReconnect: true } }).catch(() => {});
    }
    return error.providerStatus === 404 || error.providerStatus === 410;
  }
}

async function listStudents(account) {
  const students = await Student.find(studentFilter(account))
    .select('fullName studentId').sort({ fullName: 1 }).lean();
  return students.map((student) => ({ id: idOf(student), fullName: student.fullName, studentId: student.studentId }));
}

async function listMeetings(account) {
  let filter = {};
  if (account.role === 'Student') {
    const student = await Student.findOne({ email: account.email, isActive: true }).select('studentType').lean();
    if (!student || student.studentType !== 'Advising Student') {
      throw fail(403, 'Meetings are available to advising students.');
    }
    filter = { student: student._id };
  } else if (account.role === 'Advisor') {
    const assigned = await Student.find({ assignedAdvisor: account._id }).distinct('_id');
    filter = { $or: [{ organizer: account._id }, { student: { $in: assigned } }] };
  }
  const meetings = (await AdvisingMeeting.find(filter).sort({ startsAt: -1 }).limit(500)
    .populate('student', 'fullName studentId').populate('organizer', 'fullName role').lean()).reverse();
  return meetings.map((meeting) => serialize(meeting, account));
}

async function createMeeting(account, body = {}) {
  const input = parseInput(body);
  if (!mongoose.isValidObjectId(body.studentId)) throw fail(400, 'Choose an advising student.');
  const student = await Student.findOne({ _id: body.studentId, studentType: 'Advising Student', isActive: true })
    .select('fullName email studentId assignedAdvisor').lean();
  if (!student) throw fail(404, 'Advising student not found.');
  if (account.role === 'Advisor' && idOf(student.assignedAdvisor) !== idOf(account._id)) {
    throw fail(403, 'You can only schedule meetings with advising students assigned to you.');
  }
  const clash = await AdvisingMeeting.exists({
    status: 'Scheduled',
    startsAt: { $lt: input.endsAt },
    endsAt: { $gt: input.startsAt },
    $or: [{ organizer: account._id }, { student: student._id }],
  });
  if (clash) throw fail(409, 'You or this student already have a meeting at that time. Choose another time.');

  const link = input.linkSource === 'google'
    ? await createGoogleMeet(account._id, input, student)
    : { joinUrl: input.joinUrl, googleEventId: null };
  let meeting;
  try {
    meeting = await AdvisingMeeting.create({
      student: student._id, organizer: account._id, topic: input.topic, startsAt: input.startsAt,
      endsAt: input.endsAt, linkSource: input.linkSource, joinUrl: link.joinUrl, googleEventId: link.googleEventId,
    });
  } catch (error) {
    if (link.googleEventId) await google.eventRequest(link.token, 'DELETE', link.googleEventId).catch(() => {});
    throw error;
  }

  await notifyByEmail(student.email, {
    type: 'schedule',
    title: 'Advising meeting scheduled',
    message: `${account.fullName} scheduled "${input.topic}" with you on ${when(input.startsAt)} (${timezone()}). Open Meetings to join.`,
    link: '/meetings',
  });
  return serialize({ ...meeting.toObject(), student, organizer: account }, account);
}

async function cancelMeeting(account, id) {
  if (!mongoose.isValidObjectId(id)) throw fail(404, 'Meeting not found.');
  const meeting = await AdvisingMeeting.findById(id).populate('student', 'email').lean();
  if (!meeting) throw fail(404, 'Meeting not found.');
  if (!canCancel(account, meeting)) throw fail(403, 'Only the organizer or a Coordinator can cancel this meeting.');
  if (meeting.status === 'Cancelled') throw fail(409, 'This meeting is already cancelled.');
  if (meeting.endsAt <= new Date()) throw fail(409, 'This meeting has already ended.');

  // The status condition makes a double click cancel (and notify) only once.
  const updated = await AdvisingMeeting.findOneAndUpdate(
    { _id: meeting._id, status: 'Scheduled' },
    { $set: { status: 'Cancelled', cancelledAt: new Date(), cancelledBy: account._id } },
  );
  if (!updated) throw fail(409, 'This meeting is already cancelled.');

  const removed = meeting.googleEventId ? await removeGoogleEvent(meeting.organizer, meeting.googleEventId) : true;
  await notifyByEmail(meeting.student?.email, {
    type: 'schedule',
    title: 'Advising meeting cancelled',
    message: `"${meeting.topic}" on ${when(meeting.startsAt)} (${timezone()}) was cancelled by ${account.fullName}.`,
    link: '/meetings',
  });
  return {
    message: `Meeting cancelled. The student was notified.${removed ? '' : ' The Google Calendar event could not be removed; delete it there.'}`,
  };
}

module.exports = { DURATIONS, MEETING_HOSTS, isMeetingUrl, parseInput, listStudents, listMeetings, createMeeting, cancelMeeting };
