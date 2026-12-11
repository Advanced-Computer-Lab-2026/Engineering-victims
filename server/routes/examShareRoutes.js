const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/examCommunityController');

const studentOnly = [authenticate, requireRole('Student')];

router.get('/', ...studentOnly, ctrl.listShares);
router.post('/', ...studentOnly, ctrl.createShare);
router.delete('/:id', ...studentOnly, ctrl.revokeShare);
router.get('/peers/:studentId', ...studentOnly, ctrl.getPeerSharedConflicts);

module.exports = router;
