const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/examConflictController');

const staffRead = [authenticate, requireRole('Coordinator', 'Administrator')];
const coordinatorOnly = [authenticate, requireRole('Coordinator')];

router.get('/', ...staffRead, ctrl.listChangeRequests);
router.post('/', ...coordinatorOnly, ctrl.createChangeRequest);
router.post('/:id/approve', ...coordinatorOnly, ctrl.approveChangeRequest);
router.post('/:id/reject', ...coordinatorOnly, ctrl.rejectChangeRequest);

module.exports = router;
