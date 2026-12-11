const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/examEventController');

const staffRead = [authenticate, requireRole('Coordinator', 'Administrator')];
const coordinatorOnly = [authenticate, requireRole('Coordinator')];

// Declared before parameterized routes so /my-timetable and /import never clash.
router.get('/my-timetable', authenticate, requireRole('Student'), ctrl.getMyTimetable);
router.post('/import', ...coordinatorOnly, ctrl.importExams);
router.get('/', ...staffRead, ctrl.listExams);
router.post('/', ...coordinatorOnly, ctrl.createExam);
router.patch('/:id', ...coordinatorOnly, ctrl.updateExam);
router.delete('/:id', ...coordinatorOnly, ctrl.deleteExam);

module.exports = router;
