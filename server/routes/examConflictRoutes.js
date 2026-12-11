const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/examConflictController');

const staffRead = [authenticate, requireRole('Coordinator', 'Administrator')];
const coordinatorOnly = [authenticate, requireRole('Coordinator')];

router.get('/', ...staffRead, ctrl.listConflicts);
router.get('/:id/suggestions', ...staffRead, ctrl.listSuggestions);
router.post('/:id/suggestions', ...coordinatorOnly, ctrl.generateSuggestions);
router.post('/:id/override', ...coordinatorOnly, ctrl.overrideConflict);

module.exports = router;
