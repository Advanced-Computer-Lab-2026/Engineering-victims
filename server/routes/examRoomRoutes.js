const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/examPeriodController');

const staffRead = [authenticate, requireRole('Coordinator', 'Administrator')];
const managers = [authenticate, requireRole('Coordinator', 'Administrator')];

router.get('/', ...staffRead, ctrl.listRooms);
router.post('/', ...managers, ctrl.createRoom);
router.patch('/:id', ...managers, ctrl.updateRoom);

module.exports = router;
