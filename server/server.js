const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const dotenv = require("dotenv");
const morgan = require("morgan");
const { ensureEnvFile, DEFAULT_MONGO_URI } = require("./config/ensureEnv");
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const studentRoutes = require("./routes/studentRoutes");
const academicTermRoutes = require("./routes/academicTermRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const advisorRoutes = require("./routes/advisorRoutes");
const courseRoutes = require("./routes/courseRoutes");
const offeringRoutes = require("./routes/offeringRoutes");
const templateRoutes = require("./routes/templateRoutes");
const walletRoutes = require("./routes/walletRoutes");
const academicHistoryRoutes = require("./routes/academicHistoryRoutes");
const weeklyScheduleRoutes = require("./routes/weeklyScheduleRoutes");
const schedulingPreferenceRoutes = require("./routes/schedulingPreferenceRoutes");
const slotChangeRequestRoutes = require("./routes/slotChangeRequestRoutes");
const graduationPlanRoutes = require("./routes/graduationPlanRoutes");
const exitExamRequestRoutes = require("./routes/exitExamRequestRoutes");
const swapRequestRoutes = require("./routes/swapRequestRoutes");
const coordinatorDashboardRoutes = require("./routes/coordinatorDashboardRoutes");
const scheduleActivityRoutes = require("./routes/scheduleActivityRoutes");
const mandatoryRemovalRoutes = require("./routes/mandatoryRemovalRoutes");
const advisingScheduleDraftRoutes = require("./routes/advisingScheduleDraftRoutes");
const { seedIfEmpty, STUDENTS } = require("./config/seedData");
const Student = require("./models/Student");
const Course = require("./models/Course");
const { seedMissingNormalStudentHistory } = require("./config/academicHistorySeed");
const Notification = require("./models/Notification");
const NotificationEvent = require("./models/NotificationEvent");
const { startNotificationWorker } = require("./services/notificationEventService");
const { flushStudentNotifications } = require("./services/studentNotificationService");
const calendarRoutes = require("./routes/calendarRoutes");
const CalendarConnection = require("./models/CalendarConnection");
const CalendarOAuthState = require("./models/CalendarOAuthState");
const CalendarEvent = require("./models/CalendarEvent");
const AdvisingMeeting = require("./models/AdvisingMeeting");
const SemesterStanding = require("./models/SemesterStanding");
const ProbationWarning = require("./models/ProbationWarning");
const SwapRequest = require("./models/SwapRequest");
const ScheduleActivityLog = require("./models/ScheduleActivityLog");
const { startProbationWorker } = require("./services/probationService");
const { startAdvisingReminderWorker } = require("./services/advisingReminderService");
const { startProjectMatchmakingWorker } = require("./services/projectLifecycleService");
const semesterStandingRoutes = require("./routes/semesterStandingRoutes");
const extraHoursRoutes = require("./routes/extraHoursRoutes");
const ExtraHoursRequest = require("./models/ExtraHoursRequest");
const ExamRoom = require("./models/ExamRoom");
const ExamPeriod = require("./models/ExamPeriod");
const ExamEvent = require("./models/ExamEvent");
const ExamInvigilatorAssignment = require("./models/ExamInvigilatorAssignment");
const ExamConflict = require("./models/ExamConflict");
const ExamResolutionOption = require("./models/ExamResolutionOption");
const ExamChangeRequest = require("./models/ExamChangeRequest");
const ExamScheduleVersion = require("./models/ExamScheduleVersion");
const ExamAuditEvent = require("./models/ExamAuditEvent");
const ExamConflictShare = require("./models/ExamConflictShare");
const ExamIssueReport = require("./models/ExamIssueReport");
const internshipModels = [
  "Internship", "InternshipDocument", "InternshipHourLog", "InternshipProgressReport",
  "InternshipReportShare", "InternshipReportComment", "InternshipAuditEvent", "InternshipPolicy",
].map((name) => require(`./models/${name}`));
const projectMatchmakingModels = [
  "CourseProject", "ProjectTeam", "ProjectJoinRequest", "ProjectMatchmakingAuditEvent",
].map((name) => require(`./models/${name}`));

if (ensureEnvFile()) {
  console.log("Created server/.env with a default local MongoDB connection.");
}

dotenv.config();

const app = express();
app.use(cors());
app.post(
  "/api/payments/stripe/webhook",
  express.raw({ type: "application/json", limit: "256kb" }),
  require("./routes/stripeWebhookRoutes"),
);
app.use(express.json());
app.use(morgan("dev"));

app.use("/api/auth", authRoutes);
app.use("/api/user", userRoutes);
app.use("/api/students", studentRoutes);
app.use("/api/terms", academicTermRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/advisors", advisorRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/offerings", offeringRoutes);
app.use("/api/templates", templateRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api/academic-history", academicHistoryRoutes);
app.use("/api/academic-path", require("./routes/academicPathRoutes"));
app.use("/api/schedules", weeklyScheduleRoutes);
app.use("/api/preferences", schedulingPreferenceRoutes);
app.use("/api/slot-change-requests", slotChangeRequestRoutes);
app.use("/api/graduation-plans", graduationPlanRoutes);
app.use("/api/exit-exam-requests", exitExamRequestRoutes);
app.use("/api/mandatory-removal-requests", mandatoryRemovalRoutes);
app.use("/api/advising-schedules", advisingScheduleDraftRoutes);
app.use("/api/calendar", calendarRoutes);
app.use("/api/meetings", require("./routes/meetingRoutes"));
app.use("/api/semester-standings", semesterStandingRoutes);
app.use("/api/extra-hours", extraHoursRoutes);
app.use("/api/billing", require("./routes/installmentBillingRoutes"));
app.use("/api/swaps", swapRequestRoutes);
app.use("/api/coordinator", coordinatorDashboardRoutes);
app.use("/api/schedule-history", scheduleActivityRoutes);
app.use("/api/exam-periods", require("./routes/examPeriodRoutes"));
app.use("/api/exams", require("./routes/examRoutes"));
app.use("/api/exam-rooms", require("./routes/examRoomRoutes"));
app.use("/api/exam-conflicts", require("./routes/examConflictRoutes"));
app.use("/api/exam-change-requests", require("./routes/examChangeRequestRoutes"));
app.use("/api/exam-shares", require("./routes/examShareRoutes"));
app.use("/api/exam-issues", require("./routes/examIssueRoutes"));
app.use("/api", require("./routes/examAuditAndAdvisorRoutes"));
app.use("/api/internships", require("./routes/internshipRoutes"));
app.use("/api/hour-logs", require("./routes/hourLogRoutes"));
app.use("/api/progress-reports", require("./routes/progressReportRoutes"));
app.use("/api/projects", require("./routes/projectMatchmakingRoutes"));
app.get("/", (req, res) => res.send("API running..."));

const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI || DEFAULT_MONGO_URI;

if (!process.env.JWT_SECRET) {
  console.warn(
    "Warning: JWT_SECRET is not set. Sessions will not survive a restart.",
  );
}

async function startServer() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log("Connected to MongoDB");

    const result = await seedIfEmpty();

    if (result.skipped) {
      console.log(
        `Database already initialized (${result.users} users, ${result.students} students, ${result.courses} courses) — seed skipped.`,
      );
      console.log(
        "Run `node seed/seed.cjs` if you want a clean rebuild of the demo data.",
      );
    } else {
      const {
        users,
        students,
        courses,
        offerings,
        slots,
        groups,
        schedules,
        graduationPlans,
        notifications,
      } = result;
      console.log(
        `Seeded ${users} users, ${students} students, ${courses} courses and ${notifications} notifications`,
      );
      console.log(
        `Scheduling: ${offerings} offerings, ${slots} slots, ${groups} schedule groups, ${schedules} processed student schedules`,
      );
      console.log(`Graduation plans: ${graduationPlans}`);
    }

    const normalDemoEmails = STUDENTS
      .filter((student) => student.studentType === "Normal Student")
      .map((student) => student.email);
    const [normalDemoStudents, activeCourses] = await Promise.all([
      Student.find({ email: { $in: normalDemoEmails }, studentType: "Normal Student" }).lean(),
      Course.find({ isActive: true }).lean(),
    ]);
    const historyBackfill = await seedMissingNormalStudentHistory({
      students: normalDemoStudents,
      courses: activeCourses,
    });
    if (historyBackfill.records) {
      console.log(
        `Added ${historyBackfill.records} generated course records for ${historyBackfill.students} Normal Student demo accounts with no existing history.`,
      );
    }

    await Promise.all([
      Notification.init(),
      NotificationEvent.init(),
      CalendarConnection.init(),
      CalendarOAuthState.init(),
      CalendarEvent.init(),
      AdvisingMeeting.init(),
      SemesterStanding.init(),
      ProbationWarning.init(),
      ExtraHoursRequest.init(),
      SwapRequest.init(),
      ScheduleActivityLog.init(),
      ExamRoom.init(),
      ExamPeriod.init(),
      ExamEvent.init(),
      ExamInvigilatorAssignment.init(),
      ExamConflict.init(),
      ExamResolutionOption.init(),
      ExamChangeRequest.init(),
      ExamScheduleVersion.init(),
      ExamAuditEvent.init(),
      ExamConflictShare.init(),
      ExamIssueReport.init(),
      ...internshipModels.map((model) => model.init()),
      ...projectMatchmakingModels.map((model) => model.init()),
    ]);
    const stopNotificationWorker = startNotificationWorker({ beforeBatch: flushStudentNotifications });
    const stopProbationWorker = startProbationWorker();
    const stopAdvisingReminderWorker = startAdvisingReminderWorker();
    const stopProjectMatchmakingWorker = startProjectMatchmakingWorker();
    const httpServer = app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
    httpServer.on("close", stopNotificationWorker);
    httpServer.on("close", stopProbationWorker);
    httpServer.on("close", stopAdvisingReminderWorker);
    httpServer.on("close", stopProjectMatchmakingWorker);
  } catch (err) {
    console.error("Startup error:", err.message);
    console.error(`\nCould not connect to MongoDB at: ${MONGODB_URI}`);
    console.error(
      "Check that MongoDB is running, or set MONGODB_URI in server/.env",
    );
    process.exit(1);
  }
}

startServer();
