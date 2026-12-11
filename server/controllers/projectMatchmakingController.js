const mongoose = require('mongoose');
const User = require('../models/User');
const CourseOffering = require('../models/CourseOffering');
const CourseProject = require('../models/CourseProject');
const ProjectTeam = require('../models/ProjectTeam');
const ProjectJoinRequest = require('../models/ProjectJoinRequest');
const ProjectMatchmakingAuditEvent = require('../models/ProjectMatchmakingAuditEvent');
const { notifyMany } = require('../services/notificationService');
const {
  idOf,
  resolveActiveStudentForUser,
  getEnrolledStudentsForOffering,
  getEnrolledOfferingIdsForStudent,
  isStudentEnrolledInOffering,
  resolveUserIdsForStudents,
} = require('../services/projectEnrollmentService');
const {
  applyCoordinatorOverride,
  buildNoticeStatusForStudent,
} = require('../services/projectAutofillService');
const {
  recordAudit,
  enterNoticePhase,
  finalizeProject,
  syncProjectLifecycle,
} = require('../services/projectLifecycleService');

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error.status) {
      return res.status(error.status).json({ message: error.message, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) });
    }
    if (error.code === 11000) {
      return res.status(409).json({ message: 'A project or team with that unique value already exists.' });
    }
    if (error.name === 'ValidationError') {
      const first = Object.values(error.errors || {})[0];
      return res.status(400).json({ message: first?.message || error.message });
    }
    console.error('[project-matchmaking] Request failed:', error);
    return res.status(500).json({ message: 'Something went wrong while processing the project request.' });
  }
};

async function loadActiveActor(req) {
  const user = await User.findById(req.user.userId).select('fullName email role isActive studentId').lean();
  if (!user || user.isActive === false) throw httpError(403, 'This account is inactive.');
  if (user.role !== req.user.role) throw httpError(403, 'Your account role has changed. Sign in again.');
  let student = null;
  if (user.role === 'Student') {
    student = await resolveActiveStudentForUser(user);
    if (!student) throw httpError(403, 'No active student record is linked to this account.');
  }
  return { user, student };
}

function serializeStudentRef(student) {
  if (!student) return null;
  return {
    id: idOf(student._id ?? student.id),
    fullName: student.fullName,
    studentId: student.studentId,
    major: student.major || '',
    currentSemester: student.currentSemester ?? null,
    studentType: student.studentType || '',
  };
}

function serializeProjectSummary(project, extra = {}) {
  const course = project.courseId;
  const term = project.termId;
  return {
    id: idOf(project._id),
    offeringId: idOf(project.offeringId),
    course: course
      ? { id: idOf(course._id), code: course.code, name: course.name, majors: course.majors || [] }
      : null,
    term: term
      ? { id: idOf(term._id), academicYear: term.academicYear, season: term.season }
      : null,
    title: project.title,
    description: project.description || '',
    minTeamSize: project.minTeamSize,
    maxTeamSize: project.maxTeamSize,
    autofillEnabled: Boolean(project.autofillEnabled),
    formationDeadline: project.formationDeadline,
    noticeWindowHours: project.noticeWindowHours ?? 24,
    status: project.status,
    publishedAt: project.publishedAt,
    noticeStartedAt: project.noticeStartedAt,
    noticeEndsAt: project.noticeEndsAt,
    finalizedAt: project.finalizedAt,
    createdAt: project.createdAt,
    ...extra,
  };
}

function serializeTeam(team, studentById, { includeCode = false, pendingRequests = [] } = {}) {
  const members = (team.members || []).map((m) => {
    const sid = idOf(m.studentId);
    const stu = studentById.get(sid);
    return {
      studentId: sid,
      fullName: stu?.fullName || 'Student',
      universityId: stu?.studentId || '',
      major: stu?.major || '',
      joinedAt: m.joinedAt,
      addedBy: m.addedBy,
      isLeader: sid === idOf(team.leaderId),
    };
  });
  const leader = studentById.get(idOf(team.leaderId));
  return {
    id: idOf(team._id),
    name: team.name,
    visibility: team.visibility,
    leaderId: idOf(team.leaderId),
    leaderName: leader?.fullName || members.find((m) => m.isLeader)?.fullName || 'Team Leader',
    memberCount: members.length,
    members,
    status: team.status,
    acceptedUnderMin: Boolean(team.acceptedUnderMin),
    origin: team.origin,
    resolutionSummary: team.resolutionSummary || null,
    createdAt: team.createdAt,
    ...(includeCode ? { joinCode: team.joinCode || null } : {}),
    ...(pendingRequests.length ? { pendingRequests } : { pendingRequests: [] }),
  };
}

function hydratePlan(plan, studentById) {
  if (!plan) return null;
  const studentInfo = (sid) => {
    const s = studentById.get(String(sid));
    return s
      ? { id: idOf(s._id), fullName: s.fullName, studentId: s.studentId, major: s.major || '' }
      : { id: String(sid), fullName: 'Student', studentId: '', major: '' };
  };
  return {
    ...plan,
    teams: (plan.teams || []).map((t) => ({
      ...t,
      leader: t.leaderId ? studentInfo(t.leaderId) : null,
      members: (t.memberIds || []).map(studentInfo),
      originalMembers: (t.originalMemberIds || []).map(studentInfo),
    })),
    unassignedStudents: (plan.unassignedStudentIds || []).map(studentInfo),
    memberMoves: (plan.memberMoves || []).map((mv) => ({
      ...mv,
      student: studentInfo(mv.studentId),
    })),
  };
}

function validateProjectPayload(body, { isUpdate = false, largestExistingTeam = 0 } = {}) {
  const fieldErrors = {};
  const title = body.title !== undefined ? String(body.title).trim().replace(/\s+/g, ' ') : undefined;
  const description = body.description !== undefined ? String(body.description).trim() : undefined;
  const minTeamSize = body.minTeamSize !== undefined ? Number(body.minTeamSize) : undefined;
  const maxTeamSize = body.maxTeamSize !== undefined ? Number(body.maxTeamSize) : undefined;
  const noticeWindowHours = body.noticeWindowHours !== undefined ? Number(body.noticeWindowHours) : undefined;
  const formationDeadline = body.formationDeadline !== undefined ? new Date(body.formationDeadline) : undefined;

  if (!isUpdate || title !== undefined) {
    if (!title || title.length < 3 || title.length > 140) {
      fieldErrors.title = 'Project title must be between 3 and 140 characters.';
    }
  }
  if (description !== undefined && description.length > 2000) {
    fieldErrors.description = 'Description cannot exceed 2000 characters.';
  }
  if (!isUpdate || minTeamSize !== undefined) {
    if (!Number.isInteger(minTeamSize) || minTeamSize < 1 || minTeamSize > 20) {
      fieldErrors.minTeamSize = 'Minimum team size must be a whole number between 1 and 20.';
    }
  }
  if (!isUpdate || maxTeamSize !== undefined) {
    if (!Number.isInteger(maxTeamSize) || maxTeamSize < 1 || maxTeamSize > 20) {
      fieldErrors.maxTeamSize = 'Maximum team size must be a whole number between 1 and 20.';
    }
  }
  if (minTeamSize !== undefined && maxTeamSize !== undefined && maxTeamSize < minTeamSize) {
    fieldErrors.maxTeamSize = 'Maximum team size must be at least the minimum team size.';
  }
  if (maxTeamSize !== undefined && largestExistingTeam > 0 && maxTeamSize < largestExistingTeam) {
    fieldErrors.maxTeamSize = `Cannot lower maximum team size below ${largestExistingTeam} (largest existing team).`;
  }
  if (noticeWindowHours !== undefined && (!Number.isInteger(noticeWindowHours) || noticeWindowHours < 1 || noticeWindowHours > 168)) {
    fieldErrors.noticeWindowHours = 'Notice period must be between 1 and 168 hours.';
  }
  if (!isUpdate || formationDeadline !== undefined) {
    if (!formationDeadline || Number.isNaN(formationDeadline.getTime())) {
      fieldErrors.formationDeadline = 'Choose a valid team formation deadline.';
    } else if (!isUpdate && formationDeadline.getTime() <= Date.now()) {
      fieldErrors.formationDeadline = 'Team formation deadline must be in the future.';
    }
  }

  if (Object.keys(fieldErrors).length) {
    throw httpError(400, Object.values(fieldErrors)[0], { fieldErrors });
  }
  return {
    ...(title !== undefined ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(minTeamSize !== undefined ? { minTeamSize } : {}),
    ...(maxTeamSize !== undefined ? { maxTeamSize } : {}),
    ...(body.autofillEnabled !== undefined ? { autofillEnabled: Boolean(body.autofillEnabled) } : {}),
    ...(formationDeadline !== undefined ? { formationDeadline } : {}),
    ...(noticeWindowHours !== undefined ? { noticeWindowHours } : {}),
  };
}

// ------------------------------------------------------------------ Endpoints

exports.listOfferingsForSetup = handle(async (req, res) => {
  await loadActiveActor(req);
  const [offerings, existingProjects] = await Promise.all([
    CourseOffering.find({ publicationStatus: 'Published' })
      .populate('courseId', 'code name majors creditHours isActive')
      .populate('termId', 'academicYear season termStartDate')
      .sort({ createdAt: -1 })
      .lean(),
    CourseProject.find({}).select('offeringId').lean(),
  ]);
  const taken = new Set(existingProjects.map((p) => idOf(p.offeringId)));
  const available = [];
  for (const off of offerings) {
    if (!off.courseId || off.courseId.isActive === false || !off.termId) continue;
    if (taken.has(idOf(off._id))) continue;
    const enrolled = await getEnrolledStudentsForOffering(off._id);
    available.push({
      offeringId: idOf(off._id),
      course: { id: idOf(off.courseId._id), code: off.courseId.code, name: off.courseId.name },
      term: { id: idOf(off.termId._id), academicYear: off.termId.academicYear, season: off.termId.season },
      enrolledCount: enrolled.length,
    });
  }
  available.sort((a, b) => a.course.code.localeCompare(b.course.code));
  res.json({ offerings: available });
});

exports.listProjects = handle(async (req, res) => {
  const { user, student } = await loadActiveActor(req);
  const filter = {};
  if (req.query.status && ['Draft', 'Open', 'Notice', 'Finalized'].includes(req.query.status)) {
    filter.status = req.query.status;
  }

  if (user.role === 'Student') {
    const enrolledOfferings = await getEnrolledOfferingIdsForStudent(student._id);
    if (!enrolledOfferings.size) return res.json({ projects: [] });
    filter.offeringId = { $in: [...enrolledOfferings] };
    filter.status = filter.status && filter.status !== 'Draft' ? filter.status : { $ne: 'Draft' };
  }

  let projects = await CourseProject.find(filter)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season')
    .sort({ formationDeadline: 1, createdAt: -1 });

  // Sync any overdue deadlines lazily before rendering the list.
  const synced = [];
  for (const project of projects) {
    synced.push(await syncProjectLifecycle(project));
  }
  projects = synced.filter(Boolean);

  const projectIds = projects.map((p) => p._id);
  const [teams, pendingReqs] = await Promise.all([
    ProjectTeam.find({ projectId: { $in: projectIds }, status: 'Active' }).lean(),
    student
      ? ProjectJoinRequest.find({ projectId: { $in: projectIds }, studentId: student._id, status: 'Pending' }).lean()
      : Promise.resolve([]),
  ]);

  const teamsByProject = new Map();
  for (const t of teams) {
    const pid = idOf(t.projectId);
    if (!teamsByProject.has(pid)) teamsByProject.set(pid, []);
    teamsByProject.get(pid).push(t);
  }
  const reqByProject = new Map(pendingReqs.map((r) => [idOf(r.projectId), r]));

  const items = [];
  for (const project of projects) {
    const pid = idOf(project._id);
    const pTeams = teamsByProject.get(pid) || [];
    const enrolled = await getEnrolledStudentsForOffering(project.offeringId);

    // Advisors only see projects that contain at least one of their assigned students.
    if (user.role === 'Advisor') {
      const hasAssigned = enrolled.some((s) => idOf(s.assignedAdvisor) === idOf(user._id));
      if (!hasAssigned) continue;
    }

    const totalTeamsCount = pTeams.length;
    const publicTeamsCount = pTeams.filter((t) => t.visibility === 'Public').length;
    const privateTeamsCount = totalTeamsCount - publicTeamsCount;
    const groupedStudentsCount = pTeams.reduce((sum, t) => sum + (t.members?.length || 0), 0);

    let myState = null;
    if (student) {
      const sid = idOf(student._id);
      const myTeam = pTeams.find((t) => (t.members || []).some((m) => idOf(m.studentId) === sid)) || null;
      const optedIn = (project.autofillOptIns || []).some((o) => idOf(o.studentId) === sid);
      const pending = reqByProject.get(pid) || null;
      const noticeFate = project.status === 'Notice' ? buildNoticeStatusForStudent(project.proposedPlan, sid) : null;
      myState = {
        inTeam: Boolean(myTeam),
        teamId: myTeam ? idOf(myTeam._id) : null,
        teamName: myTeam?.name || null,
        isLeader: myTeam ? idOf(myTeam.leaderId) === sid : false,
        autofillOptedIn: optedIn,
        hasPendingPrivateRequest: Boolean(pending),
        noticeFate,
      };
    }

    items.push(
      serializeProjectSummary(project, {
        stats: {
          totalTeamsCount,
          publicTeamsCount,
          privateTeamsCount,
          enrolledStudentsCount: enrolled.length,
          groupedStudentsCount,
          autofillOptInCount: (project.autofillOptIns || []).length,
          warningsCount: project.status === 'Notice' ? (project.proposedPlan?.warnings?.length || 0) : 0,
        },
        myState,
      })
    );
  }

  res.json({ projects: items });
});

exports.createProject = handle(async (req, res) => {
  const { user } = await loadActiveActor(req);
  if (!mongoose.isValidObjectId(req.body?.offeringId)) {
    throw httpError(400, 'Choose a published course offering.', { fieldErrors: { offeringId: 'Choose a published course offering.' } });
  }
  const offering = await CourseOffering.findById(req.body.offeringId)
    .populate('courseId', 'code name isActive')
    .populate('termId', 'academicYear season');
  if (!offering || offering.publicationStatus !== 'Published' || !offering.courseId || offering.courseId.isActive === false) {
    throw httpError(404, 'Published course offering not found.');
  }
  const existing = await CourseProject.exists({ offeringId: offering._id });
  if (existing) throw httpError(409, 'A group project matchmaking already exists for this course offering.');

  const input = validateProjectPayload(req.body, { isUpdate: false });
  const publishNow = Boolean(req.body?.publishNow);
  const now = new Date();

  const project = await CourseProject.create({
    offeringId: offering._id,
    courseId: offering.courseId._id,
    termId: offering.termId._id,
    ...input,
    status: publishNow ? 'Open' : 'Draft',
    publishedAt: publishNow ? now : null,
    createdBy: user._id,
  });

  await recordAudit({
    projectId: project._id,
    actor: user,
    action: publishNow ? 'project.created_and_published' : 'project.created',
    summary: `${publishNow ? 'Created and published' : 'Created draft'} project "${project.title}" for ${offering.courseId.code} (size ${project.minTeamSize}–${project.maxTeamSize}, autofill ${project.autofillEnabled ? 'ON' : 'OFF'}).`,
  });

  if (publishNow) {
    const enrolled = await getEnrolledStudentsForOffering(offering._id);
    const userIds = [...(await resolveUserIdsForStudents(enrolled)).values()];
    await notifyMany(userIds, {
      type: 'info',
      title: `Group project matchmaking open: ${offering.courseId.code}`,
      message: `"${project.title}" is open for team formation (${project.minTeamSize}–${project.maxTeamSize} students per team).`,
      link: `/projects/${project._id}`,
    });
  }

  const populated = await CourseProject.findById(project._id)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season');

  res.status(201).json({ project: serializeProjectSummary(populated) });
});

exports.updateProject = handle(async (req, res) => {
  const { user } = await loadActiveActor(req);
  if (!mongoose.isValidObjectId(req.params.projectId)) throw httpError(404, 'Project not found.');
  let project = await CourseProject.findById(req.params.projectId);
  if (!project) throw httpError(404, 'Project not found.');
  project = await syncProjectLifecycle(project);

  if (!['Draft', 'Open'].includes(project.status)) {
    throw httpError(409, `Settings cannot be edited once the project is in ${project.status} status.`);
  }

  const activeTeams = await ProjectTeam.find({ projectId: project._id, status: 'Active' }).select('members').lean();
  const largestExistingTeam = activeTeams.reduce((max, t) => Math.max(max, (t.members || []).length), 0);

  const patch = validateProjectPayload(req.body, { isUpdate: true, largestExistingTeam });
  const nextMin = patch.minTeamSize ?? project.minTeamSize;
  const nextMax = patch.maxTeamSize ?? project.maxTeamSize;
  if (nextMax < nextMin) {
    throw httpError(400, 'Maximum team size must be at least the minimum team size.');
  }

  Object.assign(project, patch);
  if (patch.autofillEnabled === false) {
    project.autofillOptIns = [];
  }
  await project.save();

  await recordAudit({
    projectId: project._id,
    actor: user,
    action: 'project.updated',
    summary: `Updated project settings (size ${project.minTeamSize}–${project.maxTeamSize}, autofill ${project.autofillEnabled ? 'ON' : 'OFF'}).`,
  });

  const populated = await CourseProject.findById(project._id)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season');
  res.json({ project: serializeProjectSummary(populated) });
});

exports.publishProject = handle(async (req, res) => {
  const { user } = await loadActiveActor(req);
  if (!mongoose.isValidObjectId(req.params.projectId)) throw httpError(404, 'Project not found.');
  const project = await CourseProject.findById(req.params.projectId)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season');
  if (!project) throw httpError(404, 'Project not found.');
  if (project.status !== 'Draft') throw httpError(409, 'Only draft projects can be published.');
  if (new Date(project.formationDeadline).getTime() <= Date.now()) {
    throw httpError(400, 'Move the formation deadline into the future before publishing.');
  }

  project.status = 'Open';
  project.publishedAt = new Date();
  await project.save();

  await recordAudit({
    projectId: project._id,
    actor: user,
    action: 'project.published',
    summary: `Published matchmaking for ${project.courseId?.code || 'course'}.`,
  });

  const enrolled = await getEnrolledStudentsForOffering(project.offeringId);
  const userIds = [...(await resolveUserIdsForStudents(enrolled)).values()];
  await notifyMany(userIds, {
    type: 'info',
    title: `Group project matchmaking open: ${project.courseId?.code || ''}`,
    message: `"${project.title}" is now open. Host a team, join a public/private team${project.autofillEnabled ? ', or opt into autofill' : ''}.`,
    link: `/projects/${project._id}`,
  });

  res.json({ project: serializeProjectSummary(project) });
});

async function buildProjectDetailResponse(project, { user, student }) {
  const [enrolledStudents, allTeams, allPendingRequests, auditEvents] = await Promise.all([
    getEnrolledStudentsForOffering(project.offeringId),
    ProjectTeam.find({ projectId: project._id }).select('+joinCode').sort({ createdAt: 1 }).lean(),
    ProjectJoinRequest.find({ projectId: project._id, status: 'Pending' }).sort({ createdAt: 1 }).lean(),
    ProjectMatchmakingAuditEvent.find({ projectId: project._id }).sort({ timestamp: -1 }).limit(100).lean(),
  ]);

  const studentById = new Map(enrolledStudents.map((s) => [idOf(s._id), s]));
  const activeTeams = allTeams.filter((t) => t.status === 'Active');
  const totalTeamsCount = activeTeams.length;
  const publicTeamsCount = activeTeams.filter((t) => t.visibility === 'Public').length;
  const privateTeamsCount = totalTeamsCount - publicTeamsCount;
  const groupedIds = new Set();
  for (const t of activeTeams) {
    for (const m of t.members || []) groupedIds.add(idOf(m.studentId));
  }

  const stats = {
    totalTeamsCount,
    publicTeamsCount,
    privateTeamsCount,
    enrolledStudentsCount: enrolledStudents.length,
    groupedStudentsCount: groupedIds.size,
    unassignedStudentsCount: Math.max(0, enrolledStudents.length - groupedIds.size),
    autofillOptInCount: (project.autofillOptIns || []).length,
    warningsCount: project.status === 'Notice' ? (project.proposedPlan?.warnings?.length || 0) : 0,
  };

  const pendingByTeam = new Map();
  for (const r of allPendingRequests) {
    const tid = idOf(r.teamId);
    if (!pendingByTeam.has(tid)) pendingByTeam.set(tid, []);
    const stu = studentById.get(idOf(r.studentId));
    pendingByTeam.get(tid).push({
      id: idOf(r._id),
      teamId: tid,
      studentId: idOf(r.studentId),
      studentName: stu?.fullName || 'Student',
      universityId: stu?.studentId || '',
      major: stu?.major || '',
      createdAt: r.createdAt,
    });
  }

  const isCoordinator = user.role === 'Coordinator';
  const isStaff = ['Coordinator', 'Administrator', 'Advisor'].includes(user.role);

  if (user.role === 'Student') {
    const sid = idOf(student._id);
    const myTeamDoc = activeTeams.find((t) => (t.members || []).some((m) => idOf(m.studentId) === sid)) || null;
    const isLeader = myTeamDoc ? idOf(myTeamDoc.leaderId) === sid : false;
    const myTeam = myTeamDoc
      ? serializeTeam(myTeamDoc, studentById, {
          includeCode: isLeader && myTeamDoc.visibility === 'Private',
          pendingRequests: isLeader ? (pendingByTeam.get(idOf(myTeamDoc._id)) || []) : [],
        })
      : null;

    // Public teams only — private teams are NEVER listed to non-members, while stats.totalTeamsCount always counts them.
    const publicTeams = activeTeams
      .filter((t) => t.visibility === 'Public')
      .map((t) => serializeTeam(t, studentById));

    const myPendingRequests = allPendingRequests
      .filter((r) => idOf(r.studentId) === sid)
      .map((r) => ({
        id: idOf(r._id),
        teamId: idOf(r.teamId),
        status: r.status,
        createdAt: r.createdAt,
      }));

    const autofillOptedIn = (project.autofillOptIns || []).some((o) => idOf(o.studentId) === sid);

    let myNoticeStatus = null;
    let noticePreviewTeam = null;
    if (project.status === 'Notice' && project.proposedPlan) {
      myNoticeStatus = buildNoticeStatusForStudent(project.proposedPlan, sid);
      const hydrated = hydratePlan(project.proposedPlan, studentById);
      if (myNoticeStatus?.finalTeamId) {
        noticePreviewTeam = hydrated.teams.find((t) => t.id === myNoticeStatus.finalTeamId) || null;
      }
      // If student's original team is breaking up, include where each member of their own team is going.
      if (myTeamDoc && myNoticeStatus?.kind === 'breaking_up') {
        const myOriginalMoves = hydrated.memberMoves.filter((m) => m.fromTeamId === idOf(myTeamDoc._id));
        myNoticeStatus = { ...myNoticeStatus, teamMemberMoves: myOriginalMoves };
      }
    }

    return {
      project: serializeProjectSummary(project, { stats }),
      viewer: {
        role: user.role,
        studentId: sid,
        canManage: false,
        canOverrideNotice: false,
        canFinalize: false,
      },
      myTeam,
      myPendingRequests,
      autofillOptedIn,
      publicTeams,
      myNoticeStatus,
      noticePreviewTeam,
      // Staff-only fields omitted for students.
      allTeams: null,
      unassignedStudents: null,
      proposedPlan: null,
      auditEvents: [],
    };
  }

  // Staff response (Coordinator, Administrator, Advisor)
  const serializedTeams = allTeams.map((t) =>
    serializeTeam(t, studentById, {
      includeCode: false,
      pendingRequests: pendingByTeam.get(idOf(t._id)) || [],
    })
  );
  const unassignedStudents = enrolledStudents
    .filter((s) => !groupedIds.has(idOf(s._id)))
    .map((s) => ({
      ...serializeStudentRef(s),
      autofillOptedIn: (project.autofillOptIns || []).some((o) => idOf(o.studentId) === idOf(s._id)),
    }));

  return {
    project: serializeProjectSummary(project, { stats }),
    viewer: {
      role: user.role,
      studentId: null,
      canManage: isCoordinator,
      canOverrideNotice: isCoordinator && project.status === 'Notice',
      canFinalize: isCoordinator && project.status === 'Notice',
    },
    myTeam: null,
    myPendingRequests: [],
    autofillOptedIn: false,
    publicTeams: serializedTeams.filter((t) => t.status === 'Active' && t.visibility === 'Public'),
    allTeams: serializedTeams,
    enrolledStudents: enrolledStudents.map(serializeStudentRef),
    unassignedStudents,
    proposedPlan: project.status === 'Notice' ? hydratePlan(project.proposedPlan, studentById) : null,
    myNoticeStatus: null,
    noticePreviewTeam: null,
    auditEvents: isStaff
      ? auditEvents.map((e) => ({
          id: idOf(e._id),
          actorName: e.actorName,
          actorRole: e.actorRole,
          action: e.action,
          summary: e.summary,
          timestamp: e.timestamp,
        }))
      : [],
  };
}

exports.getProjectDetail = handle(async (req, res) => {
  const { user, student } = await loadActiveActor(req);
  if (!mongoose.isValidObjectId(req.params.projectId)) throw httpError(404, 'Project not found.');
  let project = await CourseProject.findById(req.params.projectId)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season');
  if (!project) throw httpError(404, 'Project not found.');

  project = await syncProjectLifecycle(project);

  if (user.role === 'Student') {
    if (project.status === 'Draft') throw httpError(404, 'Project not found.');
    const enrolled = await isStudentEnrolledInOffering(student._id, project.offeringId);
    if (!enrolled) throw httpError(403, 'You are not enrolled in this course offering.');
  } else if (user.role === 'Advisor') {
    const enrolled = await getEnrolledStudentsForOffering(project.offeringId);
    const hasAssigned = enrolled.some((s) => idOf(s.assignedAdvisor) === idOf(user._id));
    if (!hasAssigned) throw httpError(403, 'None of your assigned students are enrolled in this course offering.');
  }

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.json(payload);
});

exports.startNoticeEarly = handle(async (req, res) => {
  const { user } = await loadActiveActor(req);
  if (!mongoose.isValidObjectId(req.params.projectId)) throw httpError(404, 'Project not found.');
  const project = await CourseProject.findById(req.params.projectId);
  if (!project) throw httpError(404, 'Project not found.');
  if (project.status !== 'Open') throw httpError(409, 'Only Open projects can enter the 1-day notice period.');

  const updated = await enterNoticePhase(project._id, { now: new Date(), actor: user, manual: true });
  const populated = await CourseProject.findById(updated._id)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season');
  const payload = await buildProjectDetailResponse(populated, { user, student: null });
  res.json(payload);
});

exports.overrideNoticePlan = handle(async (req, res) => {
  const { user } = await loadActiveActor(req);
  if (!mongoose.isValidObjectId(req.params.projectId)) throw httpError(404, 'Project not found.');
  let project = await CourseProject.findById(req.params.projectId)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season');
  if (!project) throw httpError(404, 'Project not found.');
  project = await syncProjectLifecycle(project);

  if (project.status !== 'Notice') {
    throw httpError(409, 'Manual notice overrides are only available during the 1-day notice period.');
  }

  const [teams, enrolledStudents] = await Promise.all([
    ProjectTeam.find({ projectId: project._id, status: 'Active' }).lean(),
    getEnrolledStudentsForOffering(project.offeringId),
  ]);

  const { plan, summary } = applyCoordinatorOverride({
    project,
    teams,
    enrolledStudents,
    autofillOptIns: project.autofillOptIns || [],
    command: req.body || {},
    actorId: user._id,
  });

  project.proposedPlan = plan;
  project.markModified('proposedPlan');
  await project.save();

  await recordAudit({
    projectId: project._id,
    actor: user,
    action: 'plan.override',
    summary,
    metadata: { overrideAction: req.body?.action },
  });

  const payload = await buildProjectDetailResponse(project, { user, student: null });
  res.json({ ...payload, message: summary });
});

exports.finalizeNow = handle(async (req, res) => {
  const { user } = await loadActiveActor(req);
  if (!mongoose.isValidObjectId(req.params.projectId)) throw httpError(404, 'Project not found.');
  let project = await CourseProject.findById(req.params.projectId);
  if (!project) throw httpError(404, 'Project not found.');
  project = await syncProjectLifecycle(project);

  if (project.status !== 'Notice') {
    throw httpError(409, 'Only projects in the 1-day notice period can be finalized.');
  }

  const finalized = await finalizeProject(project._id, { now: new Date(), actor: user, manual: true });
  const populated = await CourseProject.findById(finalized._id)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season');
  const payload = await buildProjectDetailResponse(populated, { user, student: null });
  res.json(payload);
});

exports.buildProjectDetailResponse = buildProjectDetailResponse;
exports.loadActiveActor = loadActiveActor;
exports.httpError = httpError;
exports.handle = handle;
