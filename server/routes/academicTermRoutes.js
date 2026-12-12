const express = require('express');
const router = express.Router();
const academicTermController = require('../controllers/academicTermController');
const { authenticate, requireRole } = require('../middleware/authMiddleware');

// Advisors read terms too: Course Slot Availability (Req 75) starts from the term list.
const staffReadOnly = [authenticate, requireRole('Advisor', 'Coordinator', 'Administrator')];
const administratorOnly = [authenticate, requireRole('Administrator')];

router.get('/', ...staffReadOnly, academicTermController.listTerms);
router.post('/', ...administratorOnly, academicTermController.createTerm);
router.patch('/:id', ...administratorOnly, academicTermController.updateTerm);

module.exports = router;
