const express = require('express');
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const reports = require('../controllers/internshipReportController');

/** Progress reports, peer shares and comments (spec §7, FR-06, FR-07). */
const router = express.Router();
const anyRole = [authenticate, requireRole('Student', 'Advisor', 'Coordinator', 'Administrator')];
const student = [authenticate, requireRole('Student')];

router.get('/shared-with-me', ...student, reports.listSharedWithMe);
router.get('/share-peers', ...student, reports.listSharePeers);
router.get('/:reportId', ...anyRole, reports.getReport);
router.patch('/:reportId', ...student, reports.updateReport);
router.delete('/:reportId', ...student, reports.deleteReport);
router.post('/:reportId/submit', ...student, reports.submitReport);
router.post('/:reportId/review', authenticate, requireRole('Advisor'), reports.reviewReport);
router.post('/:reportId/share', ...student, reports.shareReport);
router.post('/:reportId/shares/:shareId/revoke', ...student, reports.revokeShare);
router.post('/:reportId/comments', authenticate, requireRole('Student', 'Advisor'), reports.addComment);

module.exports = router;
