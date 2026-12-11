const express = require('express');
const { authenticate, requireRole } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/projectMatchmakingController');
const teams = require('../controllers/projectTeamController');

const router = express.Router();
const anyRole = [authenticate, requireRole('Student', 'Advisor', 'Coordinator', 'Administrator')];
const coordinator = [authenticate, requireRole('Coordinator')];
const student = [authenticate, requireRole('Student')];

// Static routes first so they are never shadowed by /:projectId.
router.get('/', ...anyRole, ctrl.listProjects);
router.get('/offerings', ...coordinator, ctrl.listOfferingsForSetup);
router.post('/', ...coordinator, ctrl.createProject);

router.get('/:projectId', ...anyRole, ctrl.getProjectDetail);
router.patch('/:projectId', ...coordinator, ctrl.updateProject);
router.post('/:projectId/publish', ...coordinator, ctrl.publishProject);
router.post('/:projectId/start-notice', ...coordinator, ctrl.startNoticeEarly);
router.post('/:projectId/notice/override', ...coordinator, ctrl.overrideNoticePlan);
router.post('/:projectId/finalize', ...coordinator, ctrl.finalizeNow);

// Student formation actions (Open phase only; enrollment enforced in controller).
router.post('/:projectId/teams', ...student, teams.createTeam);
router.post('/:projectId/teams/:teamId/join', ...student, teams.joinPublicTeam);
router.patch('/:projectId/teams/:teamId', ...student, teams.updateTeam);
router.post('/:projectId/teams/:teamId/leave', ...student, teams.leaveTeam);
router.post('/:projectId/teams/:teamId/remove-member', ...student, teams.removeMember);
router.post('/:projectId/join-by-code', ...student, teams.requestJoinByCode);
router.post('/:projectId/join-requests/:requestId/decide', ...student, teams.decideJoinRequest);
router.delete('/:projectId/join-requests/:requestId', ...student, teams.withdrawJoinRequest);
router.post('/:projectId/autofill', ...student, teams.toggleAutofillOptIn);

module.exports = router;
