const router = require('express').Router();
const { authenticate } = require('../middleware/authMiddleware');
const meetings = require('../controllers/meetingController');
const calendar = require('../controllers/calendarController');

// Advisors and Coordinators organize meetings; advising students join them.
const staff = meetings.activeAccount('Advisor', 'Coordinator');

router.use(authenticate);
router.get('/', meetings.activeAccount('Advisor', 'Coordinator', 'Student'), meetings.list);
router.get('/students', staff, meetings.students);

// The organizer's own Google account, used to create Meet links.
router.get('/google', staff, calendar.status);
router.post('/google/connect', staff, calendar.meetingsOAuth.connect);
router.post('/google/complete', staff, calendar.meetingsOAuth.complete);
router.delete('/google', staff, calendar.disconnect);

router.post('/', staff, meetings.create);
router.post('/:id/cancel', staff, meetings.cancel);

module.exports = router;
