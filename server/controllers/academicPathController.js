const User = require('../models/User');
const Student = require('../models/Student');
const { loadAcademicPath } = require('../services/academicPathService');
const { adviseOnPath } = require('../services/academicPathAdviceService');
const { askAboutPath, normalizeQuestion } = require('../services/academicPathAskService');

/**
 * Resolve the student's own record from the token, never from a URL parameter.
 * Both Normal and Advising Students can read their own path.
 */
const findOwnStudent = async (req) => {
  const user = await User.findById(req.user.userId).select('email role isActive').lean();
  if (!user) return { status: 404, message: 'User not found' };
  if (user.isActive === false || (user.role && user.role !== 'Student')) {
    return { status: 403, message: 'This account cannot view an academic path.' };
  }

  const student = await Student.findOne({ email: user.email });
  if (!student) return { status: 404, message: 'No student record is linked to this account.' };
  if (student.isActive === false) {
    return { status: 403, message: 'Your student account is inactive.' };
  }
  return { student };
};

exports.getMyAcademicPath = async (req, res) => {
  try {
    const { student, status, message } = await findOwnStudent(req);
    if (!student) return res.status(status).json({ message });

    const path = await loadAcademicPath(student);
    // ?refresh=1 asks Gemini again instead of reusing a recent answer.
    const { advice, ai } = await adviseOnPath({
      path,
      studentKey: String(student._id),
      force: req.query.refresh === '1',
    });

    res.status(200).json({ generatedAt: new Date().toISOString(), ...path, advice, ai });
  } catch (error) {
    console.error('Academic path failed:', error);
    res.status(500).json({ message: 'Could not build your academic path. Try again in a moment.' });
  }
};

/**
 * "Ask about your path": Gemini answers one question from the student's own
 * computed path. Missing key, rate limit and an ungrounded answer all come back
 * as a status the page explains; only a broken request is an error.
 */
exports.askAboutMyPath = async (req, res) => {
  try {
    const { question, error } = normalizeQuestion(req.body?.question);
    if (error) return res.status(400).json({ message: error });

    const { student, status, message } = await findOwnStudent(req);
    if (!student) return res.status(status).json({ message });

    const path = await loadAcademicPath(student);
    const result = await askAboutPath({ path, question, studentKey: String(student._id) });
    if (result.status === 'limited') {
      return res.status(429).json({ message: 'You have asked a lot of questions. Wait a few minutes and try again.' });
    }
    res.status(200).json({ question, ...result });
  } catch (error) {
    console.error('Academic path question failed:', error);
    res.status(500).json({ message: 'Could not answer your question. Try again in a moment.' });
  }
};
