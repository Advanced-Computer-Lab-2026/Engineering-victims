const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/examPeriodController');

const staffRead = [authenticate, requireRole('Coordinator', 'Administrator')];
const coordinatorOnly = [authenticate, requireRole('Coordinator')];
const policyManagers = [authenticate, requireRole('Coordinator', 'Administrator')];

router.get('/meta', ...staffRead, ctrl.getMeta);
router.get('/', ...staffRead, ctrl.listPeriods);
router.post('/', ...coordinatorOnly, ctrl.createPeriod);
router.patch('/:id', ...coordinatorOnly, ctrl.updatePeriod);
router.patch('/:id/policy', ...policyManagers, ctrl.updatePolicy);
router.post('/:id/conflict-scan', ...coordinatorOnly, ctrl.runScan);
router.post('/:id/publish', ...coordinatorOnly, ctrl.publishPeriod);
router.get('/:id/versions', ...staffRead, ctrl.listVersions);

module.exports = router;
