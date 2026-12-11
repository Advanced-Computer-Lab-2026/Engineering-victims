const mongoose = require('mongoose');
const ExamPeriod = require('../models/ExamPeriod');
const ExamConflictShare = require('../models/ExamConflictShare');
const ExamIssueReport = require('../models/ExamIssueReport');
const Student = require('../models/Student');
const User = require('../models/User');
const { ISSUE_TYPES, ISSUE_STATUSES } = ExamIssueReport;
const { resolveStudentForUser, idOf } = require('../services/examEnrollmentService');
const { buildPeerSharedConflictStatus } = require('../services/examTimetableService');
const { recordExamAudit } = require('../services/examAuditService');
const { notify, notifyRole } = require('../services/notificationService');

const actorFromReq = async (req) => {
  const user = await User.findById(req.user.userId).select('fullName email role').lean();
  return user || { _id: req.user.userId, fullName: 'User', email: '', role: req.user.role };
};

// ---------------- Peer Conflict Sharing (Advising Students) ----------------

exports.listShares = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('email studentId').lean();
    const student = await resolveStudentForUser(user);
    if (!student) {
      return res.status(404).json({ message: 'No student directory record matches your account.' });
    }

    const now = new Date();
    const [outgoing, incoming, advisingPeers] = await Promise.all([
      ExamConflictShare.find({ studentId: student._id, revokedAt: null })
        .populate('sharedWithStudentId', 'fullName studentId studentType')
        .sort({ createdAt: -1 })
        .lean(),
      student.studentType === 'Advising Student'
        ? ExamConflictShare.find({
            sharedWithStudentId: student._id,
            revokedAt: null,
            $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
          })
            .populate('studentId', 'fullName studentId studentType')
            .sort({ createdAt: -1 })
            .lean()
        : Promise.resolve([]),
      Student.find({
        _id: { $ne: student._id },
        studentType: 'Advising Student',
        isActive: true,
      })
        .select('fullName studentId')
        .sort({ fullName: 1 })
        .lean(),
    ]);

    res.status(200).json({
      studentType: student.studentType,
      outgoingShares: outgoing
        .filter((s) => !s.expiresAt || s.expiresAt > now)
        .map((s) => ({
          id: idOf(s),
          sharedWith: s.sharedWithStudentId
            ? {
                id: idOf(s.sharedWithStudentId),
                fullName: s.sharedWithStudentId.fullName,
                studentId: s.sharedWithStudentId.studentId,
              }
            : null,
          note: s.note,
          expiresAt: s.expiresAt,
          createdAt: s.createdAt,
        })),
      incomingShares: incoming.map((s) => ({
        id: idOf(s),
        owner: s.studentId
          ? {
              id: idOf(s.studentId),
              fullName: s.studentId.fullName,
              studentId: s.studentId.studentId,
            }
          : null,
        note: s.note,
        expiresAt: s.expiresAt,
        createdAt: s.createdAt,
      })),
      peerCandidates: advisingPeers.map((p) => ({
        id: idOf(p),
        fullName: p.fullName,
        studentId: p.studentId,
      })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load conflict shares.', error: err.message });
  }
};

exports.createShare = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('email studentId').lean();
    const owner = await resolveStudentForUser(user);
    if (!owner) return res.status(404).json({ message: 'Student record not found.' });
    if (owner.studentType !== 'Advising Student') {
      return res.status(403).json({
        message: 'Only Advising Students can share conflict status with a peer.',
      });
    }

    const { sharedWithStudentId, note = '', expiresAt = null } = req.body || {};
    if (!mongoose.isValidObjectId(sharedWithStudentId)) {
      return res.status(400).json({ message: 'Select an advising student peer to share with.' });
    }
    if (String(sharedWithStudentId) === idOf(owner)) {
      return res.status(400).json({ message: 'You already have access to your own conflict status.' });
    }

    const peer = await Student.findOne({ _id: sharedWithStudentId, isActive: true }).lean();
    if (!peer) return res.status(404).json({ message: 'Peer student record not found.' });
    if (peer.studentType !== 'Advising Student') {
      return res.status(400).json({ message: 'Only Advising Students can be granted peer conflict visibility.' });
    }

    const peerUser = await User.findOne({ email: peer.email.toLowerCase(), isActive: true }).select('_id').lean();
    if (!peerUser) return res.status(404).json({ message: 'Peer account is not active.' });

    const existing = await ExamConflictShare.findOne({
      studentId: owner._id,
      sharedWithStudentId: peer._id,
      revokedAt: null,
    });
    if (existing) {
      return res.status(409).json({ message: `You are already sharing your conflict status with ${peer.fullName}.` });
    }

    let parsedExpiry = null;
    if (expiresAt) {
      const d = new Date(expiresAt);
      if (Number.isNaN(d.getTime()) || d <= new Date()) {
        return res.status(400).json({ message: 'Expiry date must be in the future.' });
      }
      parsedExpiry = d;
    }

    const share = await ExamConflictShare.create({
      studentId: owner._id,
      sharedWithStudentId: peer._id,
      sharedWithUserId: peerUser._id,
      note: String(note || '').trim(),
      expiresAt: parsedExpiry,
      revokedAt: null,
    });

    await notify(peerUser._id, {
      type: 'info',
      title: 'Exam conflict status shared with you',
      message: `${owner.fullName} (${owner.studentId}) granted you read-only access to follow up on their exam conflict status.`,
      link: '/exam-timetable',
    });

    res.status(201).json({
      share: {
        id: idOf(share),
        sharedWith: { id: idOf(peer), fullName: peer.fullName, studentId: peer.studentId },
        note: share.note,
        expiresAt: share.expiresAt,
        createdAt: share.createdAt,
      },
    });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not create conflict share.' });
  }
};

exports.revokeShare = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('email studentId').lean();
    const owner = await resolveStudentForUser(user);
    if (!owner) return res.status(404).json({ message: 'Student record not found.' });

    const share = await ExamConflictShare.findOne({ _id: req.params.id, studentId: owner._id });
    if (!share) return res.status(404).json({ message: 'Share record not found.' });

    share.revokedAt = new Date();
    await share.save();
    res.status(200).json({ message: 'Peer conflict visibility revoked.' });
  } catch (err) {
    res.status(500).json({ message: 'Could not revoke share.', error: err.message });
  }
};

exports.getPeerSharedConflicts = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('email studentId').lean();
    const viewer = await resolveStudentForUser(user);
    if (!viewer) return res.status(404).json({ message: 'Student record not found.' });

    if (viewer.studentType !== 'Advising Student') {
      return res.status(403).json({
        message: 'Only Advising Students can view opted-in peer conflict statuses.',
      });
    }

    const ownerParam = req.params.studentId;
    if (!mongoose.isValidObjectId(ownerParam)) {
      return res.status(400).json({ message: 'Invalid peer student ID.' });
    }

    const data = await buildPeerSharedConflictStatus({
      ownerStudentId: ownerParam,
      viewerStudent: viewer,
      periodId: req.query.periodId || null,
    });
    res.status(200).json({ ...data, readOnly: true });
  } catch (err) {
    res.status(err.status || 500).json({ message: err.message || 'Could not load shared conflict status.' });
  }
};

// ---------------- FR-12 Issue Reporting ----------------

exports.listMyIssues = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('email studentId').lean();
    const student = await resolveStudentForUser(user);
    if (!student) return res.status(404).json({ message: 'Student record not found.' });

    const issues = await ExamIssueReport.find({ studentId: student._id })
      .populate('periodId', 'name')
      .populate({ path: 'examId', select: 'courseId examDate', populate: { path: 'courseId', select: 'code name' } })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      issueTypes: ISSUE_TYPES,
      issues: issues.map((i) => ({
        id: idOf(i),
        periodName: i.periodId?.name || '',
        courseCode: i.examId?.courseId?.code || '',
        issueType: i.issueType,
        description: i.description,
        status: i.status,
        coordinatorNote: i.coordinatorNote,
        createdAt: i.createdAt,
        handledAt: i.handledAt,
      })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load your reported issues.', error: err.message });
  }
};

exports.createIssue = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select('email studentId fullName role').lean();
    const student = await resolveStudentForUser(user);
    if (!student) return res.status(404).json({ message: 'Student record not found.' });

    const { periodId = null, examId = null, issueType, description } = req.body || {};
    if (!ISSUE_TYPES.includes(issueType)) {
      return res.status(400).json({ message: `Issue type must be one of: ${ISSUE_TYPES.join(', ')}.` });
    }
    if (!description || String(description).trim().length < 5) {
      return res.status(400).json({ message: 'Please describe the issue in at least 5 characters.' });
    }

    let period = null;
    if (periodId && mongoose.isValidObjectId(periodId)) {
      period = await ExamPeriod.findById(periodId).lean();
    } else {
      period = await ExamPeriod.findOne({ status: { $ne: 'Archived' } }).sort({ startDate: -1 }).lean();
    }

    if (period && period.policy?.allowStudentIssueReporting === false) {
      return res.status(403).json({
        message: 'Student exam issue reporting is currently disabled by university policy for this exam period.',
      });
    }

    const issue = await ExamIssueReport.create({
      periodId: period?._id ?? null,
      examId: examId && mongoose.isValidObjectId(examId) ? examId : null,
      studentId: student._id,
      reportedBy: user._id,
      issueType,
      description: String(description).trim(),
      status: 'Open',
    });

    await recordExamAudit({
      periodId: period?._id ?? null,
      examId: issue.examId,
      actor: user,
      action: 'ISSUE_REPORTED',
      details: { studentId: student.studentId, issueType },
    });

    await notifyRole('Coordinator', {
      type: 'warning',
      title: `New exam timetable issue (${issueType})`,
      message: `${student.fullName} (${student.studentId}) reported: "${issue.description.slice(0, 120)}"`,
      link: '/exam-conflicts',
    });

    res.status(201).json({
      issue: {
        id: idOf(issue),
        periodName: period?.name || '',
        issueType: issue.issueType,
        description: issue.description,
        status: issue.status,
        coordinatorNote: issue.coordinatorNote,
        createdAt: issue.createdAt,
      },
    });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not submit issue report.' });
  }
};

exports.listAllIssues = async (req, res) => {
  try {
    const filter = {};
    if (req.query.periodId && mongoose.isValidObjectId(req.query.periodId)) {
      filter.periodId = req.query.periodId;
    }
    if (req.query.status) filter.status = String(req.query.status);

    const issues = await ExamIssueReport.find(filter)
      .populate('studentId', 'fullName studentId studentType major')
      .populate('periodId', 'name')
      .populate({ path: 'examId', select: 'courseId examDate', populate: { path: 'courseId', select: 'code name' } })
      .populate('handledBy', 'fullName')
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({
      issueStatuses: ISSUE_STATUSES,
      issues: issues.map((i) => ({
        id: idOf(i),
        periodId: i.periodId ? idOf(i.periodId) : null,
        periodName: i.periodId?.name || '',
        student: i.studentId
          ? {
              id: idOf(i.studentId),
              fullName: i.studentId.fullName,
              studentId: i.studentId.studentId,
              studentType: i.studentId.studentType,
              major: i.studentId.major,
            }
          : null,
        courseCode: i.examId?.courseId?.code || '',
        issueType: i.issueType,
        description: i.description,
        status: i.status,
        coordinatorNote: i.coordinatorNote,
        handledBy: i.handledBy ? { id: idOf(i.handledBy), fullName: i.handledBy.fullName } : null,
        handledAt: i.handledAt,
        createdAt: i.createdAt,
      })),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not load reported exam issues.', error: err.message });
  }
};

exports.updateIssueStatus = async (req, res) => {
  try {
    const issue = await ExamIssueReport.findById(req.params.id);
    if (!issue) return res.status(404).json({ message: 'Issue report not found.' });

    const { status, coordinatorNote = '' } = req.body || {};
    if (!ISSUE_STATUSES.includes(status)) {
      return res.status(400).json({ message: `Status must be one of: ${ISSUE_STATUSES.join(', ')}.` });
    }

    const actor = await actorFromReq(req);
    issue.status = status;
    issue.coordinatorNote = String(coordinatorNote || '').trim();
    issue.handledBy = actor._id;
    issue.handledAt = new Date();
    await issue.save();

    await recordExamAudit({
      periodId: issue.periodId,
      examId: issue.examId,
      actor,
      action: 'ISSUE_UPDATED',
      details: { issueId: idOf(issue), status, coordinatorNote: issue.coordinatorNote },
    });

    await notify(issue.reportedBy, {
      type: status === 'Resolved' ? 'success' : 'info',
      title: `Exam issue report ${status.toLowerCase()}`,
      message: issue.coordinatorNote
        ? `Coordinator update on your ${issue.issueType} report: ${issue.coordinatorNote}`
        : `Your ${issue.issueType} report is now marked ${status}.`,
      link: '/exam-timetable',
    });

    res.status(200).json({ issue });
  } catch (err) {
    res.status(err.status || 400).json({ message: err.message || 'Could not update issue report.' });
  }
};
