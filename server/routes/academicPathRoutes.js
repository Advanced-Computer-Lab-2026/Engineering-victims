const express = require('express');
const router = express.Router();
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const academicPathController = require('../controllers/academicPathController');

// AI Academic Path (Sprint 3). Students read their own path through /me only.
router.get('/me', authenticate, requireRole('Student'), academicPathController.getMyAcademicPath);

module.exports = router;
