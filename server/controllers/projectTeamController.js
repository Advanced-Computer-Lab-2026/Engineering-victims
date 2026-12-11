const mongoose = require('mongoose');
const CourseProject = require('../models/CourseProject');
const ProjectTeam = require('../models/ProjectTeam');
const ProjectJoinRequest = require('../models/ProjectJoinRequest');
const Student = require('../models/Student');
const { notifyByEmail } = require('../services/notificationService');
const { idOf, isStudentEnrolledInOffering } = require('../services/projectEnrollmentService');
const { recordAudit, generateJoinCode, syncProjectLifecycle } = require('../services/projectLifecycleService');
const {
  buildProjectDetailResponse,
  loadActiveActor,
  httpError,
  handle,
} = require('./projectMatchmakingController');

async function loadOpenProjectForStudent(req) {
  const { user, student } = await loadActiveActor(req);
  if (!mongoose.isValidObjectId(req.params.projectId)) throw httpError(404, 'Project not found.');
  let project = await CourseProject.findById(req.params.projectId)
    .populate('courseId', 'code name majors')
    .populate('termId', 'academicYear season');
  if (!project || project.status === 'Draft') throw httpError(404, 'Project not found.');
  project = await syncProjectLifecycle(project);

  const enrolled = await isStudentEnrolledInOffering(student._id, project.offeringId);
  if (!enrolled) throw httpError(403, 'You are not enrolled in this course offering.');
  if (project.status !== 'Open') {
    throw httpError(409, 'The team formation deadline has passed; team membership is now locked.');
  }
  return { user, student, project };
}

async function assertNotInAnyTeam(projectId, studentId) {
  const existing = await ProjectTeam.findOne({
    projectId,
    status: 'Active',
    'members.studentId': studentId,
  }).lean();
  if (existing) throw httpError(409, `You are already a member of "${existing.name}". Leave it first.`);
}

async function clearStudentPendingAndAutofill(project, studentId) {
  await Promise.all([
    CourseProject.updateOne(
      { _id: project._id },
      { $pull: { autofillOptIns: { studentId } } }
    ),
    ProjectJoinRequest.updateMany(
      { projectId: project._id, studentId, status: 'Pending' },
      { $set: { status: 'Cancelled', reviewedAt: new Date(), note: 'Student joined another team.' } }
    ),
  ]);
  project.autofillOptIns = (project.autofillOptIns || []).filter((o) => idOf(o.studentId) !== idOf(studentId));
}

async function generateUniqueJoinCode(projectId) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = generateJoinCode();
    const exists = await ProjectTeam.exists({ projectId, status: 'Active', joinCode: code });
    if (!exists) return code;
  }
  return generateJoinCode();
}

/**
 * Option 2: Host a new team (Public or Private).
 * Creator automatically becomes Team Leader and member #1.
 */
exports.createTeam = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  await assertNotInAnyTeam(project._id, student._id);

  const name = String(req.body?.name || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) {
    throw httpError(400, 'Team name must be between 2 and 80 characters.', {
      fieldErrors: { name: 'Team name must be between 2 and 80 characters.' },
    });
  }
  const visibility = req.body?.visibility === 'Private' ? 'Private' : 'Public';
  const duplicate = await ProjectTeam.exists({
    projectId: project._id,
    status: 'Active',
    normalizedName: name.toLowerCase(),
  });
  if (duplicate) {
    throw httpError(409, 'Another team in this project already uses that name.', {
      fieldErrors: { name: 'Choose a different team name.' },
    });
  }

  const joinCode = visibility === 'Private' ? await generateUniqueJoinCode(project._id) : null;
  const team = await ProjectTeam.create({
    projectId: project._id,
    name,
    visibility,
    joinCode,
    leaderId: student._id,
    members: [{ studentId: student._id, joinedAt: new Date(), addedBy: 'creator' }],
    status: 'Active',
    origin: 'student',
  });

  await clearStudentPendingAndAutofill(project, student._id);
  await recordAudit({
    projectId: project._id,
    actor: user,
    action: 'team.created',
    summary: `${student.fullName} hosted ${visibility.toLowerCase()} team "${team.name}".`,
    metadata: { teamId: idOf(team._id), visibility },
  });

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.status(201).json(payload);
});

/**
 * Option 1a: Instant join on a Public team (atomically enforces maxTeamSize).
 */
exports.joinPublicTeam = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  if (!mongoose.isValidObjectId(req.params.teamId)) throw httpError(404, 'Team not found.');
  await assertNotInAnyTeam(project._id, student._id);

  const team = await ProjectTeam.findOne({ _id: req.params.teamId, projectId: project._id, status: 'Active' }).lean();
  if (!team || team.visibility !== 'Public') {
    throw httpError(404, 'Public team not found.');
  }

  // Atomic capacity & non-duplicate guard so concurrent joins cannot exceed maxTeamSize.
  const updated = await ProjectTeam.findOneAndUpdate(
    {
      _id: team._id,
      projectId: project._id,
      status: 'Active',
      visibility: 'Public',
      'members.studentId': { $ne: student._id },
      $expr: { $lt: [{ $size: '$members' }, project.maxTeamSize] },
    },
    { $push: { members: { studentId: student._id, joinedAt: new Date(), addedBy: 'join' } } },
    { new: true }
  );
  if (!updated) {
    throw httpError(409, 'This team just filled up or is no longer open to join.');
  }

  await clearStudentPendingAndAutofill(project, student._id);
  await recordAudit({
    projectId: project._id,
    actor: user,
    action: 'team.joined',
    summary: `${student.fullName} joined public team "${updated.name}".`,
    metadata: { teamId: idOf(updated._id) },
  });

  const leader = await Student.findById(updated.leaderId).select('email').lean();
  if (leader?.email) {
    await notifyByEmail(leader.email, {
      type: 'info',
      title: `New member joined ${updated.name}`,
      message: `${student.fullName} (${student.studentId}) joined your team for ${project.courseId?.code || project.title}.`,
      link: `/projects/${project._id}`,
    });
  }

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.json(payload);
});

/**
 * Option 1b: Enter a Private team's join code -> sends a Pending join request
 * to that team's Team Leader for approval.
 */
exports.requestJoinByCode = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  await assertNotInAnyTeam(project._id, student._id);

  const code = String(req.body?.joinCode || '').trim().toUpperCase();
  if (code.length < 4 || code.length > 24) {
    throw httpError(400, 'Enter a valid team code.');
  }

  const team = await ProjectTeam.findOne({
    projectId: project._id,
    status: 'Active',
    visibility: 'Private',
    joinCode: code,
  })
    .select('+joinCode')
    .lean();

  if (!team) {
    throw httpError(404, 'No private team matched that code. Double-check with the team leader.');
  }
  if ((team.members || []).length >= project.maxTeamSize) {
    throw httpError(409, 'That private team is already full.');
  }

  const alreadyPending = await ProjectJoinRequest.exists({
    projectId: project._id,
    teamId: team._id,
    studentId: student._id,
    status: 'Pending',
  });
  if (alreadyPending) {
    throw httpError(409, 'You already have a pending join request for this team.');
  }

  const request = await ProjectJoinRequest.create({
    projectId: project._id,
    teamId: team._id,
    studentId: student._id,
    status: 'Pending',
  });

  await recordAudit({
    projectId: project._id,
    actor: user,
    action: 'join_request.created',
    summary: `${student.fullName} requested to join a private team using its team code.`,
    metadata: { teamId: idOf(team._id), requestId: idOf(request._id) },
  });

  const leader = await Student.findById(team.leaderId).select('email').lean();
  if (leader?.email) {
    await notifyByEmail(leader.email, {
      type: 'approval',
      title: `Private team join request: ${team.name}`,
      message: `${student.fullName} (${student.studentId}) entered your team code and requested to join "${team.name}".`,
      link: `/projects/${project._id}`,
    });
  }

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.status(201).json({
    ...payload,
    message: 'Join request sent to the team leader for approval.',
  });
});

/**
 * Team Leader approves or rejects a private join request.
 */
exports.decideJoinRequest = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  if (!mongoose.isValidObjectId(req.params.requestId)) throw httpError(404, 'Join request not found.');
  const decision = req.body?.decision;
  if (!['Approved', 'Rejected'].includes(decision)) {
    throw httpError(400, 'Choose Approved or Rejected.');
  }

  const joinReq = await ProjectJoinRequest.findOne({
    _id: req.params.requestId,
    projectId: project._id,
    status: 'Pending',
  });
  if (!joinReq) throw httpError(404, 'Pending join request not found.');

  const team = await ProjectTeam.findOne({
    _id: joinReq.teamId,
    projectId: project._id,
    status: 'Active',
  });
  if (!team) throw httpError(404, 'Team not found.');
  if (idOf(team.leaderId) !== idOf(student._id)) {
    throw httpError(403, 'Only the team leader can approve or reject join requests.');
  }

  const requester = await Student.findById(joinReq.studentId).select('fullName studentId email isActive').lean();
  if (!requester || requester.isActive === false) {
    joinReq.status = 'Cancelled';
    joinReq.reviewedBy = user._id;
    joinReq.reviewedAt = new Date();
    await joinReq.save();
    throw httpError(409, 'This student is no longer active.');
  }

  if (decision === 'Approved') {
    const alreadyInTeam = await ProjectTeam.exists({
      projectId: project._id,
      status: 'Active',
      'members.studentId': joinReq.studentId,
    });
    if (alreadyInTeam) {
      joinReq.status = 'Cancelled';
      joinReq.reviewedBy = user._id;
      joinReq.reviewedAt = new Date();
      joinReq.note = 'Student already joined another team.';
      await joinReq.save();
      throw httpError(409, `${requester.fullName} has already joined another team.`);
    }

    const updated = await ProjectTeam.findOneAndUpdate(
      {
        _id: team._id,
        status: 'Active',
        'members.studentId': { $ne: joinReq.studentId },
        $expr: { $lt: [{ $size: '$members' }, project.maxTeamSize] },
      },
      { $push: { members: { studentId: joinReq.studentId, joinedAt: new Date(), addedBy: 'code_approval' } } },
      { new: true }
    );
    if (!updated) throw httpError(409, 'Your team is already at maximum capacity.');

    joinReq.status = 'Approved';
    joinReq.reviewedBy = user._id;
    joinReq.reviewedAt = new Date();
    await joinReq.save();

    await clearStudentPendingAndAutofill(project, joinReq.studentId);
    await recordAudit({
      projectId: project._id,
      actor: user,
      action: 'join_request.approved',
      summary: `${student.fullName} approved ${requester.fullName} to join "${team.name}".`,
      metadata: { teamId: idOf(team._id), requesterId: idOf(joinReq.studentId) },
    });

    if (requester.email) {
      await notifyByEmail(requester.email, {
        type: 'success',
        title: `Join request approved: ${team.name}`,
        message: `${student.fullName} approved your request to join "${team.name}" for ${project.courseId?.code || project.title}.`,
        link: `/projects/${project._id}`,
      });
    }
  } else {
    joinReq.status = 'Rejected';
    joinReq.reviewedBy = user._id;
    joinReq.reviewedAt = new Date();
    joinReq.note = String(req.body?.note || '').trim().slice(0, 300);
    await joinReq.save();

    await recordAudit({
      projectId: project._id,
      actor: user,
      action: 'join_request.rejected',
      summary: `${student.fullName} declined a join request for "${team.name}".`,
      metadata: { teamId: idOf(team._id), requesterId: idOf(joinReq.studentId) },
    });

    if (requester.email) {
      await notifyByEmail(requester.email, {
        type: 'warning',
        title: `Join request declined (${project.courseId?.code || project.title})`,
        message: 'Your private team join request was declined. You can join another team, host your own, or opt into autofill.',
        link: `/projects/${project._id}`,
      });
    }
  }

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.json(payload);
});

/**
 * Student withdraws their own pending private join request.
 */
exports.withdrawJoinRequest = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  if (!mongoose.isValidObjectId(req.params.requestId)) throw httpError(404, 'Join request not found.');
  const updated = await ProjectJoinRequest.findOneAndUpdate(
    { _id: req.params.requestId, projectId: project._id, studentId: student._id, status: 'Pending' },
    { $set: { status: 'Withdrawn', reviewedAt: new Date() } },
    { new: true }
  );
  if (!updated) throw httpError(404, 'Pending join request not found.');

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.json(payload);
});

/**
 * Team Leader updates team name, visibility (Public <-> Private), or regenerates join code.
 */
exports.updateTeam = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  if (!mongoose.isValidObjectId(req.params.teamId)) throw httpError(404, 'Team not found.');
  const team = await ProjectTeam.findOne({ _id: req.params.teamId, projectId: project._id, status: 'Active' }).select('+joinCode');
  if (!team) throw httpError(404, 'Team not found.');
  if (idOf(team.leaderId) !== idOf(student._id)) {
    throw httpError(403, 'Only the team leader can update team settings.');
  }

  if (req.body?.name !== undefined) {
    const name = String(req.body.name).trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 80) throw httpError(400, 'Team name must be between 2 and 80 characters.');
    const clash = await ProjectTeam.exists({
      _id: { $ne: team._id },
      projectId: project._id,
      status: 'Active',
      normalizedName: name.toLowerCase(),
    });
    if (clash) throw httpError(409, 'Another team in this project already uses that name.');
    team.name = name;
  }

  if (req.body?.visibility && ['Public', 'Private'].includes(req.body.visibility)) {
    team.visibility = req.body.visibility;
    if (team.visibility === 'Private' && !team.joinCode) {
      team.joinCode = await generateUniqueJoinCode(project._id);
    } else if (team.visibility === 'Public') {
      team.joinCode = null;
      await ProjectJoinRequest.updateMany(
        { teamId: team._id, status: 'Pending' },
        { $set: { status: 'Cancelled', reviewedAt: new Date(), note: 'Team switched to Public.' } }
      );
    }
  }

  if (req.body?.regenerateCode && team.visibility === 'Private') {
    team.joinCode = await generateUniqueJoinCode(project._id);
  }

  await team.save();
  await recordAudit({
    projectId: project._id,
    actor: user,
    action: 'team.updated',
    summary: `${student.fullName} updated team "${team.name}" (${team.visibility}).`,
    metadata: { teamId: idOf(team._id) },
  });

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.json(payload);
});

/**
 * Member leaves their team (before deadline). If leader leaves, oldest remaining
 * member becomes leader; if last member leaves, team is dissolved.
 */
exports.leaveTeam = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  if (!mongoose.isValidObjectId(req.params.teamId)) throw httpError(404, 'Team not found.');
  const team = await ProjectTeam.findOne({
    _id: req.params.teamId,
    projectId: project._id,
    status: 'Active',
    'members.studentId': student._id,
  });
  if (!team) throw httpError(404, 'You are not a member of this team.');

  const sid = idOf(student._id);
  team.members = team.members.filter((m) => idOf(m.studentId) !== sid);
  if (team.members.length === 0) {
    team.status = 'Dissolved';
    team.joinCode = null;
    await ProjectJoinRequest.updateMany(
      { teamId: team._id, status: 'Pending' },
      { $set: { status: 'Cancelled', reviewedAt: new Date(), note: 'Team dissolved.' } }
    );
  } else if (idOf(team.leaderId) === sid) {
    team.leaderId = team.members[0].studentId;
  }
  await team.save();

  await recordAudit({
    projectId: project._id,
    actor: user,
    action: team.status === 'Dissolved' ? 'team.dissolved' : 'team.left',
    summary: team.status === 'Dissolved'
      ? `${student.fullName} left and dissolved empty team "${team.name}".`
      : `${student.fullName} left team "${team.name}".`,
    metadata: { teamId: idOf(team._id) },
  });

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.json(payload);
});

/**
 * Team Leader removes a member from their team before the deadline.
 */
exports.removeMember = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  if (!mongoose.isValidObjectId(req.params.teamId)) throw httpError(404, 'Team not found.');
  const targetStudentId = String(req.body?.studentId || '');
  if (!mongoose.isValidObjectId(targetStudentId)) throw httpError(400, 'Choose a valid member to remove.');

  const team = await ProjectTeam.findOne({ _id: req.params.teamId, projectId: project._id, status: 'Active' });
  if (!team) throw httpError(404, 'Team not found.');
  if (idOf(team.leaderId) !== idOf(student._id)) {
    throw httpError(403, 'Only the team leader can remove members.');
  }
  if (targetStudentId === idOf(student._id)) {
    throw httpError(400, 'Use Leave team to remove yourself.');
  }
  const hasMember = team.members.some((m) => idOf(m.studentId) === targetStudentId);
  if (!hasMember) throw httpError(404, 'That student is not in your team.');

  team.members = team.members.filter((m) => idOf(m.studentId) !== targetStudentId);
  await team.save();

  const removed = await Student.findById(targetStudentId).select('fullName email').lean();
  await recordAudit({
    projectId: project._id,
    actor: user,
    action: 'team.member_removed',
    summary: `${student.fullName} removed ${removed?.fullName || 'a member'} from "${team.name}".`,
    metadata: { teamId: idOf(team._id), removedStudentId: targetStudentId },
  });

  if (removed?.email) {
    await notifyByEmail(removed.email, {
      type: 'warning',
      title: `Removed from ${team.name}`,
      message: `You were removed from "${team.name}" for ${project.courseId?.code || project.title}. Join another team, host your own${project.autofillEnabled ? ', or opt into autofill' : ''}.`,
      link: `/projects/${project._id}`,
    });
  }

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.json(payload);
});

/**
 * Option 3: Toggle explicit Autofill opt-in (only available when project.autofillEnabled is true).
 */
exports.toggleAutofillOptIn = handle(async (req, res) => {
  const { user, student, project } = await loadOpenProjectForStudent(req);
  if (!project.autofillEnabled) {
    throw httpError(409, 'Autofill is turned off for this project.');
  }
  const optIn = Boolean(req.body?.optIn);
  if (optIn) {
    await assertNotInAnyTeam(project._id, student._id);
    const already = (project.autofillOptIns || []).some((o) => idOf(o.studentId) === idOf(student._id));
    if (!already) {
      project.autofillOptIns.push({ studentId: student._id, optedInAt: new Date() });
      await project.save();
    }
  } else {
    project.autofillOptIns = (project.autofillOptIns || []).filter((o) => idOf(o.studentId) !== idOf(student._id));
    await project.save();
  }

  await recordAudit({
    projectId: project._id,
    actor: user,
    action: optIn ? 'autofill.opted_in' : 'autofill.opted_out',
    summary: `${student.fullName} ${optIn ? 'opted into' : 'opted out of'} post-deadline autofill.`,
  });

  const payload = await buildProjectDetailResponse(project, { user, student });
  res.json(payload);
});
