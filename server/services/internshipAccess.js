const mongoose = require('mongoose');
const Internship = require('../models/Internship');
const User = require('../models/User');
const Student = require('../models/Student');
const { httpError } = require('./internshipWorkflow');

/**
 * Who is acting, with the label the audit trail shows. Advising Students are
 * Student accounts; their label says so because the spec treats them as a
 * distinct role for peer feedback.
 */
async function loadActor(req) {
  const user = await User.findById(req.user.userId).select('fullName email role isActive').lean();
  if (!user || user.isActive === false) throw httpError(401, 'Your account is no longer active. Sign in again.');
  let student = null;
  if (user.role === 'Student') {
    student = await Student.findOne({ email: user.email.toLowerCase() }).select('fullName studentId studentType assignedAdvisor isActive email').lean();
  }
  const roleLabel = student?.studentType === 'Advising Student' ? 'Advising Student' : user.role;
  return { ...user, roleLabel, student };
}

/**
 * Loads an internship and works out how the actor relates to it:
 *   owner        – the student who registered it
 *   advisor      – the advisor the Coordinator assigned to it
 *   coordinator  – any Coordinator
 *   admin        – an Administrator (read-only oversight)
 *
 * A student who does not own the record gets a 404 so records of other
 * students are not even confirmed to exist; an unassigned advisor gets a 403.
 */
async function loadInternshipFor(actor, internshipId, allowed = ['owner', 'advisor', 'coordinator', 'admin']) {
  if (!mongoose.isValidObjectId(internshipId)) throw httpError(404, 'Internship not found.');
  const internship = await Internship.findById(internshipId);
  if (!internship) throw httpError(404, 'Internship not found.');

  let access = null;
  if (actor.role === 'Student' && String(internship.studentUser) === String(actor._id)) access = 'owner';
  else if (actor.role === 'Advisor' && internship.advisor && String(internship.advisor) === String(actor._id)) access = 'advisor';
  else if (actor.role === 'Coordinator') access = 'coordinator';
  else if (actor.role === 'Administrator') access = 'admin';

  if (!access) {
    if (actor.role === 'Student') throw httpError(404, 'Internship not found.');
    throw httpError(403, 'You are not the advisor assigned to this internship.');
  }
  if (!allowed.includes(access)) {
    const who = { owner: 'the student who owns this internship', advisor: 'the assigned advisor', coordinator: 'a Coordinator', admin: 'an Administrator' };
    throw httpError(403, `Only ${allowed.map((a) => who[a]).join(' or ')} can do this.`);
  }
  return { internship, access };
}

module.exports = { loadActor, loadInternshipFor };

const GENERIC_FAILURE = 'The internship service could not finish this request. Try again; if it keeps failing, contact the portal team.';

/** Wraps a controller so thrown httpErrors become JSON answers with specific copy. */
const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    const status = err.status || (err.name === 'ValidationError' || err.name === 'CastError' ? 400 : 500);
    if (status >= 500) console.error('[internships]', err);
    const body = { message: status >= 500 ? GENERIC_FAILURE : err.message };
    if (err.fieldErrors) body.fieldErrors = err.fieldErrors;
    if (err.unmet) body.unmet = err.unmet;
    res.status(status).json(body);
  }
};

module.exports.handle = handle;
