const express = require('express');
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const evidence = require('../controllers/internshipEvidenceController');

/** Hour-log actions addressed by the log itself (spec §7). Only the assigned advisor reviews. */
const router = express.Router();
router.post('/review-batch', authenticate, requireRole('Advisor'), evidence.reviewHourLogsBatch);
router.post('/:logId/review', authenticate, requireRole('Advisor'), evidence.reviewHourLog);
router.delete('/:logId', authenticate, requireRole('Student'), evidence.deleteHourLog);

module.exports = router;
