const { buildAcademicHistory, parseTerm } = require('./academicHistoryService');
const { deriveAllowance, ENGLISH_CODES } = require('./advisingOverviewService');
const GraduationPlan = require('../models/GraduationPlan');
const CourseRecord = require('../models/CourseRecord');
const {
  planningTerms,
  termLabel,
  termSemestersFor,
  creditLimitsFor,
  validatePlan,
} = require('./graduationPlanService');

/**
 * AI Academic Path: the routes to graduation.
 *
 * Everything in this file is deterministic. The routes are built from the same
 * remaining-course list, season rules, prerequisite order and req 59 credit
 * allowances that graduation plans are validated against, so a route can never
 * break an academic rule. Gemini only explains these routes afterwards
 * (academicPathAdviceService.js); it never decides where a course goes.
 */

/** How many terms ahead a route may look before it is declared unreachable. */
const HORIZON_TERMS = 32;

/** The balanced route takes this share of each term's credit-hour allowance. */
const BALANCED_LOAD = 0.8;

/**
 * Credit hours in one Summer round (the university runs two). A student with
 * an accepted graduation plan may take more. Req 59 gives Summer no allowance
 * of its own, so these are the figures the product owner gave for this feature.
 */
const SUMMER_ROUND_LIMIT = 10;
/**
 * From the Summer Regulations: at most 3 courses in a round, language courses
 * and faculty courses cannot share a round, and a course cannot be taken in
 * both rounds (a course is placed once, so that holds by construction).
 */
const SUMMER_ROUND_MAX_COURSES = 3;
const isLanguageCourse = (course) => ENGLISH_CODES.has(course.code) || /german/i.test(course.name ?? '');

/**
 * The first makeup exam costs LE 3,900 per course (GUC price policy, which is
 * written for 2025/2026). Shown with the makeup route so the student sees what
 * the shortcut costs; it is a fact from the policy, not a calculation.
 */
/**
 * From the General Study Regulations. A student carrying under 60% of the
 * regular load is not full-time (ministry registration, military deferment).
 * Study may not run past the normal duration plus 65%: 10 semesters for the
 * five-year engineering degree gives 16. A cumulative GPA of 3.70 (D+) or
 * better is needed to graduate.
 */
const MIN_LOAD_SHARE = 0.6;
const NORMAL_SEMESTERS = 10;
const MAX_SEMESTERS = Math.floor(NORMAL_SEMESTERS * 1.65);
const GRADUATION_GPA = 3.7;

/**
 * Engineering Bachelor Thesis Regulations and the curriculum sheet: the thesis
 * is a full-load semester, done in a Winter or Spring semester, by default the
 * 8th, and only once the student is eligible (at most two missing core courses
 * from the first six semesters, at most two missing humanities, RPW 401 passed).
 * Courses beside it cost extra hours and need approval, so the baseline plan
 * puts none next to it. The thesis is not a catalogue course, so nothing in a
 * student's record says whether it is done: a student already in semester 8 is
 * taken to be writing it now, and anyone earlier still has it ahead.
 */
const THESIS_SEMESTER = 8;
const THESIS_MAX_MISSING = 2;
const THESIS_COURSE = {
  id: '__thesis__',
  code: 'Thesis',
  name: 'Bachelor thesis (a full-load semester)',
  creditHours: 0,
  isRetake: false,
  isThesis: true,
};

/**
 * Thesis regulations, "Study Duration": a delayed student registered in the
 * GUC thesis may take up to 2 core courses in parallel, plus one German level
 * and/or one humanity course. The thesis is a full load, so every course
 * beside it is paid as extra hours (LE 5,300 an hour in the price policy), and
 * nobody may go over 34 hours in a semester (Req 83).
 */
const THESIS_ALONGSIDE = { core: 2, language: 1, humanity: 1 };
const MAX_SEMESTER_HOURS = 34;
const EXTRA_HOUR_FEE_LE = 5300;
/** A thesis graded 5.0 may be repeated once, with a new topic. */
const THESIS_REPEAT_COURSE = {
  id: '__thesis_repeat__',
  code: 'Thesis (repeat)',
  name: 'Repeated bachelor thesis (a full-load semester)',
  creditHours: 0,
  isRetake: true,
  isThesis: true,
};
/** Abroad: a German-scale GPA of 2.5 or better, German level 4 and RPW done, no disciplinary action. */
const ABROAD_MAX_GPA = 2.5;
/**
 * Cumulative GPA 3.70 or better is needed to start the thesis, but a future GPA
 * cannot be known. The plan assumes every course still to come earns a B (2.0),
 * which is stated on the page.
 */
const ASSUMED_FUTURE_GRADE = 2.0;

/**
 * The curriculum sheet and the MET bylaws put four electives (two each in
 * semesters 9 and 10, 4 hours each) and a 2-hour Seminar (semester 10) on every
 * student, but the course catalogue lists none of them. They are planned as
 * placeholders the student chooses later; the ones already taken are subtracted.
 */
const ELECTIVES_REQUIRED = 4;
const ELECTIVE_HOURS = 4;
const SEMINAR_HOURS = 2;
const plannedExtras = (electivesTaken) => {
  if (!Number.isInteger(electivesTaken)) return [];
  const extras = [];
  // The numbering keeps the last electives (semester 10) when some are already done.
  const stillOwed = Math.max(0, ELECTIVES_REQUIRED - electivesTaken);
  for (let slot = 0; slot < stillOwed; slot += 1) {
    const number = ELECTIVES_REQUIRED - stillOwed + slot + 1;
    extras.push({
      id: `__elective_${number}__`,
      code: `Elective ${number}`,
      name: 'Elective of your choice',
      creditHours: ELECTIVE_HOURS,
      courseType: 'Elective',
      recommendedSemester: number <= 2 ? 9 : 10,
      offeringSeasons: ['Winter', 'Spring'],
      summerRounds: [],
      prerequisites: [],
      isRetake: false,
      isPlaceholder: true,
    });
  }
  extras.push({
    id: '__seminar__',
    code: 'Seminar',
    name: 'Seminar',
    creditHours: SEMINAR_HOURS,
    courseType: 'Core',
    recommendedSemester: 10,
    offeringSeasons: ['Spring'],
    summerRounds: [],
    prerequisites: [],
    isRetake: false,
    isPlaceholder: true,
  });
  return extras;
};

const isHumanity = (course) => course.courseType === 'Huma' || course.code === 'MNGT 601';

const MAKEUP_FEE_LE = 3900;
const SECOND_MAKEUP_FEE_LE = 7700;
/** After the first attempt a student may sit a second one only with at most this many failed courses. */
const SECOND_MAKEUP_MAX_FAILED = 2;
const SUMMER_ROUND_LIMIT_WITH_PLAN = 12;

const ROUTES = [
  {
    id: 'fastest',
    label: 'Fastest route',
    description: 'Takes the full credit-hour allowance every term, hardest prerequisite chains first.',
    loadFactor: 1,
    followsCurriculum: false,
  },
  {
    id: 'balanced',
    label: 'Balanced route',
    description: 'Keeps each term to about 80% of the allowance, so no semester is overloaded.',
    loadFactor: BALANCED_LOAD,
    followsCurriculum: false,
  },
  {
    id: 'curriculum',
    label: 'Curriculum pace',
    description: 'Follows the programme map: a course is never taken before its recommended semester.',
    loadFactor: 1,
    followsCurriculum: true,
  },
  {
    id: 'summer',
    label: 'Fastest with Summer',
    description:
      'The fastest route, also using Summer Round 1 and 2 for the courses those rounds usually run.',
    loadFactor: 1,
    followsCurriculum: false,
    // 'usual': a course only goes in the Summer round that usually runs it.
    useSummer: 'usual',
    // The fastest route: a student who pays for extra hours anyway may also take courses beside the thesis.
    alongside: true,
    // Summer offerings are not confirmed until the university publishes them,
    // so this route is shown as a possibility and never recommended.
    conditional: true,
  },
];

// The same route when courses may also go in the other round, if enough students register.
const SUMMER_BEST_CASE = { ...ROUTES.find((route) => route.id === 'summer'), useSummer: 'demand' };

/**
 * General Study Regulations, "Prerequisites / Co-requisites": with academic
 * advising, a student who failed a prerequisite may attend the advanced course
 * anyway if the coursework mark was passing (at least D). So this route lets
 * the courses that wait on a failed course start before it is passed. The
 * failed course itself still has to be passed.
 */
const EXCEPTION_ROUTE = {
  id: 'exception',
  label: 'If your Advisor approves',
  description:
    'The fastest route, with the courses that wait on a failed course allowed to start before you pass it.',
  loadFactor: 1,
  followsCurriculum: false,
  waive: true,
  conditional: true,
};

/**
 * Regulations: after failing a course a student may repeat it at most 2 more
 * times, so a course gets 3 attempts in all. Makeup exams are a separate chance
 * and are not counted here.
 */
const MAX_REPEATS = 2;

/** The courses a route takes beside the thesis, with their extra hours and the fee, or null if none. */
const describeBeside = (route) => {
  const courses = route.terms.flatMap((term) => term.courses.filter((course) => course.besideThesis));
  if (!courses.length) return null;
  const extraHours = courses.reduce((sum, course) => sum + course.creditHours, 0);
  return { courses: courses.map((course) => course.code), extraHours, feeLE: extraHours * EXTRA_HOUR_FEE_LE };
};

/** The fastest route with the few courses the thesis regulations allow beside the thesis. */
const THESIS_ALONGSIDE_ROUTE = {
  id: 'thesisAlongside',
  label: 'Fastest with courses beside the thesis',
  description:
    'The fastest route, taking up to 2 core courses and a German or humanity course beside the thesis, for extra hours fees.',
  loadFactor: 1,
  followsCurriculum: false,
  alongside: true,
  conditional: true,
};

/** The fastest route if the thesis is graded 5.0 and has to be repeated straight away. */
const THESIS_REPEAT_ROUTE = {
  id: 'thesisRepeat',
  label: 'If the thesis is repeated',
  description: 'The fastest route if the thesis is graded 5.0 and repeated in the next semester, with a new topic.',
  loadFactor: 1,
  followsCurriculum: false,
  repeatThesis: true,
  conditional: true,
};

const MAKEUP_ROUTE = {
  id: 'makeup',
  label: 'If you pass the makeup exam',
  description:
    'The fastest route, with your failed course from last term cleared at the first makeup exam instead of repeated.',
  loadFactor: 1,
  followsCurriculum: false,
  conditional: true,
};

const SECOND_MAKEUP_ROUTE = {
  id: 'makeup2',
  label: 'If you pass the second makeup',
  description:
    'The fastest route, if you fail the first makeup but pass the second one in the following makeup period.',
  loadFactor: 1,
  followsCurriculum: false,
  conditional: true,
};

/**
 * The Summer round(s) that usually run a course: Round 1 runs the Winter
 * courses and Round 2 the Spring ones. A course with explicit `summerRounds`
 * (set by an Administrator) uses those instead. Any other round is possible
 * only if enough students register for the course, so it is flagged.
 */
const usualSummerRounds = (course) => {
  if ((course.summerRounds ?? []).length) return course.summerRounds;
  const seasons = course.offeringSeasons ?? [];
  return [seasons.includes('Winter') ? 1 : null, seasons.includes('Spring') ? 2 : null].filter(Boolean);
};

const FINISH_MONTH = { Winter: 'January', Spring: 'June', 'Summer 1': 'July', 'Summer 2': 'August' };

const SUMMER_ROUNDS = [1, 2];

/**
 * The Winter or Spring term whose revision week is next: the first regular
 * term that starts after `now`. Summer rounds are skipped because makeups are
 * not held in them.
 */
const nextRegularTerm = (now) => planningTerms(now).find((term) => term.season !== 'Summer');

/**
 * Where a makeup for a course failed in `parsed` is held: the revision week of
 * the following regular term (a Winter course in Spring, a Spring course in
 * the next Winter). A course failed in Summer has no makeup window here.
 */
const makeupTermAfter = (parsed) => {
  const startYear = Number(parsed.academicYear.slice(0, 4));
  if (parsed.session === 'Winter') return { season: 'Spring', academicYear: parsed.academicYear };
  if (parsed.session === 'Spring') return { season: 'Winter', academicYear: `${startYear + 1}/${startYear + 2}` };
  return null;
};

/**
 * Failed courses that a makeup exam could still clear.
 *
 * The exam is held in the revision week of the term after the one the course
 * was failed in, so it only helps while that week is still ahead: the course
 * must have been failed in the term just before the next regular term, and not
 * re-sat already (a second failed attempt, or any makeup row, means the chance
 * is used). A course failed any earlier waits for its regular season.
 */
const makeupCandidates = (history, now = new Date()) => {
  const upcoming = nextRegularTerm(now);
  const attempts = new Map();
  (history.completed ?? []).forEach((row) => {
    const id = String(row.course.id);
    attempts.set(id, [...(attempts.get(id) ?? []), row]);
  });

  return history.remaining.filter((course) => {
    if (!course.isRetake) return false;
    const tries = attempts.get(String(course.id)) ?? [];
    if (tries.length !== 1 || tries[0].passed) return false;
    const parsed = parseTerm(tries[0].term);
    const held = parsed && makeupTermAfter(parsed);
    return Boolean(held) && held.season === upcoming.season && held.academicYear === upcoming.academicYear;
  });
};

/** The same courses, with a failed prerequisite no longer blocking the courses that need it. */
const waivePrerequisites = (remaining, retakeIds) =>
  remaining.map((course) => ({
    ...course,
    prerequisites: (course.prerequisites ?? []).map((prerequisite) =>
      retakeIds.has(String(prerequisite.id)) ? { ...prerequisite, passed: true, waived: true } : prerequisite
    ),
  }));

/**
 * How many repeats of each failed course are left. Only the ones close to the
 * limit are returned: one repeat left, or none.
 */
const repeatLimitsFor = (history) => {
  const failedTries = new Map();
  (history.completed ?? []).forEach((row) => {
    const parsed = parseTerm(row.term);
    // A makeup attempt is a separate chance, not a repeat of the course.
    if (row.passed || (parsed && /Makeup/.test(parsed.session))) return;
    const id = String(row.course.id);
    failedTries.set(id, (failedTries.get(id) ?? 0) + 1);
  });

  return history.remaining
    .filter((course) => course.isRetake)
    .map((course) => {
      const failed = Math.max(1, failedTries.get(String(course.id)) ?? 1);
      return {
        id: String(course.id),
        code: course.code,
        name: course.name,
        failedAttempts: failed,
        repeatsLeft: Math.max(0, 1 + MAX_REPEATS - failed),
      };
    })
    .filter((entry) => entry.repeatsLeft <= 1);
};

/** The remaining courses if the makeup exam clears `candidates`: they stop being owed, and their dependants stop waiting. */
const clearedByMakeup = (remaining, candidates, availableFrom = 0) => {
  const cleared = new Set(candidates.map((course) => String(course.id)));
  return remaining
    .filter((course) => !cleared.has(String(course.id)))
    .map((course) => ({
      ...course,
      prerequisites: (course.prerequisites ?? []).map((prerequisite) =>
        // `availableFrom` is the first term index in which the cleared course
        // counts as passed (0 = from the very first term).
        cleared.has(String(prerequisite.id)) ? { ...prerequisite, passed: true, availableFrom } : prerequisite
      ),
    }));
};

/** The term after `term`: Winter, Spring, Summer Round 1, Round 2, then Winter. */
const nextTerm = (term) => {
  const startYear = Number(term.academicYear.slice(0, 4));
  if (term.season === 'Winter') return { season: 'Spring', academicYear: term.academicYear };
  if (term.season === 'Spring') return { season: 'Summer', academicYear: term.academicYear, round: 1 };
  if (term.round === 1) return { season: 'Summer', academicYear: term.academicYear, round: 2 };
  return { season: 'Winter', academicYear: `${startYear + 1}/${startYear + 2}` };
};

/** "2026/2027 Summer Round 1", or the plain season label for Winter and Spring. */
const termName = (term) => (term.round ? `${termLabel(term)} Round ${term.round}` : termLabel(term));

/**
 * The terms ahead, starting at the next one. Summer is two terms (Round 1 and
 * Round 2) because the university runs two, each with its own course list.
 */
const termSequence = (now = new Date(), count = HORIZON_TERMS) => {
  const [first] = planningTerms(now);
  const terms = [first.season === 'Summer' ? { ...first, round: 1 } : first];
  while (terms.length < count) terms.push(nextTerm(terms[terms.length - 1]));
  return terms;
};

/** "2027/2028 Winter" ends in January 2028; Spring in June; Summer rounds in July and August. */
const finishLabel = (term) => {
  const startYear = Number(term.academicYear.slice(0, 4));
  const key = term.round ? `Summer ${term.round}` : term.season;
  return `${FINISH_MONTH[key]} ${startYear + 1}`;
};

const prerequisiteIds = (course, byId) =>
  (course.prerequisites ?? [])
    .filter((prerequisite) => !prerequisite.passed && byId.has(String(prerequisite.id)))
    .map((prerequisite) => String(prerequisite.id));

/**
 * What each remaining course holds up.
 *
 * `unlocks` is every remaining course that needs it, directly or through
 * another; `chain` is the longest line of courses that has to follow it, so a
 * course with a long chain sets the earliest possible graduation.
 */
const courseImpact = (remaining) => {
  const byId = new Map(remaining.map((course) => [String(course.id), course]));
  const dependents = new Map(remaining.map((course) => [String(course.id), []]));
  remaining.forEach((course) => {
    prerequisiteIds(course, byId).forEach((id) => dependents.get(id).push(String(course.id)));
  });

  const memo = new Map();
  const walk = (id, trail = new Set()) => {
    if (memo.has(id)) return memo.get(id);
    // A prerequisite cycle is a data error; stop instead of looping forever.
    if (trail.has(id)) return { chain: 1, unlocked: new Set() };
    trail.add(id);
    const unlocked = new Set();
    let chain = 1;
    dependents.get(id).forEach((childId) => {
      const child = walk(childId, trail);
      unlocked.add(childId);
      child.unlocked.forEach((value) => unlocked.add(value));
      chain = Math.max(chain, child.chain + 1);
    });
    trail.delete(id);
    const result = { chain, unlocked };
    memo.set(id, result);
    return result;
  };

  const impact = new Map();
  remaining.forEach((course) => {
    const { chain, unlocked } = walk(String(course.id));
    impact.set(String(course.id), { chain, unlocks: unlocked.size });
  });
  return impact;
};

/** Higher priority first: retakes, then the longest chain, then what it unlocks. */
const comparePriority = (impact) => (a, b) => {
  const left = impact.get(String(a.id));
  const right = impact.get(String(b.id));
  return (
    Number(b.isRetake) - Number(a.isRetake) ||
    right.chain - left.chain ||
    right.unlocks - left.unlocks ||
    a.recommendedSemester - b.recommendedSemester ||
    a.code.localeCompare(b.code)
  );
};

/**
 * Packs the remaining courses into the terms, term by term.
 *
 * A course is eligible in a term when that season teaches it, every owed
 * prerequisite sits in an earlier term, and (on the curriculum route) its
 * recommended semester has been reached. Eligible courses are taken in priority
 * order while they fit the term's credit-hour limit.
 */
const packRoute = ({ remaining, terms, limits, semesters, impact, followsCurriculum, useSummer, blockedTerm = null, alongside = null }) => {
  const byId = new Map(remaining.map((course) => [String(course.id), course]));
  const placedAt = new Map();
  const onDemand = new Set();
  // A Summer round holds either language courses or faculty courses, never both.
  const roundKind = new Map();
  const byTerm = terms.map(() => []);
  const hours = terms.map(() => 0);
  const ordered = [...remaining].sort(comparePriority(impact));
  const blocked = new Set([].concat(blockedTerm ?? []));
  const besideCounts = { core: 0, language: 0, humanity: 0 };
  const besideKind = (course) =>
    isLanguageCourse(course) ? 'language' : isHumanity(course) ? 'humanity' : course.courseType === 'Core' ? 'core' : null;

  terms.forEach((term, index) => {
    if (placedAt.size === remaining.length) return;
    // The thesis semester is a full load: no other course goes in it, unless
    // the route allows the few courses the thesis regulations permit beside it.
    const beside = blocked.has(index) && alongside && index === [].concat(blockedTerm)[0];
    if (blocked.has(index) && !beside) return;

    const candidates = ordered;

    candidates.forEach((course) => {
      const id = String(course.id);
      if (placedAt.has(id)) return;
      if (term.season === 'Summer') {
        // Summer only counts on the route that asks for it. Any course may be
        // opened in either round if enough students register, so none is ruled
        // out; the ones outside their usual round are remembered and flagged.
        if (!useSummer) return;
        if (useSummer === 'usual' && !usualSummerRounds(course).includes(term.round)) return;
        if (byTerm[index].length >= SUMMER_ROUND_MAX_COURSES) return;
        const kind = isLanguageCourse(course) ? 'language' : 'faculty';
        if (roundKind.has(index) && roundKind.get(index) !== kind) return;
      } else if (!(course.offeringSeasons ?? []).includes(term.season)) {
        return;
      }
      if (followsCurriculum && course.recommendedSemester > semesters[index]) return;
      if (beside) {
        const kind = besideKind(course);
        if (!kind || besideCounts[kind] >= alongside[kind]) return;
        if (hours[index] + course.creditHours > Math.max(0, MAX_SEMESTER_HOURS - limits[index])) return;
      } else if (hours[index] + course.creditHours > limits[index]) return;

      const ready = prerequisiteIds(course, byId).every(
        (prerequisiteId) => placedAt.has(prerequisiteId) && placedAt.get(prerequisiteId) < index
      );
      if (!ready) return;
      // A prerequisite cleared at a later makeup only counts from its own term.
      if ((course.prerequisites ?? []).some((prerequisite) => (prerequisite.availableFrom ?? 0) > index)) return;

      if (term.season === 'Summer') {
        roundKind.set(index, isLanguageCourse(course) ? 'language' : 'faculty');
        if (!usualSummerRounds(course).includes(term.round)) onDemand.add(id);
      }
      if (beside) besideCounts[besideKind(course)] += 1;
      placedAt.set(id, index);
      byTerm[index].push(course);
      hours[index] += course.creditHours;
    });
  });

  return { placedAt, byTerm, hours, onDemand };
};

/**
 * Whether the thesis can start in term `index`, given how the other courses
 * were packed: RPW 401 done before it, and at most two core courses (semesters
 * 1-6) and two humanities (semesters 1-7) still missing at that point.
 */
const thesisEligible = (packed, remaining, index) => {
  const doneBefore = (course) => packed.placedAt.has(String(course.id)) && packed.placedAt.get(String(course.id)) < index;
  const missing = (predicate) => remaining.filter((course) => predicate(course) && !doneBefore(course)).length;
  const rpwOwed = remaining.some((course) => course.code === 'RPW 401' && !doneBefore(course));
  return (
    !rpwOwed &&
    missing((course) => course.courseType === 'Core' && !isHumanity(course) && course.recommendedSemester <= 6) <=
      THESIS_MAX_MISSING &&
    missing((course) => isHumanity(course) && course.recommendedSemester <= 7) <= THESIS_MAX_MISSING
  );
};

/**
 * The cumulative GPA at the start of the thesis if every course planned before
 * it (and the ones in progress now) earns the assumed grade. Null without grades.
 */
const projectedGpa = (gpaInfo, packed, index) => {
  if (!gpaInfo || gpaInfo.gpa == null || !gpaInfo.gradedHours) return null;
  const before = packed.hours.slice(0, index).reduce((sum, value) => sum + value, 0) + (gpaInfo.currentHours || 0);
  return (gpaInfo.gpa * gpaInfo.gradedHours + ASSUMED_FUTURE_GRADE * before) / (gpaInfo.gradedHours + before);
};

/**
 * Packs the courses and reserves the thesis semester: of the Winter or Spring
 * semesters numbered 8 or later in which the student is eligible, the one that
 * lets them finish earliest (the earliest of those on a tie). A student already
 * in semester 8 is writing it now, so nothing is reserved.
 *
 * The thesis also needs a cumulative GPA of 3.70 or better, so a student above
 * it waits until the projected GPA gets there. `repeatThesis` reserves the next
 * Winter or Spring semester for a repeated thesis, and `alongside` lets the few
 * courses the regulations allow sit in the thesis semester.
 */
const packWithThesis = (args) => {
  const { terms, semesters, remaining, currentSemester, gpaInfo = null, repeatThesis = false } = args;
  if (!(Number.isInteger(currentSemester) && currentSemester < THESIS_SEMESTER)) {
    return { ...packRoute(args), thesisIndex: null, repeatIndex: null };
  }

  let best = null;
  let bestIgnoringGpa = null;
  terms.forEach((term, index) => {
    if (term.season === 'Summer' || semesters[index] < THESIS_SEMESTER) return;
    let repeatIndex = null;
    if (repeatThesis) {
      repeatIndex = terms.findIndex((later, i) => i > index && later.season !== 'Summer');
      if (repeatIndex < 0) return;
    }
    const packed = packRoute({ ...args, blockedTerm: repeatIndex === null ? index : [index, repeatIndex] });
    if (!thesisEligible(packed, remaining, index)) return;
    if (packed.placedAt.size < remaining.length) return; // some course could not be placed
    const lastCourse = packed.byTerm.reduce((last, courses, i) => (courses.length ? i : last), -1);
    const finish = Math.max(lastCourse, repeatIndex ?? index);
    const gpa = projectedGpa(gpaInfo, packed, index);
    const candidate = { ...packed, thesisIndex: index, repeatIndex, finish, thesisGpa: gpa };
    if (!bestIgnoringGpa || finish < bestIgnoringGpa.finish) bestIgnoringGpa = candidate;
    if (gpa !== null && gpa > GRADUATION_GPA + 1e-9) return;
    if (!best || finish < best.finish) best = candidate;
  });

  const chosen = best ?? bestIgnoringGpa;
  // Never eligible within the horizon: show the plan without a thesis rather than invent one.
  if (!chosen) return { ...packRoute(args), thesisIndex: null, repeatIndex: null };
  return {
    ...chosen,
    // The GPA rule moved the thesis later than it would otherwise start.
    gpaDelayed: Boolean(best && bestIgnoringGpa && best.thesisIndex !== bestIgnoringGpa.thesisIndex),
    // Even the planned courses do not lift the GPA to 3.70 in time: shown with a warning, not hidden.
    gpaUnreachable: !best,
  };
};

const courseView = (course, impact, onDemand = new Set(), approval = new Set()) => ({
  id: String(course.id),
  code: course.code,
  name: course.name,
  creditHours: course.creditHours,
  isRetake: Boolean(course.isRetake),
  unlocks: impact.get(String(course.id))?.unlocks ?? 0,
  // Placed in a Summer round that does not usually run it: needs enough registrations.
  summerDemand: onDemand.has(String(course.id)),
  // Placed before a failed prerequisite is passed: needs the Advisor's approval.
  needsApproval: approval.has(String(course.id)),
  isThesis: Boolean(course.isThesis),
  // Electives and the seminar: the student picks them later, so they carry no real course.
  isPlaceholder: Boolean(course.isPlaceholder),
});

/** One route: its non-empty terms, the finish estimate and a rule self-check. */
const buildRoute = (
  definition,
  { remaining, terms, allowances, semesters, impact, currentSemester, gpaInfo = null, allowAlongside = true }
) => {
  // Summer rounds have their own fixed limit; the load factor only scales Winter and Spring.
  const limits = allowances.map((limit, index) =>
    terms[index].season === 'Summer' ? limit : Math.max(1, Math.floor(limit * definition.loadFactor))
  );
  const { placedAt, byTerm, hours, onDemand, thesisIndex, repeatIndex, thesisGpa, gpaDelayed, gpaUnreachable } = packWithThesis({
    remaining,
    terms,
    limits,
    semesters,
    impact,
    followsCurriculum: definition.followsCurriculum,
    useSummer: definition.useSummer || false,
    currentSemester,
    gpaInfo,
    alongside: definition.alongside && allowAlongside ? { ...THESIS_ALONGSIDE } : null,
    repeatThesis: Boolean(definition.repeatThesis),
  });
  // Courses the regulations allow beside the thesis stay in its semester.
  if (thesisIndex !== null) byTerm[thesisIndex] = [THESIS_COURSE, ...byTerm[thesisIndex]];
  if (repeatIndex != null) byTerm[repeatIndex] = [THESIS_REPEAT_COURSE];
  const besideHours = thesisIndex !== null ? hours[thesisIndex] : 0;

  const needsApproval = new Set();
  if (definition.waive) {
    const byId = new Map(remaining.map((course) => [String(course.id), course]));
    placedAt.forEach((index, id) => {
      (byId.get(id).prerequisites ?? []).forEach((prerequisite) => {
        if (!prerequisite.waived) return;
        const retakeAt = placedAt.get(String(prerequisite.id));
        // Same semester or earlier: the failed course is not yet passed when this one starts.
        if (retakeAt === undefined || retakeAt >= index) needsApproval.add(id);
      });
    });
  }

  const unplaced = remaining.filter((course) => !placedAt.has(String(course.id)));
  const lastIndex = byTerm.reduce((last, courses, index) => (courses.length ? index : last), -1);

  // The route is checked against the graduation-plan rules (season, owed
  // prerequisites, per-term allowance) so the two features cannot disagree.
  // On the Summer route a course may be opened in Summer, so Summer counts as one of its seasons.
  const checked = definition.useSummer
    ? remaining.map((course) => ({ ...course, offeringSeasons: [...new Set([...(course.offeringSeasons ?? []), 'Summer'])] }))
    : remaining;
  const validation = validatePlan({
    placements: [...placedAt].map(([courseId, termIndex]) => ({ courseId, termIndex })),
    remaining: checked,
    terms,
    creditLimits: allowances,
    requireComplete: false,
  });

  const routeTerms = terms
    .map((term, index) => ({
      season: term.season,
      academicYear: term.academicYear,
      label: termName(term),
      round: term.round ?? null,
      semester: semesters[index],
      // The thesis semester is a full load, whatever the other courses add up to.
      // Courses beside the thesis come on top of that full load, as extra hours.
      hours: index === thesisIndex ? limits[index] + hours[index] : index === repeatIndex ? limits[index] : hours[index],
      limit: index === thesisIndex && definition.alongside ? Math.max(limits[index], MAX_SEMESTER_HOURS) : limits[index],
      isThesis: index === thesisIndex || index === repeatIndex,
      // Under 60% of the regular load (the last term is excused: it is simply what is left).
      // 60% of the regular allowance: the least that counts as a full-time load (not for Summer rounds).
      minimumHours: term.season === 'Summer' ? null : Math.ceil(MIN_LOAD_SHARE * allowances[index]),
      belowMinimum:
        term.season !== 'Summer' &&
        index !== lastIndex &&
        index !== thesisIndex &&
        index !== repeatIndex &&
        hours[index] < MIN_LOAD_SHARE * allowances[index],
      courses: byTerm[index].map((course) => ({
        ...courseView(course, impact, onDemand, needsApproval),
        besideThesis: index === thesisIndex && !course.isThesis,
      })),
    }))
    .filter((term) => term.courses.length > 0);

  const reachable = unplaced.length === 0;
  // Semesters of study at the finish: those already begun plus the Winter and Spring terms still to go.
  const regularTermsToGo = terms.slice(0, lastIndex + 1).filter((term) => term.season !== 'Summer').length;
  const totalSemesters = (Number.isInteger(currentSemester) ? currentSemester : 0) + regularTermsToGo;
  const finishTerm = reachable && lastIndex >= 0 ? terms[lastIndex] : null;

  return {
    id: definition.id,
    label: definition.label,
    description: definition.description,
    conditional: Boolean(definition.conditional),
    terms: routeTerms,
    termCount: routeTerms.length,
    // Winter and Spring semesters, and Summer rounds, counted separately: a Summer round is not a semester.
    semesterCount: routeTerms.filter((term) => term.season !== 'Summer').length,
    summerRoundCount: routeTerms.filter((term) => term.season === 'Summer').length,
    lowLoadTerms: routeTerms.filter((term) => term.belowMinimum).length,
    totalSemesters: reachable && lastIndex >= 0 ? totalSemesters : null,
    exceedsMaxDuration: reachable && lastIndex >= 0 && totalSemesters > MAX_SEMESTERS,
    totalHours: hours.reduce((sum, value) => sum + value, 0),
    peakHours: Math.max(0, ...hours),
    graduationTerm: finishTerm ? termName(finishTerm) : null,
    expectedFinish: finishTerm ? finishLabel(finishTerm) : null,
    finishIndex: finishTerm ? lastIndex : null,
    condition: null,
    approvalCourses: routeTerms.flatMap((term) => term.courses.filter((course) => course.needsApproval).map((course) => course.code)),
    demandCourses: routeTerms.flatMap((term) => term.courses.filter((course) => course.summerDemand).map((course) => course.code)),
    hasThesis: thesisIndex !== null,
    thesisTerm: thesisIndex !== null ? termName(terms[thesisIndex]) : null,
    thesisGpa: thesisGpa != null ? Math.round(thesisGpa * 100) / 100 : null,
    gpaDelayed: Boolean(gpaDelayed),
    gpaUnreachable: Boolean(gpaUnreachable),
    besideHours,
    unplaced: unplaced.map((course) => ({ id: String(course.id), code: course.code, name: course.name })),
    rulesCheck: { passed: validation.errors.length === 0, errors: validation.errors },
  };
};

/**
 * Builds a route that may take courses beside the thesis, but only keeps them
 * when they bring the finish forward: a fee for nothing would only mislead.
 * When kept, the route records when it would finish without them.
 */
const buildWithOptionalBeside = (definition, inputs) => {
  const route = buildRoute(definition, inputs);
  if (!definition.alongside || !inputs.allowAlongside) return route;
  const info = describeBeside(route);
  if (!info) return route;
  const plain = buildRoute(definition, { ...inputs, allowAlongside: false });
  const helps = route.finishIndex !== null && (plain.finishIndex === null || route.finishIndex < plain.finishIndex);
  if (!helps) return plain;
  return { ...route, besideThesis: { ...info, finishWithout: plain.expectedFinish } };
};

/**
 * The courses to put first, with the facts that make them urgent. The reasons
 * are plain facts computed here; the advice layer only rephrases them.
 */
const buildPriorities = (remaining, impact, repeatLimits = [], limit = 6) => {
  const limitFor = new Map(repeatLimits.map((entry) => [entry.id, entry]));
  const ranked = [...remaining].sort(comparePriority(impact));
  return ranked
    .map((course) => {
      const { chain, unlocks } = impact.get(String(course.id));
      const reasons = [];
      if (course.isRetake) reasons.push('Failed before, so it must be retaken.');
      const repeat = limitFor.get(String(course.id));
      if (repeat) {
        reasons.push(
          repeat.repeatsLeft === 0
            ? 'You have no repeats left for it under the study regulations, so speak to your Advisor now.'
            : `You have already failed it ${repeat.failedAttempts} times and only 1 repeat is left, so make this attempt count.`
        );
      }
      if (unlocks > 0) {
        reasons.push(`${unlocks} later course${unlocks === 1 ? '' : 's'} depend${unlocks === 1 ? 's' : ''} on it.`);
      }
      if (chain > 1) reasons.push(`It starts a chain of ${chain} courses that must follow one another.`);
      const seasons = course.offeringSeasons ?? [];
      const usual = usualSummerRounds(course);
      if (course.isRetake && usual.length) {
        reasons.push(
          `A Summer round could let you retake it sooner: Round ${usual.join(' and Round ')} usually runs it, and any round opens it if enough students register.`
        );
      } else if (seasons.length === 1) {
        reasons.push(`Only offered in ${seasons[0]}, so missing it costs a full year.`);
      }
      return { course, chain, unlocks, reasons };
    })
    .filter(({ reasons, unlocks, course }) => reasons.length > 0 && (unlocks > 0 || course.isRetake))
    .slice(0, limit)
    .map(({ course, chain, unlocks, reasons }) => ({
      id: String(course.id),
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      isRetake: Boolean(course.isRetake),
      unlocks,
      chain,
      reasons,
    }));
};

/**
 * Req 54/59/103 data → every route for one student.
 *
 * `history` is `buildAcademicHistory`'s result; passing it in lets tests run
 * this without a database.
 */
const buildAcademicPath = ({
  student,
  history,
  summerRoundLimit = SUMMER_ROUND_LIMIT,
  now = new Date(),
  // How many electives the student already has; null leaves electives and the seminar out of the plan.
  electivesTaken = null,
}) => {
  const recordRemaining = history.remaining;
  const remaining = recordRemaining.length > 0 ? [...recordRemaining, ...plannedExtras(electivesTaken)] : [];
  const gpaInfo = {
    gpa: history.summary.gpa,
    gradedHours: history.summary.gradedHours,
    currentHours: history.summary.currentHours,
  };
  const terms = termSequence(now);
  const allowances = creditLimitsFor({ student, terms, gpa: history.summary.gpa }).map((limit, index) =>
    terms[index].season === 'Summer' ? summerRoundLimit : limit
  );
  const semesters = termSemestersFor(terms, student.currentSemester);
  const impact = courseImpact(remaining);
  // Extra hours are not available on probation, so no route may take courses beside the thesis then.
  const isProbationNow = deriveAllowance({ student, gpa: history.summary.gpa }).isProbation;
  const inputs = {
    remaining,
    terms,
    allowances,
    semesters,
    impact,
    currentSemester: student.currentSemester,
    gpaInfo,
    allowAlongside: !isProbationNow,
  };

  const routes = remaining.length ? ROUTES.map((definition) => buildWithOptionalBeside(definition, inputs)) : [];

  const summerRoute = routes.find((route) => route.id === 'summer');
  if (summerRoute) {
    // The best case: the same route, but a course may also go in the other
    // Summer round if enough students register for it. Shown only when it is
    // strictly earlier than the likely plan.
    const best = buildWithOptionalBeside(SUMMER_BEST_CASE, inputs);
    const earlier =
      best.finishIndex !== null && (summerRoute.finishIndex === null || best.finishIndex < summerRoute.finishIndex);
    summerRoute.bestCase = earlier
      ? {
          terms: best.terms,
          termCount: best.termCount,
          semesterCount: best.semesterCount,
          summerRoundCount: best.summerRoundCount,
          totalHours: best.totalHours,
          peakHours: best.peakHours,
          graduationTerm: best.graduationTerm,
          expectedFinish: best.expectedFinish,
          finishIndex: best.finishIndex,
          demandCourses: best.demandCourses,
          lowLoadTerms: best.lowLoadTerms,
          totalSemesters: best.totalSemesters,
          exceedsMaxDuration: best.exceedsMaxDuration,
          unplaced: best.unplaced,
          rulesCheck: best.rulesCheck,
        }
      : null;

    // On the fastest route a student who pays for extra hours anyway may take courses beside the thesis.
    // That part is optional, so the route also says when it would finish without it.
    let besideNote = '';
    const beside = summerRoute.besideThesis;
    if (beside) {
      besideNote = ` Taking ${beside.courses.join(', ')} beside the thesis is optional: they count as ${beside.extraHours} extra hours (about LE ${beside.feeLE.toLocaleString('en-US')} at LE ${EXTRA_HOUR_FEE_LE.toLocaleString('en-US')} an hour) and need approval as a delayed student. Without them this route finishes in ${beside.finishWithout}.`;
    }

    summerRoute.condition = {
      kind: 'summer',
      badge: 'Depends on Summer',
      title: 'Only if the university runs these Summer courses',
      text: `Summer Round 1 usually runs the Winter courses and Round 2 the Spring courses, with up to ${summerRoundLimit} credit hours and ${SUMMER_ROUND_MAX_COURSES} courses per round. Language and faculty courses cannot share a round, and no financial aid or scholarship applies to Summer courses. The likely plan only uses a course in the round that usually runs it, and still depends on the university publishing that round.${
        summerRoute.bestCase
          ? ` The best case also places courses in the other round (${summerRoute.bestCase.demandCourses.join(', ')}), which the university only opens if enough students register for them.`
          : ''
      } Check the published Summer offerings before relying on these dates. The compulsory internship (at least 6 weeks) also takes place in the Summer recess, so plan it around these rounds.${besideNote}`,
      short: 'Only works if the university runs the usual Summer courses shown.',
      internship: true,
    };
  }

  // A failed course from the last finished term can be re-sat at a makeup exam.
  const candidates = remaining.length ? makeupCandidates(history, now) : [];
  if (candidates.length) {
    const cleared = clearedByMakeup(remaining, candidates);
    const makeupRoute = buildRoute(MAKEUP_ROUTE, { ...inputs, remaining: cleared, impact: courseImpact(cleared) });
    const fee = MAKEUP_FEE_LE * candidates.length;
    const codes = candidates.map((course) => course.code).join(', ');
    const makeupTerm = termLabel(nextRegularTerm(now));
    makeupRoute.makeupCourses = candidates.map((course) => ({ id: String(course.id), code: course.code, name: course.name }));
    makeupRoute.makeupFeeLE = fee;
    makeupRoute.condition = {
      kind: 'makeup',
      badge: 'If you pass makeup',
      title: 'Only if you pass the makeup exam',
      text: `This route assumes you sit the first makeup exam for ${codes}, held in the revision week of ${makeupTerm}, and pass it, so the course counts as passed from the start of that term. The fee is about LE ${fee.toLocaleString('en-US')} (LE ${MAKEUP_FEE_LE.toLocaleString('en-US')} per course, from the GUC price policy). If you do not pass, you would have to repeat the course and your dates move back to the other routes.`,
      short: 'Only works if you pass the makeup exam.',
    };
    routes.push(makeupRoute);

    // The second attempt is the following makeup period: the revision week of
    // the regular term after the first one. It needs at most two failed
    // courses left after the first attempt, counted across all semesters.
    const owed = remaining.filter((course) => course.isRetake).length;
    const regularIndexes = terms.map((term, index) => (term.season === 'Summer' ? -1 : index)).filter((i) => i >= 0);
    const secondIndex = regularIndexes[1];
    if (owed <= SECOND_MAKEUP_MAX_FAILED && secondIndex !== undefined) {
      const clearedSecond = clearedByMakeup(remaining, candidates, secondIndex);
      const secondRoute = buildRoute(SECOND_MAKEUP_ROUTE, {
        ...inputs,
        remaining: clearedSecond,
        impact: courseImpact(clearedSecond),
      });
      const secondTerm = termName(terms[secondIndex]);
      const secondFee = (MAKEUP_FEE_LE + SECOND_MAKEUP_FEE_LE) * candidates.length;
      secondRoute.makeupCourses = makeupRoute.makeupCourses;
      secondRoute.makeupFeeLE = secondFee;
      secondRoute.condition = {
        kind: 'makeup',
        badge: 'If you pass 2nd makeup',
        title: 'Only if you fail the first makeup and pass the second',
        text: `This route assumes you do not pass the first makeup for ${codes}, sit the second attempt in the following makeup period (the revision week of ${secondTerm}) and pass it. A second attempt is allowed only with no more than ${SECOND_MAKEUP_MAX_FAILED} failed courses after the first one, and you have ${owed}. The two exams cost about LE ${secondFee.toLocaleString('en-US')} in total${candidates.length > 1 ? ` across the ${candidates.length} courses` : ''} (LE ${MAKEUP_FEE_LE.toLocaleString('en-US')} then LE ${SECOND_MAKEUP_FEE_LE.toLocaleString('en-US')} per course). If you fail the second attempt you must repeat the course in the next semester that offers it, and no further makeup is allowed.`,
        short: 'Only works if you fail the first makeup and pass the second.',
      };
      routes.push(secondRoute);
    }
  }

  // The recommended route finishes earliest; ties go to the lighter workload.
  // A route that depends on unconfirmed Summer offerings is never recommended.
  const reachable = routes.filter((route) => route.finishIndex !== null && !route.conditional);
  const earliest = Math.min(...reachable.map((route) => route.finishIndex));
  const recommendedRouteId =
    reachable
      .filter((route) => route.finishIndex === earliest)
      .sort((a, b) => a.peakHours - b.peakHours || a.id.localeCompare(b.id))[0]?.id ?? null;

  // The Advisor exception: courses that wait on a failed prerequisite start before it is passed.
  // Shown only when it finishes strictly earlier than the Fastest route.
  const repeatLimits = remaining.length ? repeatLimitsFor(history) : [];
  const fastestRoute = routes.find((route) => route.id === 'fastest');
  const retakesThatBlock = remaining.filter(
    (course) => course.isRetake && (impact.get(String(course.id))?.unlocks ?? 0) > 0
  );
  if (retakesThatBlock.length && fastestRoute?.finishIndex != null) {
    const waived = waivePrerequisites(remaining, new Set(retakesThatBlock.map((course) => String(course.id))));
    const exceptionRoute = buildRoute(EXCEPTION_ROUTE, { ...inputs, remaining: waived, impact: courseImpact(waived) });
    if (
      exceptionRoute.finishIndex !== null &&
      exceptionRoute.finishIndex < fastestRoute.finishIndex &&
      exceptionRoute.approvalCourses.length
    ) {
      const retakeCodes = retakesThatBlock.map((course) => course.code).join(', ');
      const approvalCodes = exceptionRoute.approvalCourses.join(', ');
      exceptionRoute.exception = {
        retakes: retakesThatBlock.map((course) => ({ id: String(course.id), code: course.code, name: course.name })),
        courses: exceptionRoute.approvalCourses,
      };
      exceptionRoute.condition = {
        kind: 'exception',
        badge: 'If Advisor approves',
        title: 'Only if your Advisor approves it',
        text: `This route assumes your coursework mark in ${retakeCodes} was a passing one (at least D) and that your Advisor lets you take ${approvalCodes} before you pass ${retakeCodes}. You still have to pass ${retakeCodes} itself, and when a failed course is a prerequisite for a course you are taking, its first repeat exam has to be taken within one year of the failed exam. If the approval is refused, your dates move back to the other routes.`,
        short: 'Only works if your Advisor approves and your coursework mark was at least D.',
      };
      routes.push(exceptionRoute);
    }
  }

  // The thesis: courses beside it (a conditional shortcut) and a repeat (a conditional setback).
  if (fastestRoute?.hasThesis && fastestRoute.finishIndex != null) {
    if (!isProbationNow) {
      const beside = buildRoute(THESIS_ALONGSIDE_ROUTE, inputs);
      if (beside.finishIndex !== null && beside.finishIndex < fastestRoute.finishIndex && beside.besideHours > 0) {
        const info = describeBeside(beside);
        const codes = info.courses;
        const fee = info.feeLE;
        beside.besideThesis = info;
        beside.condition = {
          kind: 'thesis',
          badge: 'Needs approval',
          title: 'Only if you take courses beside the thesis',
          text: `This route assumes you write the thesis at the GUC in ${beside.thesisTerm} and take ${codes.join(', ')} beside it. The regulations allow at most 2 core courses, plus one German level and/or one humanity course, next to the thesis. The thesis is a full load, so those ${beside.besideHours} credit hours are charged as extra hours, about LE ${fee.toLocaleString('en-US')} at LE ${EXTRA_HOUR_FEE_LE.toLocaleString('en-US')} an hour (GUC price policy), and a semester may not go over ${MAX_SEMESTER_HOURS} hours. The regulations allow this only for delayed students writing the thesis at the GUC, so you need your Advisor's and the thesis coordinator's approval first, and it is not possible with a thesis abroad.`,
          short: 'Only works with approval as a delayed student, and if you pay extra hours.',
        };
        routes.push(beside);
      }
    }
    if (student.currentSemester >= 6) {
      const repeated = buildRoute(THESIS_REPEAT_ROUTE, inputs);
      if (repeated.finishIndex !== null && repeated.finishIndex > fastestRoute.finishIndex) {
        repeated.condition = {
          kind: 'thesisRepeat',
          badge: 'If thesis repeated',
          title: 'Only if the thesis has to be repeated',
          text: 'A thesis graded 5.0 (for example after four unexcused absences or a missed colloquium mark) may be repeated once, with a new topic, within a year. This route repeats it straight away, in the next Winter or Spring semester, which is another full-load semester. The regulations also let you repeat it after finishing the courses of the ninth and tenth semesters. You cannot graduate with a failed thesis.',
          short: 'A setback scenario: shows what a failed thesis would cost.',
        };
        routes.push(repeated);
      }
    }
  }

  // When lightening the load costs no time, the finish date is set by the
  // order courses must follow (and which season offers them), not by workload.
  const insights = [];
  const fastest = routes.find((route) => route.id === 'fastest');
  const balanced = routes.find((route) => route.id === 'balanced');
  if (fastest?.finishIndex != null && fastest.finishIndex === balanced?.finishIndex) {
    insights.push(
      `Your finish date is set by the order your courses must follow, not by your workload: the balanced route is as fast as the fastest, so taking more hours each term would not bring ${fastest.expectedFinish} forward.`
    );
  }

  if (summerRoute && fastest?.finishIndex != null) {
    const likelyGain = summerRoute.finishIndex != null && summerRoute.finishIndex < fastest.finishIndex;
    const best = summerRoute.bestCase;
    const bestGain = best && best.finishIndex < fastest.finishIndex;
    if (likelyGain || bestGain) {
      const likely = likelyGain
        ? `If the university runs the usual Summer courses, you could finish in ${summerRoute.expectedFinish} instead of ${fastest.expectedFinish}.`
        : `The usual Summer courses alone would not bring ${fastest.expectedFinish} forward.`;
      const bestText = bestGain
        ? ` If enough students also register for ${best.demandCourses.join(', ')} in the other Summer round, it could be as early as ${best.expectedFinish}.`
        : '';
      insights.push(
        `${likely}${bestText} Do not count on ${bestGain && likelyGain ? 'either' : 'this'} until the Summer offerings are published.`
      );
    }
  }

  const makeupRoute = routes.find((route) => route.id === 'makeup');
  if (makeupRoute?.finishIndex != null && fastest?.finishIndex != null && makeupRoute.finishIndex < fastest.finishIndex) {
    insights.push(
      `If you pass the makeup exam for ${makeupRoute.makeupCourses.map((course) => course.code).join(', ')}, you could finish in ${makeupRoute.expectedFinish} instead of ${fastest.expectedFinish}. A makeup exam is not guaranteed to pass, and it costs about LE ${makeupRoute.makeupFeeLE.toLocaleString('en-US')}.`
    );
  }

  const exception = routes.find((route) => route.id === 'exception');
  if (exception && fastest?.finishIndex != null) {
    insights.push(
      `If your Advisor lets you take ${exception.exception.courses.join(', ')} before you pass ${exception.exception.retakes
        .map((course) => course.code)
        .join(', ')} (this needs a passing coursework mark, at least D), you could finish in ${exception.expectedFinish} instead of ${fastest.expectedFinish}.`
    );
  }

  repeatLimits.forEach((entry) => {
    insights.push(
      entry.repeatsLeft === 0
        ? `You have no repeats left for ${entry.code}: a failed course may be repeated at most 2 more times. Speak to your Advisor now.`
        : `${entry.code} has been failed ${entry.failedAttempts} times, so this is your last repeat: a failed course may be repeated at most 2 more times.`
    );
  });

  const secondRoute = routes.find((route) => route.id === 'makeup2');
  if (secondRoute?.finishIndex != null && fastest?.finishIndex != null && secondRoute.finishIndex < fastest.finishIndex) {
    insights.push(
      `Even if you fail the first makeup, passing the second one could still bring your finish to ${secondRoute.expectedFinish} instead of ${fastest.expectedFinish}. A second attempt is only allowed with no more than ${SECOND_MAKEUP_MAX_FAILED} failed courses, and if you fail it you must repeat the course.`
    );
  }

  // Rules from the General Study Regulations, stated for the fastest route.
  if (fastest?.lowLoadTerms > 0) {
    insights.push(
      `${fastest.lowLoadTerms === 1 ? 'One semester' : `${fastest.lowLoadTerms} semesters`} on the fastest route would be under 60% of the regular load (apart from your last semester). A student below 60% is not counted as full-time, which can affect ministry registration and military deferment.`
    );
  }
  if (fastest?.exceedsMaxDuration) {
    insights.push(
      `The fastest route would take you to semester ${fastest.totalSemesters}. Study may not run longer than the normal duration plus 65% (${MAX_SEMESTERS} semesters), so speak to your Advisor.`
    );
  }
  const thesisRoute = fastestRoute?.hasThesis ? fastestRoute : null;
  if (thesisRoute?.gpaDelayed) {
    insights.push(
      `Your cumulative GPA is ${history.summary.gpa.toFixed(2)}, and the thesis needs ${GRADUATION_GPA.toFixed(2)} or better. Assuming a B in each course you take before it, your GPA gets there only by ${thesisRoute.thesisTerm}, so the thesis (and your finish) moves to that semester.`
    );
  } else if (thesisRoute?.gpaUnreachable) {
    insights.push(
      `Your cumulative GPA is ${history.summary.gpa.toFixed(2)}. Even with a B in every course you still have to take, it would be about ${thesisRoute.thesisGpa?.toFixed(2)} when the thesis starts, above the ${GRADUATION_GPA.toFixed(2)} it needs. Speak to your Advisor about raising it, for example by repeating courses.`
    );
  }
  if (history.summary.gpa != null && history.summary.gpa > GRADUATION_GPA) {
    insights.push(
      `Your cumulative GPA is ${history.summary.gpa.toFixed(2)}. A cumulative GPA of ${GRADUATION_GPA.toFixed(2)} (D+) or better is required to graduate and to start the bachelor thesis, so raising it matters as much as finishing sooner.`
    );
  }

  // Thesis abroad: only a note, since it does not move the dates. The thesis semester is the same.
  let thesis = null;
  if (thesisRoute) {
    const missing = [];
    if (history.summary.gpa == null || history.summary.gpa > ABROAD_MAX_GPA) {
      missing.push(`a cumulative GPA of ${ABROAD_MAX_GPA.toFixed(1)} or better (yours is ${history.summary.gpa == null ? 'not available' : history.summary.gpa.toFixed(2)})`);
    }
    if (remaining.some((course) => course.code === 'DE 404')) missing.push('German level 4 (DE 404)');
    thesis = {
      term: thesisRoute.thesisTerm,
      abroad: { eligible: missing.length === 0, missing },
    };
    if (thesis.abroad.eligible) {
      insights.push(
        `You meet the usual conditions for writing the thesis abroad (GPA ${history.summary.gpa.toFixed(2)}, German level 4 passed or in progress), which would not change the semester. You would pay all costs yourself, including the visa and housing, and you could not take courses beside it. Apply through your Advisor; the other conditions are no disciplinary action and RPW passed. German level 4 must be passed before you go.`
      );
    }
  }

  const makeupNote = routes.some((route) => route.id.startsWith('makeup'))
    ? [
        'Makeup fees come from the GUC price policy (written for 2025/2026). The older makeup regulations mention free attempts, so ask the registrar which applies to you.',
      ]
    : [];

  const standing = history.summary.gpa;
  return {
    summary: {
      major: student.major,
      currentSemester: student.currentSemester,
      academicStanding: student.academicStanding,
      gpa: standing,
      completedHours: history.summary.completedHours,
      currentHours: history.summary.currentHours,
      remainingHours: history.summary.remainingHours,
      remainingCourses: recordRemaining.length,
      summerRoundLimit,
      retakes: remaining.filter((course) => course.isRetake).length,
      isProbation: deriveAllowance({ student, gpa: standing }).isProbation,
    },
    complete: remaining.length === 0,
    recommendedRouteId,
    insights,
    routes,
    thesis,
    repeatLimits,
    // The courses still owed, so a question can name a course ("embedded") instead of its code.
    courses: remaining.map((course) => ({
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      offeringSeasons: course.offeringSeasons ?? [],
      prerequisites: (course.prerequisites ?? []).map((prerequisite) => prerequisite.code),
      isRetake: Boolean(course.isRetake),
      isPlaceholder: Boolean(course.isPlaceholder),
    })),
    priorities: buildPriorities(remaining, impact, repeatLimits),
    assumptions: [
      Number.isInteger(electivesTaken)
        ? 'Required courses for your major are planned from your academic record.'
        : 'Only the courses your major requires are planned; electives are not counted.',
      'Courses you are taking this semester are assumed to be passed.',
      'Each semester is limited by your credit-hour allowance, which is lower on probation.',
      `Summer has two rounds, each limited to ${summerRoundLimit} credit hours and ${SUMMER_ROUND_MAX_COURSES} courses, and no financial aid or scholarship applies to Summer courses. Only the "Fastest with Summer" route uses them.`,
      `The bachelor thesis is planned as one full-load Winter or Spring semester, from semester 8, once you are eligible, and it needs a cumulative GPA of ${GRADUATION_GPA.toFixed(2)} or better. Because a future GPA cannot be known, every course still to come is assumed to earn a B (2.0), and the thesis waits if that is not enough. A student already in semester 8 is taken to be writing it now.`,
      ...(Number.isInteger(electivesTaken)
        ? [
            `Four electives and the seminar come from the curriculum sheet, not from the course catalogue. They are planned as placeholders you choose later (${ELECTIVE_HOURS} hours each for electives, ${SEMINAR_HOURS} for the seminar), and electives you already have are subtracted. They are not part of the remaining courses and hours counted from your record.`,
          ]
        : ['Electives and the seminar are not planned here.']),
      'The compulsory internship (at least 3 months for MET, in the Summer recess) is not planned here.',
      ...makeupNote,
      'Dates are estimates. Real offerings and seat availability can still move them.',
    ],
  };
};

const loadAcademicPath = async (student, now = new Date()) => {
  const [history, plan, taken] = await Promise.all([
    buildAcademicHistory(student),
    GraduationPlan.exists({ student: student._id, status: 'Accepted' }),
    // Electives are left out of the history, so they are counted separately: passed or in progress.
    CourseRecord.find({ student: student._id, $or: [{ status: 'In Progress' }, { grade: { $ne: 'F' } }] })
      .populate('course', 'courseType')
      .lean(),
  ]);
  const electivesTaken = new Set(
    taken.filter((row) => row.course?.courseType === 'Elective').map((row) => String(row.course._id))
  ).size;
  return buildAcademicPath({
    student,
    history,
    electivesTaken,
    summerRoundLimit: plan ? SUMMER_ROUND_LIMIT_WITH_PLAN : SUMMER_ROUND_LIMIT,
    now,
  });
};

module.exports = {
  HORIZON_TERMS,
  BALANCED_LOAD,
  SUMMER_ROUND_LIMIT,
  SUMMER_ROUND_LIMIT_WITH_PLAN,
  SUMMER_ROUND_MAX_COURSES,
  isLanguageCourse,
  MIN_LOAD_SHARE,
  MAX_SEMESTERS,
  GRADUATION_GPA,
  MAKEUP_FEE_LE,
  SECOND_MAKEUP_FEE_LE,
  SECOND_MAKEUP_MAX_FAILED,
  makeupCandidates,
  repeatLimitsFor,
  MAX_REPEATS,
  nextRegularTerm,
  SUMMER_ROUNDS,
  usualSummerRounds,
  ROUTES,
  termSequence,
  finishLabel,
  courseImpact,
  buildPriorities,
  buildAcademicPath,
  loadAcademicPath,
};
