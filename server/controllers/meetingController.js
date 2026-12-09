const User = require('../models/User');
const meetings = require('../services/advisingMeetingService');

// Re-read the account: a deactivated user or a changed role must not keep
// meeting access until their JWT expires.
exports.activeAccount = (...roles) => async (req, res, next) => {
  try {
    const account = await User.findById(req.user.userId).select('fullName email role isActive');
    if (!account || !account.isActive || !roles.includes(account.role)) {
      return res.status(403).json({ message: `Meetings are restricted to: ${roles.join(', ')}.` });
    }
    req.account = account;
    next();
  } catch {
    res.status(500).json({ message: 'Could not verify your account. Try again.' });
  }
};

const handle = (action) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    res.status(req.method === 'POST' && req.path === '/' ? 201 : 200).json(await action(req));
  } catch (error) {
    if (!error.status) console.error('[meetings]', error);
    res.status(error.status || 500).json({
      message: error.status ? error.message : 'The meeting could not be saved. Try again.',
    });
  }
};

exports.list = handle((req) => meetings.listMeetings(req.account));
exports.students = handle((req) => meetings.listStudents(req.account));
exports.create = handle((req) => meetings.createMeeting(req.account, req.body));
exports.cancel = handle((req) => meetings.cancelMeeting(req.account, req.params.id));
