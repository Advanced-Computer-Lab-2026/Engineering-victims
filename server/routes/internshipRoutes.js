const express = require('express');
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/internshipController');
const evidence = require('../controllers/internshipEvidenceController');
const reports = require('../controllers/internshipReportController');

/**
 * Internship Verification System (spec §7). Role checks happen here and again
 * in the controllers, which also check the actor's relationship to the record
 * (owner, assigned advisor) on every action.
 */
const router = express.Router();
const anyRole = [authenticate, requireRole('Student', 'Advisor', 'Coordinator', 'Administrator')];
const student = [authenticate, requireRole('Student')];
const coordinator = [authenticate, requireRole('Coordinator')];
const advisor = [authenticate, requireRole('Advisor')];

// The file itself is the body; the per-policy size limit is enforced in the controller.
const rawFile = express.raw({ type: () => true, limit: '26mb' });

router.get('/', ...anyRole, ctrl.listInternships);
router.post('/', ...student, ctrl.createInternship);
router.get('/policy', ...anyRole, ctrl.getPolicy);
router.put('/policy', authenticate, requireRole('Administrator'), ctrl.updatePolicy);
router.get('/advisors', ...coordinator, ctrl.listAdvisors);

router.get('/:id', ...anyRole, ctrl.getInternship);
router.patch('/:id', ...student, ctrl.updateInternship);
router.get('/:id/timeline', ...anyRole, ctrl.getTimeline);

router.post('/:id/submit', ...student, ctrl.submitInternship);
router.post('/:id/withdraw', ...student, ctrl.withdrawInternship);
router.post('/:id/submit-final', ...student, ctrl.submitFinal);

router.post('/:id/start-review', ...coordinator, ctrl.startReview);
router.post('/:id/request-changes', ...coordinator, ctrl.requestChanges);
router.post('/:id/reject', ...coordinator, ctrl.rejectEligibility);
router.post('/:id/verify-placement', ...coordinator, ctrl.verifyPlacement);
router.post('/:id/assign-advisor', ...coordinator, ctrl.assignAdvisor);
router.post('/:id/hold', ...coordinator, ctrl.holdInternship);
router.post('/:id/resume', ...coordinator, ctrl.resumeInternship);
router.post('/:id/final-review', ...coordinator, ctrl.finalReview);
router.post('/:id/advisor-recommendation', ...advisor, ctrl.recordRecommendation);

router.post('/:id/documents', ...student, rawFile, evidence.uploadDocument);
router.get('/:id/documents/:documentId/file', ...anyRole, evidence.downloadDocument);
router.delete('/:id/documents/:documentId', ...student, evidence.deleteDocument);
router.post('/:id/documents/:documentId/review', authenticate, requireRole('Coordinator', 'Advisor'), evidence.reviewDocument);

router.post('/:id/hour-logs', ...student, evidence.createHourLog);
router.post('/:id/progress-reports', ...student, reports.createReport);

// express.raw rejects an oversized body before the controller runs; answer in the same JSON shape.
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ message: 'The file is larger than any internship upload allows (25 MB).' });
  return res.status(err.status || 400).json({ message: 'The request could not be read. Check the file or form and try again.' });
});

module.exports = router;
