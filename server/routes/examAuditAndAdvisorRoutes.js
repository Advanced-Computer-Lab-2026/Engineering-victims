const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const periodCtrl = require('../controllers/examPeriodController');
const eventCtrl = require('../controllers/examEventController');

router.get('/exam-audit', authenticate, requireRole('Coordinator', 'Administrator'), periodCtrl.listAuditEvents);
router.get('/advisor/exam-overview', authenticate, requireRole('Advisor', 'Coordinator', 'Administrator'), eventCtrl.getAdvisorOverview);
router.get('/advisor/students/:id/exam-status', authenticate, requireRole('Advisor', 'Coordinator', 'Administrator'), eventCtrl.getAdvisorStudentExamStatus);

module.exports = router;
