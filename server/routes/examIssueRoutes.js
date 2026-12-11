const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/examCommunityController');

router.get('/mine', authenticate, requireRole('Student'), ctrl.listMyIssues);
router.post('/', authenticate, requireRole('Student'), ctrl.createIssue);
router.get('/', authenticate, requireRole('Coordinator', 'Administrator'), ctrl.listAllIssues);
router.patch('/:id', authenticate, requireRole('Coordinator'), ctrl.updateIssueStatus);

module.exports = router;
