/**
 * Complete Milestone 2 Demo & Evaluation Seeder
 *
 * Starts by restoring the exact teammate MongoDB Atlas baseline (seed/atlas-baseline,
 * preserving all 30 original accounts & Milestone 1 data), then fixes broken Atlas
 * Milestone 2 states and adds clean, curriculum-valid primary/failure/backup test data
 * so ALL 82 Milestone 2 requirements pass Success + Failure + Backup with 0 rule violations.
 *
 * Usage:
 *   node seed/seed-m2-complete.cjs
 *   node seed/seed-m2-complete.cjs --uri "mongodb://127.0.0.1:27017/university_schedule"
 */
const dns = require('dns');
const path = require('path');
const crypto = require('crypto');

try { dns.setServers(['8.8.8.8', '1.1.1.1']); } catch {}

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'server');

const dotenv = require(path.join(SERVER, 'node_modules', 'dotenv'));
const mongoose = require(path.join(SERVER, 'node_modules', 'mongoose'));
const bcrypt = require(path.join(SERVER, 'node_modules', 'bcryptjs'));

dotenv.config({ path: path.join(SERVER, '.env') });

const { restoreBaseline, resolveUri } = require('./seed-atlas-baseline.cjs');

// Models
const User = require(path.join(SERVER, 'models', 'User'));
const Student = require(path.join(SERVER, 'models', 'Student'));
const AcademicTerm = require(path.join(SERVER, 'models', 'AcademicTerm'));
const Course = require(path.join(SERVER, 'models', 'Course'));
const CourseOffering = require(path.join(SERVER, 'models', 'CourseOffering'));
const CourseSlot = require(path.join(SERVER, 'models', 'CourseSlot'));
const CourseRecord = require(path.join(SERVER, 'models', 'CourseRecord'));
const ScheduleTemplate = require(path.join(SERVER, 'models', 'ScheduleTemplate'));
const StudentSchedule = require(path.join(SERVER, 'models', 'StudentSchedule'));
const AdvisingScheduleDraft = require(path.join(SERVER, 'models', 'AdvisingScheduleDraft'));
const SwapRequest = require(path.join(SERVER, 'models', 'SwapRequest'));
const SlotChangeRequest = require(path.join(SERVER, 'models', 'SlotChangeRequest'));
const MandatoryRemovalRequest = require(path.join(SERVER, 'models', 'MandatoryRemovalRequest'));
const ExtraHoursRequest = require(path.join(SERVER, 'models', 'ExtraHoursRequest'));
const ExtraHoursPayment = require(path.join(SERVER, 'models', 'ExtraHoursPayment'));
const DeferredExtraHoursCharge = require(path.join(SERVER, 'models', 'DeferredExtraHoursCharge'));
const InstallmentPlan = require(path.join(SERVER, 'models', 'InstallmentPlan'));
const InstallmentPlanAssignment = require(path.join(SERVER, 'models', 'InstallmentPlanAssignment'));
const UniversityInstallment = require(path.join(SERVER, 'models', 'UniversityInstallment'));
const GraduationPlan = require(path.join(SERVER, 'models', 'GraduationPlan'));
const ExitExamRequest = require(path.join(SERVER, 'models', 'ExitExamRequest'));
const SemesterStanding = require(path.join(SERVER, 'models', 'SemesterStanding'));
const ProbationWarning = require(path.join(SERVER, 'models', 'ProbationWarning'));
const Wallet = require(path.join(SERVER, 'models', 'Wallet'));
const WalletTransaction = require(path.join(SERVER, 'models', 'WalletTransaction'));

// Services
const { requiredCount, loadDraftValidation } = require(path.join(SERVER, 'services', 'advisingScheduleValidation'));
const { slotsOverlap, timesOverlap } = require(path.join(SERVER, 'services', 'conflictService'));
const { buildMandatoryCandidates } = require(path.join(SERVER, 'services', 'mandatoryCourseService'));
const { remainingCoursesFor, validatePlan, creditLimitsFor } = require(path.join(SERVER, 'services', 'graduationPlanService'));
const { submitRequest } = require(path.join(SERVER, 'services', 'extraHoursSubmissionService'));
const { semesterOrdinal } = require(path.join(SERVER, 'services', 'probationService'));
const { recalculate } = require(path.join(SERVER, 'services', 'workflowService'));

const DEMO_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const DEMO_BLOCKS = [
  ['08:00', '09:30'],
  ['09:45', '11:15'],
  ['11:30', '13:00'],
  ['13:15', '14:45'],
  ['15:00', '16:30'],
  ['16:45', '18:15'],
];
const EXTRA_ROOMS = ['H1-04', 'H1-05', 'H1-06', 'C7-201', 'C7-202', 'B4-101'];

function studentPassword(fullName) {
  return fullName
    .split(/\s+/)
    .map((w) => {
      const clean = w.replace(/[^A-Za-z]/g, '');
      return clean ? clean[0].toUpperCase() + clean.slice(1).toLowerCase() : '';
    })
    .join('') + '2006';
}

function semesterStudyGroup(semester) {
  const n = Number(semester);
  const suf = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');
  return `${n}${suf} Semester`;
}

function isoDateOffset(daysFromNow) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + daysFromNow);
  return d;
}

async function createStudentAccount({
  fullName,
  email,
  studentId,
  studentType,
  major,
  currentSemester,
  studyGroup,
  academicStanding = 'Good Standing',
  advisingReason = null,
  workflowStatus,
  blockingStep = null,
  assignedAdvisor = null,
  isActive = true,
  walletBalance = null,
}) {
  const password = studentPassword(fullName);
  const user = await User.create({
    fullName,
    email,
    password, // User.pre('save') hashes password once automatically
    role: 'Student',
    isActive,
    studentId,
    studentType,
    major,
    currentSemester,
    academicStanding,
    assignedAdvisor,
    scheduleStatus: workflowStatus,
  });
  const student = await Student.create({
    fullName,
    email,
    studentId,
    studentType,
    major,
    currentSemester,
    studyGroup: studyGroup || (studentType === 'Advising Student' ? semesterStudyGroup(currentSemester) : 'G1'),
    academicStanding,
    advisingReason,
    workflowStatus,
    blockingStep,
    assignedAdvisor,
    isActive,
    lastUpdateAt: new Date(),
  });
  await recalculate(student);
  // Preserve explicit workflowStatus if recalculate doesn't manage it
  if (student.workflowStatus !== workflowStatus) {
    student.workflowStatus = workflowStatus;
    if (blockingStep !== undefined) student.blockingStep = blockingStep;
    await student.save();
  }
  if (walletBalance !== null) {
    const wallet = await Wallet.create({ student: student._id, balance: walletBalance, currency: 'EGP' });
    if (walletBalance > 0) {
      await WalletTransaction.create({
        wallet: wallet._id,
        student: student._id,
        type: 'Refund',
        amount: walletBalance,
        balanceAfter: walletBalance,
        description: 'Initial student wallet credit',
        requestReference: `EHR-INIT-${studentId}`,
      });
    }
  }
  return { user, student, password };
}

/**
 * Seeds clean curriculum CourseRecords for an Advising Student:
 * marks all active non-elective courses in `major` with recommendedSemester <= maxCompletedSem
 * as Completed (grade 'B' or 'B+' so GPA ~ 2.0, Good Standing), EXCEPT `failCodes` (grade 'F')
 * and `skipCodes` (omitted so they remain uncompleted / eligible).
 */
async function seedCurriculumHistory({ student, allCourses, maxCompletedSem, failCodes = [], skipCodes = [], gpaGrade = 'B' }) {
  const failSet = new Set(failCodes);
  const skipSet = new Set(skipCodes);
  const eligible = allCourses.filter(
    (c) =>
      c.isActive !== false &&
      c.courseType !== 'elective' &&
      (c.majors || []).includes(student.major) &&
      c.recommendedSemester >= 1 &&
      c.recommendedSemester <= maxCompletedSem
  );
  const docs = [];
  for (const c of eligible) {
    if (skipSet.has(c.code)) continue;
    const isFail = failSet.has(c.code);
    const termYear = c.recommendedSemester <= 2 ? '2022/2023' : c.recommendedSemester <= 4 ? '2023/2024' : c.recommendedSemester <= 6 ? '2024/2025' : '2025/2026';
    const season = c.recommendedSemester % 2 === 1 ? 'Winter' : 'Spring';
    docs.push({
      student: student._id,
      course: c._id,
      status: 'Completed',
      grade: isFail ? 'F' : gpaGrade,
      term: `${termYear} ${season}`,
      semester: c.recommendedSemester,
    });
  }
  if (docs.length) await CourseRecord.insertMany(docs);
  return docs.length;
}

/**
 * Picks clash-free slots for a list of course codes in `termId`, avoiding full slots
 * (assignedCount >= maxCapacity) and timetable clashes among chosen slots.
 */
async function pickValidSlotsForCourses({ courseCodes, termId, courseByCode, offeringByCourseTerm, occupancy }) {
  const chosen = [];
  const courseIds = [];
  for (const code of courseCodes) {
    const course = courseByCode.get(code);
    if (!course) throw new Error(`Unknown course code: ${code}`);
    const offering = offeringByCourseTerm.get(`${course._id}::${termId}`);
    if (!offering || offering.publicationStatus !== 'Published') {
      throw new Error(`No published offering for ${code} in term ${termId}`);
    }
    const allSlots = await CourseSlot.find({ offeringId: offering._id }).sort({ groupNumber: 1 }).lean();
    for (const type of ['Lecture', 'Tutorial', 'Lab']) {
      const need = requiredCount(course, type);
      if (need === 0) continue;
      const candidates = allSlots.filter((sl) => {
        if (sl.slotType !== type) return false;
        const used = occupancy.get(String(sl._id)) ?? sl.assignedCount ?? 0;
        if (used >= Number(sl.maxCapacity)) return false;
        if (chosen.some((c) => slotsOverlap(c, sl))) return false;
        return true;
      });
      // Greedily pick `need` mutually non-overlapping slots
      const picked = [];
      for (const cand of candidates) {
        if (picked.length === need) break;
        if (picked.some((p) => slotsOverlap(p, cand))) continue;
        picked.push(cand);
      }
      if (picked.length < need) {
        throw new Error(`Could not find ${need} free clash-free ${type} slots for ${code}`);
      }
      for (const p of picked) {
        chosen.push(p);
        occupancy.set(String(p._id), (occupancy.get(String(p._id)) ?? p.assignedCount ?? 0) + 1);
      }
    }
    courseIds.push(course._id);
  }
  return { chosen, courseIds };
}

/**
 * Creates a brand-new CourseSlot for an offering with ZERO room/instructor double-booking
 * across ALL slots in the database, optionally forcing overlap with `clashWithSlot`
 * or avoiding `avoidSlots`.
 */
async function createSafeSlot({ offeringId, slotType, maxCapacity = 20, instructors, clashWithSlot = null, avoidSlots = [] }) {
  const allSlots = await CourseSlot.find({}).lean();
  const sameOfferingType = allSlots.filter(
    (s) => String(s.offeringId) === String(offeringId) && s.slotType === slotType
  );
  const nextGroup = sameOfferingType.reduce((m, s) => Math.max(m, s.groupNumber || 0), 0) + 1;
  const rooms = [...new Set([...allSlots.map((s) => s.roomId), ...EXTRA_ROOMS])];

  const candidateTimes = clashWithSlot
    ? [[clashWithSlot.dayOfWeek, clashWithSlot.startTime, clashWithSlot.endTime]]
    : DEMO_DAYS.flatMap((d) => DEMO_BLOCKS.map(([st, en]) => [d, st, en]));

  for (const [dayOfWeek, startTime, endTime] of candidateTimes) {
    if (!clashWithSlot && avoidSlots.some((a) => a.dayOfWeek === dayOfWeek && timesOverlap(startTime, endTime, a.startTime, a.endTime))) {
      continue;
    }
    for (const instr of instructors) {
      const instrBusy = allSlots.some(
        (s) => String(s.instructorId) === String(instr._id) && s.dayOfWeek === dayOfWeek && timesOverlap(startTime, endTime, s.startTime, s.endTime)
      );
      if (instrBusy) continue;
      for (const roomId of rooms) {
        const roomBusy = allSlots.some(
          (s) => s.roomId === roomId && s.dayOfWeek === dayOfWeek && timesOverlap(startTime, endTime, s.startTime, s.endTime)
        );
        if (roomBusy) continue;
        return CourseSlot.create({
          offeringId,
          instructorId: instr._id,
          slotType,
          groupNumber: nextGroup,
          dayOfWeek,
          startTime,
          endTime,
          roomId,
          maxCapacity,
          assignedCount: 0,
        });
      }
    }
  }
  throw new Error(`Could not allocate conflict-free ${slotType} slot for offering ${offeringId}`);
}

async function assignUpcomingInstallments({ student, plan, coordinator }) {
  const existing = await UniversityInstallment.findOne({ student: student._id, status: 'Scheduled', dueDate: { $gt: new Date() } }).lean();
  if (existing) return existing;
  const assignment = await InstallmentPlanAssignment.create({
    student: student._id,
    plan: plan._id,
    academicYear: plan.academicYear,
    assignedBy: coordinator._id,
  });
  const created = [];
  for (let i = 0; i < (plan.entries || []).length; i++) {
    const e = plan.entries[i];
    const inst = await UniversityInstallment.create({
      student: student._id,
      label: e.label || `Installment ${i + 1}`,
      dueDate: new Date(e.dueDate || (i === 0 ? '2027-02-15T00:00:00.000Z' : '2027-03-15T00:00:00.000Z')),
      assignment: assignment._id,
      academicYear: plan.academicYear,
      sequence: i + 1,
      baseAmount: e.baseAmount ?? 20000,
      currency: plan.currency || 'EGP',
      status: 'Scheduled',
      createdBy: coordinator._id,
      reference: `INST-M2-${student.studentId}-${i + 1}`,
    });
    created.push(inst);
  }
  return created[0];
}

/**
 * Builds a complete valid 3-term GraduationPlan placement array for a Sem 8 student
 * whose remaining courses fit in 2026/2027 Spring (idx 0), 2026/2027 Summer (idx 1), 2027/2028 Winter (idx 2).
 */
async function buildValidGradPlanPlacements({ student, terms }) {
  const remaining = await remainingCoursesFor(student);
  const placements = [];
  // Place Spring courses in index 0 (2026/2027 Spring), Winter courses in index 2 (2027/2028 Winter)
  for (const c of remaining) {
    const seasons = c.offeringSeasons || [];
    let idx = 0;
    if (seasons.includes('Spring') && !seasons.includes('Winter')) idx = 0;
    else if (seasons.includes('Winter') && !seasons.includes('Spring')) idx = 2;
    else idx = (c.recommendedSemester % 2 === 0) ? 0 : 2;
    placements.push({ course: c.id, termIndex: idx });
  }
  const check = validatePlan({
    terms,
    remaining,
    placements: placements.map((p) => ({ courseId: String(p.course), termIndex: p.termIndex })),
    creditLimits: creditLimitsFor({ student, terms, gpa: 2.0 }),
    approvedExitExamCourseIds: new Set(),
    requireComplete: true,
  });
  if (check.errors.length > 0) {
    throw new Error(`Invalid grad plan placements for ${student.fullName}: ${check.errors.join(' | ')}`);
  }
  return placements;
}

async function reconcileAllSlotCounts() {
  const rows = await StudentSchedule.find({}).select('slotId').lean();
  const occ = new Map();
  for (const r of rows) {
    const k = String(r.slotId);
    occ.set(k, (occ.get(k) || 0) + 1);
  }
  const slots = await CourseSlot.find({}).select('_id assignedCount').lean();
  const ops = [];
  for (const sl of slots) {
    const used = occ.get(String(sl._id)) || 0;
    if (Number(sl.assignedCount) !== used) {
      ops.push({ updateOne: { filter: { _id: sl._id }, update: { $set: { assignedCount: used } } } });
    }
  }
  if (ops.length) await CourseSlot.bulkWrite(ops);
  return ops.length;
}

async function augmentForMilestone2() {
  const now = new Date();
  const users = await User.find({}).lean();
  const userByEmail = new Map(users.map((u) => [u.email, u]));
  const coordinator = userByEmail.get('coordinator@guc.edu.eg');
  const mona = userByEmail.get('mona.adel@guc.edu.eg');
  const karim = userByEmail.get('karim.fahmy@guc.edu.eg');
  const advisor = userByEmail.get('advisor@guc.edu.eg');
  const hind = userByEmail.get('hind.rashwan@guc.edu.eg');
  const meriam = userByEmail.get('meriam.khalifa@guc.edu.eg');
  const instructors = [mona, karim, advisor, hind, meriam].filter(Boolean);

  const allCourses = await Course.find({}).lean();
  const courseByCode = new Map(allCourses.map((c) => [c.code, c]));
  const allOfferings = await CourseOffering.find({}).lean();
  const offeringByCourseTerm = new Map(allOfferings.map((o) => [`${o.courseId}::${o.termId}`, o]));

  const instPlan = await InstallmentPlan.findOne({}).lean();

  // Build real occupancy map from StudentSchedule rows
  const occupancy = new Map();
  for (const r of await StudentSchedule.find({}).select('slotId').lean()) {
    const k = String(r.slotId);
    occupancy.set(k, (occupancy.get(k) || 0) + 1);
  }

  // =========================================================================
  // 1. ACADEMIC TERMS (Req 24, Req 83 grad-within-1-yr, Req 118, Req 121)
  // =========================================================================
  const winter2627 = await AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Winter' });
  const spring2627 = await AcademicTerm.findOne({ academicYear: '2026/2027', season: 'Spring' });
  const spring2526 = await AcademicTerm.findOne({ academicYear: '2025/2026', season: 'Spring' });

  // Req 121: Set 2026/2027 Winter advisingDeadline & swapDeadline to 5 days from today
  // (capped at termEndDate 2026-12-19) so reminders fire automatically while keeping advising open!
  const dlDate = isoDateOffset(5);
  const maxDl = new Date('2026-12-19T00:00:00.000Z');
  const chosenDl = dlDate < maxDl ? dlDate : maxDl;
  winter2627.advisingDeadline = chosenDl;
  winter2627.swapDeadline = chosenDl;
  await winter2627.save();

  // Req 118: Add ended 2025/2026 Winter term (ordinal 4050, consecutive before 2025/2026 Spring 4051)
  const winter2526 = await AcademicTerm.create({
    academicYear: '2025/2026',
    season: 'Winter',
    termStartDate: new Date('2025-09-15T00:00:00.000Z'),
    termEndDate: new Date('2025-12-20T00:00:00.000Z'),
    teachingStartDate: new Date('2025-09-22T00:00:00.000Z'),
    teachingEndDate: new Date('2025-12-18T00:00:00.000Z'),
    advisingDeadline: new Date('2025-10-15T00:00:00.000Z'),
    swapDeadline: new Date('2025-10-10T00:00:00.000Z'),
  });

  // Req 83 (graduatingWithinOneYear) + Req 24 (clean target terms — primary & backup)
  const summer2627 = await AcademicTerm.create({
    academicYear: '2026/2027',
    season: 'Summer',
    termStartDate: new Date('2027-06-01T00:00:00.000Z'),
    termEndDate: new Date('2027-08-20T00:00:00.000Z'),
    teachingStartDate: new Date('2027-06-08T00:00:00.000Z'),
    teachingEndDate: new Date('2027-08-15T00:00:00.000Z'),
    advisingDeadline: new Date('2027-06-15T00:00:00.000Z'),
    swapDeadline: new Date('2027-06-10T00:00:00.000Z'),
  });
  // Ends 2027-11-28 (<= now + 1 year on 2026-11-30+) so 3-term plans pass graduationAssessmentFor!
  const winter2728 = await AcademicTerm.create({
    academicYear: '2027/2028',
    season: 'Winter',
    termStartDate: new Date('2027-09-01T00:00:00.000Z'),
    termEndDate: new Date('2027-11-28T00:00:00.000Z'),
    teachingStartDate: new Date('2027-09-08T00:00:00.000Z'),
    teachingEndDate: new Date('2027-11-25T00:00:00.000Z'),
    advisingDeadline: new Date('2027-09-20T00:00:00.000Z'),
    swapDeadline: new Date('2027-09-15T00:00:00.000Z'),
  });
  const spring2728 = await AcademicTerm.create({
    academicYear: '2027/2028',
    season: 'Spring',
    termStartDate: new Date('2028-01-10T00:00:00.000Z'),
    termEndDate: new Date('2028-05-20T00:00:00.000Z'),
    teachingStartDate: new Date('2028-01-17T00:00:00.000Z'),
    teachingEndDate: new Date('2028-05-15T00:00:00.000Z'),
    advisingDeadline: new Date('2028-02-01T00:00:00.000Z'),
    swapDeadline: new Date('2028-01-25T00:00:00.000Z'),
  });

  const PLAN_TERMS = [
    { academicYear: '2026/2027', season: 'Spring' },
    { academicYear: '2026/2027', season: 'Summer' },
    { academicYear: '2027/2028', season: 'Winter' },
  ];

  // =========================================================================
  // 2. DOMAIN B: NORMAL STUDENTS & WHOLE-SCHEDULE SWAPS (Req 35–39)
  // =========================================================================
  async function assignNormalStudentTemplate(student, termId, major, semester, studyGroup) {
    const tpl = await ScheduleTemplate.findOne({ termId, major, semester, studyGroup }).lean();
    if (!tpl || !tpl.slots?.length) {
      throw new Error(`Missing template for ${major} Sem ${semester} ${studyGroup}`);
    }
    await StudentSchedule.insertMany(
      tpl.slots.map((slotId) => ({
        studentId: student._id,
        slotId,
        termId,
        status: 'Processed',
      }))
    );
    for (const slotId of tpl.slots) {
      occupancy.set(String(slotId), (occupancy.get(String(slotId)) || 0) + 1);
    }
    const slotDocs = await CourseSlot.find({ _id: { $in: tpl.slots } })
      .populate({ path: 'offeringId', populate: { path: 'courseId', select: 'code name creditHours' } })
      .populate('instructorId', 'fullName')
      .lean();
    const courseCodes = [...new Set(slotDocs.map((s) => s.offeringId?.courseId?.code).filter(Boolean))].sort();
    const snapshot = slotDocs.map((s) => ({
      slotId: s._id,
      courseCode: s.offeringId?.courseId?.code || '',
      courseName: s.offeringId?.courseId?.name || '',
      creditHours: s.offeringId?.courseId?.creditHours || 0,
      slotType: s.slotType,
      groupNumber: s.groupNumber,
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      roomId: s.roomId,
      instructorName: s.instructorId?.fullName || null,
    }));
    return { courseCodes, snapshot };
  }

  // Cohort 1 (CS Sem 5 Winter) 3rd partner: Seif Eldin in G3 (uses g2 slots, avoids full g1 slots!)
  const { student: seif } = await createStudentAccount({
    fullName: 'Seif Eldin',
    email: 'seif.eldin@student.guc.edu.eg',
    studentId: '65-70001',
    studentType: 'Normal Student',
    major: 'Computer Science',
    currentSemester: 5,
    studyGroup: 'G3',
    workflowStatus: 'Schedule Assigned',
  });
  await assignNormalStudentTemplate(seif, winter2627._id, 'Computer Science', 5, 'G3');

  // Cohort 2 (DMET Sem 7 Winter) partner for Karim Nasser (G1): Mostafa Khaled (G2, Open swap -> G1, G3)
  const { student: mostafa } = await createStudentAccount({
    fullName: 'Mostafa Khaled',
    email: 'mostafa.khaled@student.guc.edu.eg',
    studentId: '65-70002',
    studentType: 'Normal Student',
    major: 'DMET',
    currentSemester: 7,
    studyGroup: 'G2',
    workflowStatus: 'Swap Request Open',
    blockingStep: 'Awaiting a swap partner',
  });
  const mostafaTpl = await assignNormalStudentTemplate(mostafa, winter2627._id, 'DMET', 7, 'G2');
  await SwapRequest.create({
    requesterId: mostafa._id,
    termId: winter2627._id,
    currentGroup: 'G2',
    desiredGroups: ['G1', 'G3'],
    courseCodesSnapshot: mostafaTpl.courseCodes,
    scheduleSnapshot: mostafaTpl.snapshot,
    status: 'Open',
  });

  // Cohort 3 (DMET Sem 2 Spring) partner for Zeyad Tarek (G1): Nourhan Tarek (G2, Open swap -> G1, G3)
  const { student: nourhan } = await createStudentAccount({
    fullName: 'Nourhan Tarek',
    email: 'nourhan.tarek@student.guc.edu.eg',
    studentId: '65-70003',
    studentType: 'Normal Student',
    major: 'DMET',
    currentSemester: 2,
    studyGroup: 'G2',
    workflowStatus: 'Swap Request Open',
    blockingStep: 'Awaiting a swap partner',
  });
  const nourhanTpl = await assignNormalStudentTemplate(nourhan, spring2627._id, 'DMET', 2, 'G2');
  await SwapRequest.create({
    requesterId: nourhan._id,
    termId: spring2627._id,
    currentGroup: 'G2',
    desiredGroups: ['G1', 'G3'],
    courseCodesSnapshot: nourhanTpl.courseCodes,
    scheduleSnapshot: nourhanTpl.snapshot,
    status: 'Open',
  });

  // Req 38 Fix: Give active student Zeyad Tarek an Expired swap request in ended 2025/2026 Spring
  // so an ACTIVE Normal Student has an Expired swap request to view (and fail Req 39 withdraw on)!
  const zeyad = await Student.findOne({ email: 'zeyad.tarek@student.guc.edu.eg' });
  await SwapRequest.create({
    requesterId: zeyad._id,
    termId: spring2526._id,
    currentGroup: 'G1',
    desiredGroups: ['G2'],
    courseCodesSnapshot: ['CSEN 403', 'ELCT 201', 'MATH 203'],
    scheduleSnapshot: [],
    status: 'Expired',
  });

  // =========================================================================
  // 3. FIX EXISTING ADVISING DRAFTS (Fixes Req 70, 79, 81 on Tamer/Laila/Salma/Hassan/Omar!)
  // =========================================================================
  async function ensureDraftMatchesSchedule(student, termId) {
    const rows = await StudentSchedule.find({
      studentId: student._id,
      termId,
      status: { $in: ['Draft', 'Active'] },
    })
      .populate({ path: 'slotId', populate: { path: 'offeringId', populate: { path: 'courseId' } } })
      .lean();
    const byCourse = new Map();
    for (const r of rows) {
      const c = r.slotId?.offeringId?.courseId;
      if (c) byCourse.set(String(c._id), c);
    }
    const mandIds = new Set((await buildMandatoryCandidates(student)).map((m) => String(m.course.id)));
    const ownerId = student.assignedAdvisor || coordinator._id;
    const coursesArr = [...byCourse.values()]
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((c) => ({ course: c._id, mandatory: mandIds.has(String(c._id)) }));
    await AdvisingScheduleDraft.findOneAndUpdate(
      { student: student._id, term: termId },
      {
        $set: {
          courses: coursesArr,
          updatedBy: ownerId,
        },
        $setOnInsert: {
          student: student._id,
          term: termId,
          bachelorProject: null,
          createdBy: ownerId,
        },
      },
      { upsert: true, new: true }
    );
  }

  for (const em of [
    'tamer.lotfy@student.guc.edu.eg',
    'laila.hassan@student.guc.edu.eg',
    'salma.ibrahim@student.guc.edu.eg',
    'hassan.rifaat@student.guc.edu.eg',
    'omar.nabil@student.guc.edu.eg',
  ]) {
    const st = await Student.findOne({ email: em });
    if (st) await ensureDraftMatchesSchedule(st, winter2627._id);
  }

  const omar = await Student.findOne({ email: 'omar.nabil@student.guc.edu.eg' });
  const dmet502 = courseByCode.get('DMET 502');

  // =========================================================================
  // 4. DOMAIN C: SLOT-CHANGE FULL + CLASH + ELIGIBLE ALTERNATIVES (Req 47 & 48)
  // =========================================================================
  const { student: dalia } = await createStudentAccount({
    fullName: 'Dalia Fathy',
    email: 'dalia.fathy@student.guc.edu.eg',
    studentId: '67-90017',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 5,
    academicStanding: 'Good Standing',
    advisingReason: 'Unattended courses',
    workflowStatus: 'Ready for Student Review',
    blockingStep: 'Student review or slot-change request',
    assignedAdvisor: mona._id,
    walletBalance: 5000,
  });
  await seedCurriculumHistory({ student: dalia, allCourses, maxCompletedSem: 4 });

  // Assign Dalia: CSEN 503 (Lg2, Tg2), CSEN 605 (Lg2, Tg2), MATH 501 (Lg1, Tg1)
  const off503 = offeringByCourseTerm.get(`${courseByCode.get('CSEN 503')._id}::${winter2627._id}`);
  const off605 = offeringByCourseTerm.get(`${courseByCode.get('CSEN 605')._id}::${winter2627._id}`);
  const offM501 = offeringByCourseTerm.get(`${courseByCode.get('MATH 501')._id}::${winter2627._id}`);

  const s503L2 = await CourseSlot.findOne({ offeringId: off503._id, slotType: 'Lecture', groupNumber: 2 }).lean();
  const s503T2 = await CourseSlot.findOne({ offeringId: off503._id, slotType: 'Tutorial', groupNumber: 2 }).lean();
  const s605L2 = await CourseSlot.findOne({ offeringId: off605._id, slotType: 'Lecture', groupNumber: 2 }).lean();
  const s605T2 = await CourseSlot.findOne({ offeringId: off605._id, slotType: 'Tutorial', groupNumber: 2 }).lean();
  const sM501L1 = await CourseSlot.findOne({ offeringId: offM501._id, slotType: 'Lecture', groupNumber: 1 }).lean();
  const sM501T1 = await CourseSlot.findOne({ offeringId: offM501._id, slotType: 'Tutorial', groupNumber: 1 }).lean();

  const daliaSlots = [s503L2, s503T2, s605L2, s605T2, sM501L1, sM501T1];
  const daliaSchedRows = await StudentSchedule.insertMany(
    daliaSlots.map((sl) => ({ studentId: dalia._id, slotId: sl._id, termId: winter2627._id, status: 'Active' }))
  );
  for (const sl of daliaSlots) occupancy.set(String(sl._id), (occupancy.get(String(sl._id)) || 0) + 1);
  await ensureDraftMatchesSchedule(dalia, winter2627._id);

  // Create for CSEN 503 Tutorial: g3 (CLASHES with Dalia's MATH 501 L1) and g4 (ELIGIBLE, clash-free!)
  // Note: CSEN 503 Tutorial g1 is ALREADY FULL (8/8)!
  await createSafeSlot({ offeringId: off503._id, slotType: 'Tutorial', maxCapacity: 20, instructors, clashWithSlot: sM501L1 });
  await createSafeSlot({ offeringId: off503._id, slotType: 'Tutorial', maxCapacity: 20, instructors, avoidSlots: daliaSlots });

  // Create for CSEN 605 Tutorial: g3 (CLASHES with Dalia's MATH 501 T1) and g4 (ELIGIBLE, clash-free!)
  // Note: CSEN 605 Tutorial g1 is ALREADY FULL (8/8)!
  await createSafeSlot({ offeringId: off605._id, slotType: 'Tutorial', maxCapacity: 20, instructors, clashWithSlot: sM501T1 });
  await createSafeSlot({ offeringId: off605._id, slotType: 'Tutorial', maxCapacity: 20, instructors, avoidSlots: daliaSlots });

  // Two Pending SlotChangeRequests for Dalia (Primary + Backup, each showing Full + Clash + Eligible alternatives!)
  const daliaRow503T = daliaSchedRows.find((r) => String(r.slotId) === String(s503T2._id));
  const daliaRow605T = daliaSchedRows.find((r) => String(r.slotId) === String(s605T2._id));
  await SlotChangeRequest.create([
    {
      student: dalia._id,
      term: winter2627._id,
      scheduleEntry: daliaRow503T._id,
      course: courseByCode.get('CSEN 503')._id,
      offering: off503._id,
      slotType: 'Tutorial',
      currentSlot: s503T2._id,
      currentSlotSnapshot: { groupNumber: s503T2.groupNumber, dayOfWeek: s503T2.dayOfWeek, startTime: s503T2.startTime, endTime: s503T2.endTime, room: s503T2.roomId },
      preferenceNote: 'Prefer another tutorial group (not Saturday evening).',
      status: 'Pending',
    },
    {
      student: dalia._id,
      term: winter2627._id,
      scheduleEntry: daliaRow605T._id,
      course: courseByCode.get('CSEN 605')._id,
      offering: off605._id,
      slotType: 'Tutorial',
      currentSlot: s605T2._id,
      currentSlotSnapshot: { groupNumber: s605T2.groupNumber, dayOfWeek: s605T2.dayOfWeek, startTime: s605T2.startTime, endTime: s605T2.endTime, room: s605T2.roomId },
      preferenceNote: 'Prefer a weekday tutorial group if available.',
      status: 'Pending',
    },
  ]);

  // =========================================================================
  // 5. DOMAIN D & G: BACHELOR PROJECT, READY-FOR-REVIEW, PROCESS, NOT STARTED,
  //    MANDATORY REMOVAL, GRADUATION PLANS, EXIT EXAMS
  // =========================================================================
  // 5a. Sherif Hamed (CS Sem 8, Draft, BP Eligible Primary + Submittable Grad Plan Primary)
  const { student: sherif } = await createStudentAccount({
    fullName: 'Sherif Hamed',
    email: 'sherif.hamed@student.guc.edu.eg',
    studentId: '67-90011',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 8,
    academicStanding: 'Good Standing',
    advisingReason: 'Transfer from another major or university',
    workflowStatus: 'Draft',
    blockingStep: 'Advisor to complete the draft',
    assignedAdvisor: karim._id,
    walletBalance: 8000,
  });
  await seedCurriculumHistory({ student: sherif, allCourses, maxCompletedSem: 7 });
  await AdvisingScheduleDraft.create({
    student: sherif._id, term: winter2627._id, courses: [], bachelorProject: null, createdBy: karim._id, updatedBy: karim._id,
  });
  await GraduationPlan.create({
    advisor: karim._id, student: sherif._id, status: 'Draft', terms: PLAN_TERMS,
    placements: await buildValidGradPlanPlacements({ student: sherif, terms: PLAN_TERMS }),
  });

  // 5b. Layla Magdy (DMET Sem 8, Draft, BP Eligible Backup + Submittable Grad Plan Backup)
  const { student: laylaM } = await createStudentAccount({
    fullName: 'Layla Magdy',
    email: 'layla.magdy@student.guc.edu.eg',
    studentId: '67-90012',
    studentType: 'Advising Student',
    major: 'DMET',
    currentSemester: 8,
    academicStanding: 'Good Standing',
    advisingReason: 'Transfer from another major or university',
    workflowStatus: 'Draft',
    blockingStep: 'Advisor to complete the draft',
    assignedAdvisor: advisor._id,
    walletBalance: 8000,
  });
  await seedCurriculumHistory({ student: laylaM, allCourses, maxCompletedSem: 7 });
  await AdvisingScheduleDraft.create({
    student: laylaM._id, term: winter2627._id, courses: [], bachelorProject: null, createdBy: advisor._id, updatedBy: advisor._id,
  });
  await GraduationPlan.create({
    advisor: advisor._id, student: laylaM._id, status: 'Draft', terms: PLAN_TERMS,
    placements: await buildValidGradPlanPlacements({ student: laylaM, terms: PLAN_TERMS }),
  });

  // 5c. Mazen Wael (CS Sem 3, Valid Completed Draft -> Req 80 Primary + Req 70/71/72/74!)
  const { student: mazen } = await createStudentAccount({
    fullName: 'Mazen Wael',
    email: 'mazen.wael@student.guc.edu.eg',
    studentId: '67-90013',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 3,
    academicStanding: 'Good Standing',
    advisingReason: 'Unattended courses',
    workflowStatus: 'Draft',
    blockingStep: 'Advisor to complete the draft',
    assignedAdvisor: mona._id,
    walletBalance: 4000,
  });
  await seedCurriculumHistory({ student: mazen, allCourses, maxCompletedSem: 2 });
  const mazenPick = await pickValidSlotsForCourses({
    courseCodes: ['ELCT 301', 'MATH 301'], termId: winter2627._id, courseByCode, offeringByCourseTerm, occupancy,
  });
  await StudentSchedule.insertMany(mazenPick.chosen.map((sl) => ({ studentId: mazen._id, slotId: sl._id, termId: winter2627._id, status: 'Draft' })));
  await ensureDraftMatchesSchedule(mazen, winter2627._id);

  // 5d. Nadine Ashraf (CS Sem 3, Valid Completed Draft -> Req 80 Backup + Req 70/71/72/74 Backup!)
  const { student: nadine } = await createStudentAccount({
    fullName: 'Nadine Ashraf',
    email: 'nadine.ashraf@student.guc.edu.eg',
    studentId: '67-90014',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 3,
    academicStanding: 'Good Standing',
    advisingReason: 'Unattended courses',
    workflowStatus: 'Draft',
    blockingStep: 'Advisor to complete the draft',
    assignedAdvisor: karim._id,
    walletBalance: 4000,
  });
  await seedCurriculumHistory({ student: nadine, allCourses, maxCompletedSem: 2 });
  const nadinePick = await pickValidSlotsForCourses({
    courseCodes: ['ELCT 301', 'MATH 301'], termId: winter2627._id, courseByCode, offeringByCourseTerm, occupancy,
  });
  await StudentSchedule.insertMany(nadinePick.chosen.map((sl) => ({ studentId: nadine._id, slotId: sl._id, termId: winter2627._id, status: 'Draft' })));
  await ensureDraftMatchesSchedule(nadine, winter2627._id);

  // 5e. Kareem Adel (CS Sem 3, Not Started -> Req 62 Backup!)
  const { student: kareemA } = await createStudentAccount({
    fullName: 'Kareem Adel',
    email: 'kareem.adel@student.guc.edu.eg',
    studentId: '67-90015',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 3,
    academicStanding: 'Good Standing',
    advisingReason: 'Unattended courses',
    workflowStatus: 'Not Started',
    blockingStep: 'Advisor to open the draft',
    assignedAdvisor: mona._id,
    walletBalance: 3000,
  });
  await seedCurriculumHistory({ student: kareemA, allCourses, maxCompletedSem: 2 });

  // 5f. Yassin Mansour (CS Sem 7, Ready to Process -> Req 81 Backup alongside Tamer Lotfy!)
  const { student: yassin } = await createStudentAccount({
    fullName: 'Yassin Mansour',
    email: 'yassin.mansour@student.guc.edu.eg',
    studentId: '67-90016',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 7,
    academicStanding: 'Good Standing',
    advisingReason: 'Unattended courses',
    workflowStatus: 'Ready to Process',
    blockingStep: 'Processing',
    assignedAdvisor: mona._id,
    walletBalance: 6000,
  });
  await seedCurriculumHistory({ student: yassin, allCourses, maxCompletedSem: 6 });
  const yassinPick = await pickValidSlotsForCourses({
    courseCodes: ['CSEN 701', 'CSEN 703'], termId: winter2627._id, courseByCode, offeringByCourseTerm, occupancy,
  });
  await StudentSchedule.insertMany(yassinPick.chosen.map((sl) => ({ studentId: yassin._id, slotId: sl._id, termId: winter2627._id, status: 'Active' })));
  await ensureDraftMatchesSchedule(yassin, winter2627._id);

  // 5g. Malak Youssef & Ziad Amr (1 failed course each -> Req 64 Backups + Req 108 Backups!)
  const { student: malak } = await createStudentAccount({
    fullName: 'Malak Youssef',
    email: 'malak.youssef@student.guc.edu.eg',
    studentId: '67-90018',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 8,
    academicStanding: 'Good Standing',
    advisingReason: 'More than 2 failed courses in a season',
    workflowStatus: 'Draft',
    blockingStep: 'Advisor to complete the draft',
    assignedAdvisor: mona._id,
    walletBalance: 5000,
  });
  await seedCurriculumHistory({ student: malak, allCourses, maxCompletedSem: 7, failCodes: ['CSEN 501'] });
  await AdvisingScheduleDraft.create({
    student: malak._id, term: winter2627._id, courses: [], bachelorProject: null, createdBy: mona._id, updatedBy: mona._id,
  });

  const { student: ziad } = await createStudentAccount({
    fullName: 'Ziad Amr',
    email: 'ziad.amr@student.guc.edu.eg',
    studentId: '67-90019',
    studentType: 'Advising Student',
    major: 'DMET',
    currentSemester: 8,
    academicStanding: 'Good Standing',
    advisingReason: 'More than 2 failed courses in a season',
    workflowStatus: 'Draft',
    blockingStep: 'Advisor to complete the draft',
    assignedAdvisor: karim._id,
    walletBalance: 5000,
  });
  await seedCurriculumHistory({ student: ziad, allCourses, maxCompletedSem: 7, failCodes: ['CSEN 501'] });
  await AdvisingScheduleDraft.create({
    student: ziad._id, term: winter2627._id, courses: [], bachelorProject: null, createdBy: karim._id, updatedBy: karim._id,
  });

  // 5h. Heba Nassar, Bassel Sherif, Farah Gamal -> 3 MORE Pending ExitExamRequests (total 4 Pending for Req 109!)
  //     + 3 MORE Submitted GraduationPlans (total 4 Submitted for Req 113 across all 3 Advisors!)
  const eeAndSubSpecs = [
    { fullName: 'Heba Nassar', email: 'heba.nassar@student.guc.edu.eg', studentId: '67-90020', major: 'Computer Science', adv: karim, failCode: 'CSEN 701', subDate: '2026-11-20T10:00:00.000Z' },
    { fullName: 'Bassel Sherif', email: 'bassel.sherif@student.guc.edu.eg', studentId: '67-90021', major: 'DMET', adv: mona, failCode: 'CSEN 701', subDate: '2026-11-22T12:00:00.000Z' },
    { fullName: 'Farah Gamal', email: 'farah.gamal@student.guc.edu.eg', studentId: '67-90022', major: 'Computer Science', adv: advisor, failCode: 'CSEN 703', subDate: '2026-11-24T14:00:00.000Z' },
  ];
  for (const spec of eeAndSubSpecs) {
    const { student: st } = await createStudentAccount({
      fullName: spec.fullName,
      email: spec.email,
      studentId: spec.studentId,
      studentType: 'Advising Student',
      major: spec.major,
      currentSemester: 8,
      academicStanding: 'Good Standing',
      advisingReason: 'More than 2 failed courses in a season',
      workflowStatus: 'Pending Approval',
      blockingStep: 'Coordinator approval',
      assignedAdvisor: spec.adv._id,
      walletBalance: 4000,
    });
    await seedCurriculumHistory({ student: st, allCourses, maxCompletedSem: 7, failCodes: [spec.failCode] });
    await ExitExamRequest.create({
      student: st._id,
      advisor: spec.adv._id,
      course: courseByCode.get(spec.failCode)._id,
      reason: `${spec.failCode} cannot be repeated before expected graduation next year.`,
      status: 'Pending',
    });
    // Also create a valid Submitted Graduation Plan (places all remaining including failed retake in Winter 2027/2028)
    const placements = await buildValidGradPlanPlacements({ student: st, terms: PLAN_TERMS });
    await GraduationPlan.create({
      advisor: spec.adv._id,
      student: st._id,
      status: 'Submitted',
      terms: PLAN_TERMS,
      placements,
      submittedAt: new Date(spec.subDate),
    });
  }

  // 5i. Ramy Hesham -> Pre-seeded Rejected ExitExamRequest (Req 115 shows all 3 statuses: Pending, Approved, Rejected!)
  const { student: ramy } = await createStudentAccount({
    fullName: 'Ramy Hesham',
    email: 'ramy.hesham@student.guc.edu.eg',
    studentId: '67-90023',
    studentType: 'Advising Student',
    major: 'Computer Science',
    currentSemester: 6,
    academicStanding: 'Good Standing',
    advisingReason: 'Unattended courses',
    workflowStatus: 'Draft',
    blockingStep: 'Advisor to complete the draft',
    assignedAdvisor: advisor._id,
    walletBalance: 3000,
  });
  await seedCurriculumHistory({ student: ramy, allCourses, maxCompletedSem: 5, failCodes: ['CSEN 501'] });
  await ExitExamRequest.create({
    student: ramy._id,
    advisor: advisor._id,
    course: courseByCode.get('CSEN 501')._id,
    reason: 'Requested exit exam for CSEN 501.',
    status: 'Rejected',
    responseNote: 'CSEN 501 is offered next Winter and must be repeated before graduation.',
    decidedBy: coordinator._id,
    decidedAt: new Date('2026-11-18T11:00:00.000Z'),
  });

  // =========================================================================
  // 6. DOMAIN H: PROBATION WARNINGS (Req 118 — Fix Ali + Live Trigger Primary & Backup)
  // =========================================================================
  const ali = await Student.findOne({ email: 'ali.mostafa@student.guc.edu.eg' });
  if (ali) {
    await SemesterStanding.deleteMany({ student: ali._id });
    await SemesterStanding.insertMany([
      {
        student: ali._id,
        term: winter2526._id,
        academicYear: '2025/2026',
        season: 'Winter',
        ordinal: semesterOrdinal('2025/2026', 'Winter'),
        cumulativeGpa: 3.85,
        standing: 'Probation',
        revision: 1,
        finalizedAt: new Date('2025-12-21T10:00:00.000Z'),
        finalizedBy: coordinator._id,
        checkPending: false,
      },
      {
        student: ali._id,
        term: spring2526._id,
        academicYear: '2025/2026',
        season: 'Spring',
        ordinal: semesterOrdinal('2025/2026', 'Spring'),
        cumulativeGpa: 3.92,
        standing: 'Probation',
        revision: 1,
        finalizedAt: new Date('2026-05-23T10:00:00.000Z'),
        finalizedBy: coordinator._id,
        checkPending: false,
      },
    ]);
    await ProbationWarning.updateOne(
      { student: ali._id },
      { $set: { term: spring2526._id, termLabel: '2025/2026 Spring' } }
    );
  }

  // Live Trigger Primary (Youssef Adel) & Backup (Salma Tarek):
  // Each has 1 finalized Probation standing in 2025/2026 Winter (ord 4050) and NO 2025/2026 Spring standing yet!
  // Finalizing 2025/2026 Spring with GPA >= 3.70 immediately triggers a new 2-consecutive-semester warning!
  for (const spec of [
    { fullName: 'Youssef Adel', email: 'youssef.adel@student.guc.edu.eg', studentId: '67-90024', major: 'Computer Science', adv: mona, gpa: 3.84 },
    { fullName: 'Salma Tarek', email: 'salma.tarek@student.guc.edu.eg', studentId: '67-90025', major: 'DMET', adv: karim, gpa: 3.79 },
  ]) {
    const { student: st } = await createStudentAccount({
      fullName: spec.fullName,
      email: spec.email,
      studentId: spec.studentId,
      studentType: 'Advising Student',
      major: spec.major,
      currentSemester: 5,
      academicStanding: 'Probation',
      advisingReason: 'Probation',
      workflowStatus: 'Draft',
      blockingStep: 'Advisor to complete the draft',
      assignedAdvisor: spec.adv._id,
      walletBalance: 3000,
    });
    await seedCurriculumHistory({ student: st, allCourses, maxCompletedSem: 4, gpaGrade: 'D' });
    await SemesterStanding.create({
      student: st._id,
      term: winter2526._id,
      academicYear: '2025/2026',
      season: 'Winter',
      ordinal: semesterOrdinal('2025/2026', 'Winter'),
      cumulativeGpa: spec.gpa,
      standing: 'Probation',
      revision: 1,
      finalizedAt: new Date('2025-12-21T10:00:00.000Z'),
      finalizedBy: coordinator._id,
      checkPending: false,
    });
  }

  // Also give Omar Nabil a Good Standing record for 2025/2026 Winter (ord 4050) so he stays non-consecutive!
  if (omar) {
    await SemesterStanding.create({
      student: omar._id,
      term: winter2526._id,
      academicYear: '2025/2026',
      season: 'Winter',
      ordinal: semesterOrdinal('2025/2026', 'Winter'),
      cumulativeGpa: 2.2,
      standing: 'Good Standing',
      revision: 1,
      finalizedAt: new Date('2025-12-21T10:00:00.000Z'),
      finalizedBy: coordinator._id,
      checkPending: false,
    });
  }

  // =========================================================================
  // 7. DOMAIN F: EXTRA HOURS — FIX EHR-DEMO-009 + FULL SUCCESS/FAILURE/BACKUP SUITE
  //    (Reqs 83, 87, 90, 91, 92, 93, 94, 95, 96, 102)
  // =========================================================================

  // 7a. Fix EHR-DEMO-009 (Hana Mahmoud): change course from CSEN 701 (duplicate with EHR-DEMO-005!)
  //     to DMET 502 (not yet activated for Hana, eligible in Winter, free clash-free slots!)
  const hana = await Student.findOne({ email: 'hana.mahmoud@student.guc.edu.eg' });
  const ehr009 = await ExtraHoursRequest.findOne({ reference: 'EHR-DEMO-009' });
  if (hana && ehr009 && dmet502) {
    ehr009.items = [{
      course: dmet502._id,
      code: dmet502.code,
      name: dmet502.name,
      creditHours: dmet502.creditHours,
      requestedHours: 1,
      classification: 'New',
      ratePerHour: 800,
      subtotal: 800,
    }];
    ehr009.requestedHours = 1;
    ehr009.totalCost = 800;
    ehr009.history = (ehr009.history || []).filter((h) => h.action !== 'DemoCreated');
    await ehr009.save();
  }

  // Helper: create a clean Sem 7 CS student with an exact 27h Draft (std=28h, max+3=31h)
  // holding CSEN 501(6) + CSEN 502(6) + MATH 501(4) + DMET 502(6) + CSEN 701(5) = 27h.
  // Adding CSEN 703(4h) -> 31h (3 extra hours = 2400 EGP) is 100% live-eligible & clash-free!
  // Adding CSEN 503(4h) -> 31h (3 extra hours = 2400 EGP) is ALSO 100% live-eligible & clash-free!
  async function createExtraHoursStudent({ fullName, email, studentId, adv, walletBalance, assignInstallment, workflowStatus = 'Draft', baseCourses = ['CSEN 501', 'CSEN 502', 'MATH 501', 'DMET 502', 'CSEN 701'] }) {
    const { student } = await createStudentAccount({
      fullName,
      email,
      studentId,
      studentType: 'Advising Student',
      major: 'Computer Science',
      currentSemester: 7,
      academicStanding: 'Good Standing',
      advisingReason: 'Unattended courses',
      workflowStatus,
      blockingStep: workflowStatus === 'Awaiting Payment Choice' ? 'Student payment choice' : 'Advisor to complete the draft',
      assignedAdvisor: adv._id,
      walletBalance,
    });
    // Complete Sem 1–4 + Sem 6 + all Sem 5 courses NOT in our draft/request pool (skip CSEN 501, 502, 503, 605, MATH 501, DMET 502)
    await seedCurriculumHistory({
      student,
      allCourses,
      maxCompletedSem: 6,
      skipCodes: ['CSEN 501', 'CSEN 502', 'CSEN 503', 'CSEN 605', 'MATH 501', 'DMET 502'],
    });
    const pick = await pickValidSlotsForCourses({
      courseCodes: baseCourses,
      termId: winter2627._id,
      courseByCode,
      offeringByCourseTerm,
      occupancy,
    });
    await StudentSchedule.insertMany(
      pick.chosen.map((sl) => ({ studentId: student._id, slotId: sl._id, termId: winter2627._id, status: 'Draft' }))
    );
    await ensureDraftMatchesSchedule(student, winter2627._id);
    let inst = null;
    if (assignInstallment && instPlan) {
      inst = await assignUpcomingInstallments({ student, plan: instPlan, coordinator });
    }
    return { student, inst };
  }

  // Must reconcile assignedCount before submitRequest/payment checks read CourseSlot.assignedCount
  await reconcileAllSlotCounts();

  // Create 5 clean Extra Hours students covering EVERY Req 83/87/90/91/92/93/94/95/96/102 scenario + backup!
  // Student EH-1 (Adham Samir): Wallet=10000, Installments=YES
  //   -> 1 Awaiting Payment Choice (CSEN 703, 3h, 2400 EGP) for Req 91 Wallet Pay PRIMARY / Req 92 Defer PRIMARY
  //   -> 1 Pending (CSEN 503, 3h, 2400 EGP) for Req 87 Approve PRIMARY
  const eh1 = await createExtraHoursStudent({
    fullName: 'Adham Samir', email: 'adham.samir@student.guc.edu.eg', studentId: '67-90026',
    adv: mona, walletBalance: 10000, assignInstallment: true, workflowStatus: 'Awaiting Payment Choice',
  });
  // Student EH-2 (Nouran Hesham): Wallet=10000, Installments=YES
  //   -> 1 Awaiting Payment Choice (CSEN 703, 3h, 2400 EGP) for Req 91 Wallet Pay BACKUP / Req 92 Defer BACKUP
  //   -> 1 Pending (CSEN 503, 3h, 2400 EGP) for Req 87 Approve BACKUP
  const eh2 = await createExtraHoursStudent({
    fullName: 'Nouran Hesham', email: 'nouran.hesham@student.guc.edu.eg', studentId: '67-90027',
    adv: karim, walletBalance: 10000, assignInstallment: true, workflowStatus: 'Awaiting Payment Choice',
  });
  // Student EH-3 (Marwan Tarek): Wallet=200 (INSUFFICIENT! < 2400), Installments=NO (NO UPCOMING INSTALLMENT!)
  //   -> 1 Awaiting Payment Choice (CSEN 703, 3h, 2400 EGP) -> FAILS Req 91 Wallet (422) AND FAILS Req 92 Defer (409)!
  //   -> 1 Pending (CSEN 503, 3h, 2400 EGP) for Req 87 Reject PRIMARY
  const eh3 = await createExtraHoursStudent({
    fullName: 'Marwan Tarek', email: 'marwan.tarek@student.guc.edu.eg', studentId: '67-90028',
    adv: mona, walletBalance: 200, assignInstallment: false, workflowStatus: 'Awaiting Payment Choice',
  });
  // Student EH-4 (Hager Khaled): Wallet=10000, Installments=YES
  //   -> 1 Awaiting Payment Choice (CSEN 703, 3h, 2400 EGP) -> Extra Backup for Req 92 Defer!
  //   -> 2 Pending (CSEN 503 & CSEN 605) -> Req 87 Reject BACKUP + Req 96 Withdraw PRIMARY
  const eh4 = await createExtraHoursStudent({
    fullName: 'Hager Khaled', email: 'hager.khaled@student.guc.edu.eg', studentId: '67-90029',
    adv: karim, walletBalance: 10000, assignInstallment: true, workflowStatus: 'Awaiting Payment Choice',
  });
  // Student EH-5 (Tarek Nabil): Wallet=10000, Installments=YES
  //   -> 1 Pending (CSEN 703) -> Req 96 Withdraw BACKUP
  //   -> 2 Succeeded Payments (Req 102 Refund Backup + Req 94 permanent Paid Receipt!)
  //   -> 1 Outstanding Deferred (Req 102 Cancel Backup + Req 94 permanent Deferred Confirmation!)
  //   -> 1 Failed Gateway Payment (Req 93 Backup!) + 1 Cancelled Gateway Payment (Req 93/95!)
  //   -> 1 Cancelled Deferred Charge (Req 102 failure test on already-cancelled deferred!)
  const eh5 = await createExtraHoursStudent({
    fullName: 'Tarek Nabil', email: 'tarek.nabil@student.guc.edu.eg', studentId: '67-90030',
    adv: advisor, walletBalance: 10000, assignInstallment: true, workflowStatus: 'Draft',
  });

  await reconcileAllSlotCounts();

  async function submitRealExtraHours(advUser, student, courseCode, hours) {
    const c = courseByCode.get(courseCode);
    const { request } = await submitRequest(advUser._id, {
      studentId: String(student._id),
      termId: String(winter2627._id),
      items: [{ courseId: String(c._id), requestedHours: hours }],
      submissionKey: crypto.randomUUID(),
    });
    return request;
  }

  async function approveToAwaiting(ehDoc) {
    ehDoc.decision = 'Approved';
    ehDoc.responseNote = 'Approved after verifying credit allowance and course eligibility.';
    ehDoc.decidedBy = coordinator._id;
    ehDoc.decidedAt = new Date();
    ehDoc.settlementStatus = 'Awaiting Payment Choice';
    ehDoc.history.push({ action: 'Approved', actor: coordinator._id, note: ehDoc.responseNote, at: new Date() });
    await ehDoc.save();
    return ehDoc;
  }

  // Create the 5 live-approvable Pending requests (+ existing EHR-DEMO-008 = 6 Pending total!)
  await submitRealExtraHours(mona, eh1.student, 'CSEN 503', 3);    // Pending #2 (Req 87 Approve Primary)
  await submitRealExtraHours(karim, eh2.student, 'CSEN 503', 3);   // Pending #3 (Req 87 Approve Backup)
  await submitRealExtraHours(mona, eh3.student, 'CSEN 503', 3);    // Pending #4 (Req 87 Reject Primary)
  await submitRealExtraHours(karim, eh4.student, 'CSEN 503', 3);   // Pending #5 (Req 87 Reject Backup)
  await submitRealExtraHours(karim, eh4.student, 'CSEN 605', 3);   // Pending #6 (Req 96 Withdraw Primary)
  await submitRealExtraHours(advisor, eh5.student, 'CSEN 703', 3); // Pending #7 (Req 96 Withdraw Backup)

  // Create the 4 live-settleable Awaiting Payment Choice requests (+ fixed EHR-DEMO-009 = 5 Awaiting total!)
  await approveToAwaiting(await submitRealExtraHours(mona, eh1.student, 'CSEN 703', 3));  // Wallet/Defer Primary
  await approveToAwaiting(await submitRealExtraHours(karim, eh2.student, 'CSEN 703', 3)); // Wallet/Defer Backup
  await approveToAwaiting(await submitRealExtraHours(mona, eh3.student, 'CSEN 703', 3));  // Insuff Wallet (422) + No Inst (409) FAILURE!
  await approveToAwaiting(await submitRealExtraHours(karim, eh4.student, 'CSEN 703', 3)); // Defer Extra Backup

  // Create 2 more Succeeded Payments + 1 Outstanding Deferred + 1 Failed Gateway + 1 Cancelled Gateway + 1 Cancelled Deferred on eh5
  // (These are clean historical records so Req 93, 94, 95, 102 all have primary + backup + failure!)
  const eh5Paid1 = await approveToAwaiting(await submitRealExtraHours(advisor, eh5.student, 'CSEN 503', 3));
  eh5Paid1.settlementOption = 'Wallet';
  eh5Paid1.settlementPreference = 'Pay Now';
  eh5Paid1.settlementStatus = 'Paid';
  eh5Paid1.paymentReference = 'PAY-M2-SUCC-001';
  eh5Paid1.activatedAt = new Date('2026-11-27T10:00:00.000Z');
  eh5Paid1.activatedHours = 3;
  eh5Paid1.history.push({ action: 'Paid', actor: coordinator._id, note: 'Settled via wallet.', at: new Date('2026-11-27T10:00:00.000Z') });
  await eh5Paid1.save();
  await ExtraHoursPayment.create({
    request: eh5Paid1._id, student: eh5.student._id, method: 'Wallet', amount: 2400, currency: 'EGP',
    status: 'Succeeded', reference: 'PAY-M2-SUCC-001', paidAt: new Date('2026-11-27T10:00:00.000Z'),
  });

  const eh5Paid2 = await approveToAwaiting(await submitRealExtraHours(advisor, eh5.student, 'CSEN 605', 3));
  eh5Paid2.settlementOption = 'Wallet';
  eh5Paid2.settlementPreference = 'Pay Now';
  eh5Paid2.settlementStatus = 'Paid';
  eh5Paid2.paymentReference = 'PAY-M2-SUCC-002';
  eh5Paid2.activatedAt = new Date('2026-11-27T11:00:00.000Z');
  eh5Paid2.activatedHours = 3;
  eh5Paid2.history.push({ action: 'Paid', actor: coordinator._id, note: 'Settled via wallet (receipt backup).', at: new Date('2026-11-27T11:00:00.000Z') });
  await eh5Paid2.save();
  await ExtraHoursPayment.create({
    request: eh5Paid2._id, student: eh5.student._id, method: 'Wallet', amount: 2400, currency: 'EGP',
    status: 'Succeeded', reference: 'PAY-M2-SUCC-002', paidAt: new Date('2026-11-27T11:00:00.000Z'),
  });

  // 1 more Outstanding Deferred Charge (total 3 Outstanding!)
  const eh5Def = await approveToAwaiting(await submitRealExtraHours(advisor, eh5.student, 'CSEN 703', 3));
  const defDoc = await DeferredExtraHoursCharge.create({
    request: eh5Def._id,
    student: eh5.student._id,
    installment: eh5.inst._id,
    installmentReference: eh5.inst.reference,
    installmentLabel: eh5.inst.label,
    dueDate: eh5.inst.dueDate,
    amount: 2400,
    currency: 'EGP',
    status: 'Outstanding',
    confirmedAt: new Date('2026-11-27T12:00:00.000Z'),
    confirmedBy: coordinator._id,
    reference: 'DEF-M2-OUT-001',
  });
  eh5Def.settlementOption = 'Next Installment';
  eh5Def.settlementPreference = 'Next Installment';
  eh5Def.settlementStatus = 'Deferred to Next Installment';
  eh5Def.deferredCharge = defDoc._id;
  eh5Def.activatedAt = new Date('2026-11-27T12:00:00.000Z');
  eh5Def.activatedHours = 3;
  eh5Def.history.push({ action: 'Deferred', actor: coordinator._id, note: 'Added to next installment.', at: new Date('2026-11-27T12:00:00.000Z') });
  await eh5Def.save();

  // 1 Failed Gateway payment backup (Req 93 Backup!) + 1 Cancelled Gateway payment (Req 93/95!)
  const eh5FailGw = await approveToAwaiting(await submitRealExtraHours(advisor, eh5.student, 'CSEN 703', 3));
  const failGwPay = await ExtraHoursPayment.create({
    request: eh5FailGw._id, student: eh5.student._id, method: 'Gateway', amount: 2400, currency: 'EGP',
    status: 'Failed', checkoutGeneration: 1, reference: 'PAY-M2-FAIL-GW1',
  });
  eh5FailGw.settlementPreference = 'Pay Now';
  eh5FailGw.settlementStatus = 'Failed';
  eh5FailGw.gatewayAttempt = failGwPay._id;
  eh5FailGw.history.push({ action: 'PaymentFailed', actor: coordinator._id, note: 'Gateway payment failed.', at: new Date('2026-11-27T13:00:00.000Z') });
  await eh5FailGw.save();

  const eh5CanGw = await approveToAwaiting(await submitRealExtraHours(advisor, eh5.student, 'CSEN 703', 3));
  const canGwPay = await ExtraHoursPayment.create({
    request: eh5CanGw._id, student: eh5.student._id, method: 'Gateway', amount: 2400, currency: 'EGP',
    status: 'Cancelled', checkoutGeneration: 1, reference: 'PAY-M2-CANC-GW1',
  });
  eh5CanGw.settlementPreference = 'Pay Now';
  eh5CanGw.settlementStatus = 'Cancelled';
  eh5CanGw.gatewayAttempt = canGwPay._id;
  eh5CanGw.history.push({ action: 'PaymentCancelled', actor: coordinator._id, note: 'Student cancelled Stripe Checkout.', at: new Date('2026-11-27T14:00:00.000Z') });
  await eh5CanGw.save();

  // 1 already-Cancelled Deferred Charge (Req 102 failure case on already-cancelled deferred!)
  const eh5CanDef = await approveToAwaiting(await submitRealExtraHours(advisor, eh5.student, 'CSEN 703', 3));
  const canDefDoc = await DeferredExtraHoursCharge.create({
    request: eh5CanDef._id,
    student: eh5.student._id,
    installment: eh5.inst._id,
    installmentReference: eh5.inst.reference,
    installmentLabel: eh5.inst.label,
    dueDate: eh5.inst.dueDate,
    amount: 2400,
    currency: 'EGP',
    status: 'Cancelled',
    confirmedAt: new Date('2026-11-26T12:00:00.000Z'),
    confirmedBy: coordinator._id,
    reference: 'DEF-M2-CANC-001',
  });
  eh5CanDef.settlementOption = 'Next Installment';
  eh5CanDef.settlementPreference = 'Next Installment';
  eh5CanDef.settlementStatus = 'Cancelled';
  eh5CanDef.deferredCharge = canDefDoc._id;
  eh5CanDef.reversal = {
    kind: 'Deferred Charge Cancelled',
    reason: 'Previously cancelled deferred charge (failure fixture for double cancellation).',
    by: coordinator._id,
    at: new Date('2026-11-27T15:00:00.000Z'),
    amount: 2400,
  };
  await eh5CanDef.save();

  // Req 55: Ensure Omar Nabil (64-20046) has Winter, Spring, Summer, First Makeup, and Second Makeup in 2023/2024
  const omarTranscriptStudent = await Student.findOne({ studentId: '64-20046' });
  const phys202 = courseByCode.get('PHYS 202');
  const elct201 = courseByCode.get('ELCT 201');
  if (omarTranscriptStudent && phys202 && elct201) {
    await CourseRecord.updateOne(
      { student: omarTranscriptStudent._id, course: phys202._id, term: '2023/2024 Spring' },
      { $set: { grade: 'F' } }
    );
    await CourseRecord.updateOne(
      { student: omarTranscriptStudent._id, course: phys202._id, term: '2023/2024 First Makeup' },
      { $setOnInsert: { status: 'Completed', grade: 'F', semester: 2 } },
      { upsert: true }
    );
    await CourseRecord.updateOne(
      { student: omarTranscriptStudent._id, course: phys202._id, term: '2023/2024 Second Makeup' },
      { $setOnInsert: { status: 'Completed', grade: 'B-', semester: 2 } },
      { upsert: true }
    );
    await CourseRecord.updateOne(
      { student: omarTranscriptStudent._id, course: elct201._id, term: '2023/2024 Spring' },
      { $set: { term: '2023/2024 Summer' } }
    );
  }

  // Final pass: reconcile every CourseSlot.assignedCount from real StudentSchedule rows
  const reconciled = await reconcileAllSlotCounts();

  return {
    users: await User.countDocuments(),
    students: await Student.countDocuments(),
    terms: await AcademicTerm.countDocuments(),
    offerings: await CourseOffering.countDocuments(),
    slots: await CourseSlot.countDocuments(),
    swaps: await SwapRequest.countDocuments(),
    slotChanges: await SlotChangeRequest.countDocuments(),
    mandatoryRemovals: await MandatoryRemovalRequest.countDocuments(),
    extraHours: await ExtraHoursRequest.countDocuments(),
    extraPayments: await ExtraHoursPayment.countDocuments(),
    deferredCharges: await DeferredExtraHoursCharge.countDocuments(),
    graduationPlans: await GraduationPlan.countDocuments(),
    exitExams: await ExitExamRequest.countDocuments(),
    semesterStandings: await SemesterStanding.countDocuments(),
    reconciledSlotCounts: reconciled,
  };
}

async function seedM2Complete(db) {
  await restoreBaseline(db);
  return augmentForMilestone2();
}

if (require.main === module) {
  (async () => {
    const uri = resolveUri();
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
    console.log(`Connected to ${mongoose.connection.db.databaseName}. Seeding complete Milestone 2 dataset...`);
    const summary = await seedM2Complete(mongoose.connection.db);
    console.log('Seed complete:', JSON.stringify(summary, null, 2));
    await mongoose.disconnect();
  })().catch((err) => {
    console.error('Milestone 2 seed failed:', err);
    process.exit(1);
  });
}

module.exports = { seedM2Complete, augmentForMilestone2 };
