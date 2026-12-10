/**
 * AI Academic Path: route engine and advice layer.
 *
 * The engine is pure, so it runs here on the real curriculum without a
 * database. Gemini is always mocked; no test touches the network.
 */
process.env.JWT_SECRET = 'test_secret';
delete process.env.GEMINI_API_KEY;

const { COURSES } = require('../config/courseCatalogue');
const {
  buildAcademicPath,
  courseImpact,
  termSequence,
  makeupCandidates,
  MAKEUP_FEE_LE,
  SECOND_MAKEUP_FEE_LE,
  MAX_SEMESTERS,
  GRADUATION_GPA,
} = require('../services/academicPathService');
const {
  buildFallbackAdvice,
  adviseOnPath,
  clearAdviceCache,
  mergeAdvice,
} = require('../services/academicPathAdviceService');
const { generateJson, GeminiError } = require('../services/geminiClient');

const NOW = new Date('2026-12-09T10:00:00'); // Winter 2026/2027 is running.

/** Remaining courses for a student who has passed everything before `semester`. */
const remainingFrom = (semester, { major = 'Computer Science', failed = [], summer = {} } = {}) => {
  const required = COURSES.filter((c) => c.courseType !== 'Elective' && c.majors.includes(major));
  const byCode = new Map(required.map((c) => [c.code, c]));
  const owed = required.filter((c) => c.recommendedSemester >= semester || failed.includes(c.code));
  return owed.map((c) => ({
    id: c.code,
    code: c.code,
    name: c.name,
    creditHours: c.creditHours,
    recommendedSemester: c.recommendedSemester,
    courseType: c.courseType,
    offeringSeasons: summer[c.code] ? [...c.offeringSeasons, 'Summer'] : c.offeringSeasons,
    summerRounds: summer[c.code] ?? [],
    isRetake: failed.includes(c.code),
    prerequisites: c.prerequisites.map((code) => ({
      id: code,
      code,
      name: byCode.get(code)?.name ?? code,
      passed: !owed.some((o) => o.code === code),
    })),
  }));
};

const pathFor = ({ semester, standing = 'Good Standing', gpa = 1.8, failed = [], major, summer = {}, summerRoundLimit, completed, now = NOW, electivesTaken, gradedHours } = {}) => {
  const remaining = remainingFrom(semester, { failed, major, summer });
  return buildAcademicPath({
    student: { major: major ?? 'Computer Science', currentSemester: semester - 1, academicStanding: standing },
    history: {
      remaining,
      completed,
      summary: {
        gpa,
        gradedHours,
        completedHours: 100,
        currentHours: 0,
        remainingHours: remaining.reduce((s, c) => s + c.creditHours, 0),
      },
    },
    summerRoundLimit,
    now,
    electivesTaken,
  });
};

describe('routes to graduation', () => {
  const path = pathFor({ semester: 5 });

  it('offers four routes that all finish and all pass the graduation-plan rules', () => {
    expect(path.routes.map((r) => r.id)).toEqual(['fastest', 'balanced', 'curriculum', 'summer']);
    path.routes.forEach((route) => {
      expect(route.unplaced).toEqual([]);
      expect(route.graduationTerm).toBeTruthy();
      expect(route.rulesCheck).toEqual({ passed: true, errors: [] });
    });
  });

  it('places every remaining course exactly once per route', () => {
    path.routes.forEach((route) => {
      const codes = route.terms.flatMap((t) => t.courses.filter((c) => !c.isThesis).map((c) => c.code));
      expect(new Set(codes).size).toBe(codes.length);
      expect(codes.length).toBe(path.summary.remainingCourses);
    });
  });

  it('never finishes the fastest route later than the others', () => {
    const [fastest, balanced, curriculum] = path.routes;
    expect(fastest.finishIndex).toBeLessThanOrEqual(balanced.finishIndex);
    expect(fastest.finishIndex).toBeLessThanOrEqual(curriculum.finishIndex);
  });

  it('keeps the balanced route lighter than the fastest', () => {
    const [fastest, balanced] = path.routes;
    expect(balanced.peakHours).toBeLessThanOrEqual(fastest.peakHours);
  });

  it('never takes a course before its recommended semester on the curriculum route', () => {
    const curriculum = path.routes.find((r) => r.id === 'curriculum');
    const recommended = new Map(remainingFrom(5).map((c) => [c.code, c.recommendedSemester]));
    curriculum.terms.forEach((term) =>
      term.courses.filter((course) => !course.isThesis).forEach((course) => expect(recommended.get(course.code)).toBeLessThanOrEqual(term.semester))
    );
  });

  it('recommends the earliest route, preferring the lighter one on a tie', () => {
    // Only the guaranteed routes compete; conditional ones are never recommended.
    const guaranteed = path.routes.filter((r) => !r.conditional);
    const recommended = guaranteed.find((r) => r.id === path.recommendedRouteId);
    const earliest = Math.min(...guaranteed.map((r) => r.finishIndex));
    expect(recommended.finishIndex).toBe(earliest);
    guaranteed
      .filter((r) => r.finishIndex === earliest)
      .forEach((r) => expect(recommended.peakHours).toBeLessThanOrEqual(r.peakHours));
  });

  it('only uses Winter and Spring terms on the guaranteed routes', () => {
    path.routes.filter((route) => !route.conditional).forEach((route) => route.terms.forEach((t) => expect(t.season).not.toBe('Summer')));
  });
});

describe('summer rounds', () => {
  const { usualSummerRounds } = require('../services/academicPathService');
  const path = pathFor({ semester: 3, failed: ['CSEN 301'] });
  const route = (id) => path.routes.find((r) => r.id === id);
  const summer = route('summer');
  const summerTerms = (plan) => plan.terms.filter((t) => t.season === 'Summer');
  const usual = new Map(remainingFrom(3, { failed: ['CSEN 301'] }).map((c) => [c.code, usualSummerRounds(c)]));

  it('usually puts Winter courses in Round 1 and Spring courses in Round 2', () => {
    expect(usualSummerRounds({ offeringSeasons: ['Winter'] })).toEqual([1]);
    expect(usualSummerRounds({ offeringSeasons: ['Spring'] })).toEqual([2]);
    expect(usualSummerRounds({ offeringSeasons: ['Winter', 'Spring'] })).toEqual([1, 2]);
  });

  it('lets an Administrator override the usual round for a course', () => {
    expect(usualSummerRounds({ offeringSeasons: ['Winter'], summerRounds: [2] })).toEqual([2]);
  });

  it('keeps Summer out of every route except the one that asks for it', () => {
    ['fastest', 'balanced', 'curriculum'].forEach((id) => {
      route(id).terms.forEach((t) => expect(t.season).not.toBe('Summer'));
    });
    expect(summerTerms(summer).length).toBeGreaterThan(0);
  });

  describe('the likely plan', () => {
    it('only puts a course in the Summer round that usually runs it, and names the round', () => {
      summerTerms(summer).forEach((term) => {
        expect(term.label).toMatch(/Summer Round [12]$/);
        term.courses.forEach((course) => {
          expect(usual.get(course.code)).toContain(term.round);
          expect(course.summerDemand).toBe(false);
        });
      });
      expect(summer.demandCourses).toEqual([]);
    });

    it('is conditional, passes the rules and is never recommended', () => {
      expect(summer.conditional).toBe(true);
      expect(summer.rulesCheck).toEqual({ passed: true, errors: [] });
      expect(path.recommendedRouteId).not.toBe('summer');
      expect(summer.finishIndex).toBeLessThanOrEqual(route('fastest').finishIndex);
    });
  });

  describe('the best case', () => {
    it('is only offered when it finishes strictly earlier than the likely plan', () => {
      if (summer.bestCase) expect(summer.bestCase.finishIndex).toBeLessThan(summer.finishIndex ?? Infinity);
    });

    it('may use the other round, flags those courses, and passes the rules', () => {
      if (!summer.bestCase) return;
      const flagged = summerTerms(summer.bestCase).flatMap((t) =>
        t.courses.filter((c) => c.summerDemand).map((c) => ({ code: c.code, round: t.round }))
      );
      flagged.forEach(({ code, round }) => expect(usual.get(code)).not.toContain(round));
      expect(summer.bestCase.demandCourses).toEqual(flagged.map((f) => f.code));
      expect(summer.bestCase.demandCourses.length).toBeGreaterThan(0);
      expect(summer.bestCase.rulesCheck).toEqual({ passed: true, errors: [] });
    });

    it('respects the Summer hour limit, 10 or 12 with a graduation plan', () => {
      const limited = (limit) =>
        pathFor({ semester: 3, failed: ['CSEN 301'], summerRoundLimit: limit }).routes.find((r) => r.id === 'summer');
      [limited(undefined), limited(12)].forEach((r, i) => {
        const cap = i === 0 ? 10 : 12;
        summerTerms(r).forEach((t) => expect(t.hours).toBeLessThanOrEqual(cap));
        if (r.bestCase) summerTerms(r.bestCase).forEach((t) => expect(t.hours).toBeLessThanOrEqual(cap));
      });
      expect(pathFor({ semester: 3 }).summary.summerRoundLimit).toBe(10);
    });
  });

  describe('Summer regulations', () => {
    const { SUMMER_ROUND_MAX_COURSES, isLanguageCourse } = require('../services/academicPathService');
    const plans = (p) => [p.routes.find((r) => r.id === 'summer'), p.routes.find((r) => r.id === 'summer').bestCase].filter(Boolean);

    it('takes at most 3 courses in a round, in the likely plan and the best case', () => {
      expect(SUMMER_ROUND_MAX_COURSES).toBe(3);
      [path, pathFor({ semester: 1 }), pathFor({ semester: 5 })].forEach((p) =>
        plans(p).forEach((plan) =>
          plan.terms.filter((t) => t.season === 'Summer').forEach((t) => expect(t.courses.length).toBeLessThanOrEqual(3))
        )
      );
    });

    it('never takes the same course in more than one round', () => {
      [path, pathFor({ semester: 1 })].forEach((p) =>
        plans(p).forEach((plan) => {
          const codes = plan.terms.flatMap((t) => t.courses.map((c) => c.code));
          expect(new Set(codes).size).toBe(codes.length);
        })
      );
    });

    it('recognises language courses', () => {
      expect(isLanguageCourse({ code: 'AS 102', name: 'English for Academic Purposes' })).toBe(true);
      expect(isLanguageCourse({ code: 'GERM 101', name: 'German Language I' })).toBe(true);
      expect(isLanguageCourse({ code: 'CSEN 301', name: 'Data Structures and Algorithms' })).toBe(false);
    });

    it('keeps language and faculty courses out of the same round', () => {
      const course = (code, name) => ({
        id: code, code, name, creditHours: 3, recommendedSemester: 5, offeringSeasons: ['Winter'],
        isRetake: false, prerequisites: [],
      });
      const remaining = [
        course('AS 102', 'English for Academic Purposes'),
        course('SM 101', 'Scientific Methods'),
        course('CSEN 501', 'Faculty one'),
        course('CSEN 502', 'Faculty two'),
        course('CSEN 503', 'Faculty three'),
      ];
      const mixed = buildAcademicPath({
        student: { major: 'Computer Science', currentSemester: 4, academicStanding: 'Good Standing' },
        history: { remaining, summary: { gpa: 2, completedHours: 0, currentHours: 0, remainingHours: 15 } },
        now: NOW,
      });
      plans({ routes: mixed.routes }).forEach((plan) =>
        plan.terms.filter((t) => t.season === 'Summer').forEach((t) => {
          const kinds = new Set(t.courses.map((c) => (isLanguageCourse(c) ? 'language' : 'faculty')));
          expect(kinds.size).toBeLessThanOrEqual(1);
        })
      );
    });

    it('says that no financial aid applies to Summer courses', () => {
      expect(summer.condition.text).toMatch(/no financial aid or scholarship applies to Summer courses/);
      expect(summer.condition.text).toMatch(/3 courses per round/);
      expect(path.assumptions.join(' ')).toMatch(/no financial aid or scholarship applies/);
    });
  });

  it('can still reach a course that is never offered by opening it on demand', () => {
    const remaining = [
      { id: 'X', code: 'XXXX 101', name: 'Never offered', creditHours: 4, recommendedSemester: 5, offeringSeasons: [], isRetake: false, prerequisites: [] },
    ];
    const odd = buildAcademicPath({
      student: { major: 'DMET', currentSemester: 4, academicStanding: 'Good Standing' },
      history: { remaining, summary: { gpa: 2, completedHours: 0, currentHours: 0, remainingHours: 4 } },
      now: NOW,
    });
    const route = odd.routes.find((r) => r.id === 'summer');
    expect(route.graduationTerm).toBeNull();
    expect(route.bestCase.terms[0].courses[0]).toMatchObject({ code: 'XXXX 101', summerDemand: true });
    expect(route.bestCase.expectedFinish).toBeTruthy();
  });

  it('explains the usual pattern, the best case and the internship', () => {
    const text = summer.condition.text;
    expect(text).toMatch(/Round 1 usually runs the Winter courses and Round 2 the Spring courses/);
    expect(text).toMatch(/only uses a course in the round that usually runs it/);
    expect(text).toMatch(/internship/);
    if (summer.bestCase) expect(text).toMatch(/enough students register/);
  });

  it('gives both dates in the insight', () => {
    const insight = path.insights.find((i) => /Summer/.test(i));
    if (summer.bestCase && summer.bestCase.finishIndex < route('fastest').finishIndex) {
      expect(insight).toMatch(/as early as/);
      summer.bestCase.demandCourses.forEach((code) => expect(insight).toContain(code));
      expect(insight).toMatch(/Do not count on either/);
    }
  });

  it('suggests a Summer round for a retake in the priority reasons', () => {
    const retake = path.priorities.find((p) => p.code === 'CSEN 301');
    expect(retake.reasons.join(' ')).toMatch(/Summer round could let you retake it sooner/);
  });

  it('gives the advice layer the two dates', () => {
    const advice = buildFallbackAdvice(path);
    const entry = advice.routes.find((r) => r.id === 'summer');
    if (summer.bestCase) expect(entry.summary).toMatch(/Best case:/);
  });
});

describe('bachelor thesis semester', () => {
  const path = pathFor({ semester: 5, failed: ['CSEN 301'] });
  const thesisTerm = (route) => route.terms.find((t) => t.isThesis);
  // The thesis shortcut and setback routes change the thesis semester on purpose and are tested below.
  // The Summer route may also take courses beside the thesis, so it is tested separately.
  const plain = (routes) => routes.filter((route) => !route.id.startsWith('thesis') && route.id !== 'summer');

  it('reserves exactly one full-load Winter or Spring semester, numbered 8 or later, on every route', () => {
    plain(path.routes).forEach((route) => {
      const terms = route.terms.filter((t) => t.isThesis);
      expect(terms).toHaveLength(1);
      expect(terms[0].season).not.toBe('Summer');
      expect(terms[0].semester).toBeGreaterThanOrEqual(8);
      expect(terms[0].courses.map((c) => c.code)).toEqual(['Thesis']);
      expect(terms[0].hours).toBe(terms[0].limit);
    });
  });

  it('puts no other course beside the thesis, and does not call it a light semester or the busiest one', () => {
    plain(path.routes).forEach((route) => {
      const term = thesisTerm(route);
      expect(term.courses).toHaveLength(1);
      expect(term.belowMinimum).toBe(false);
      expect(route.peakHours).toBeLessThanOrEqual(Math.max(...route.terms.filter((t) => !t.isThesis).map((t) => t.limit)));
    });
  });

  it('waits until at most two core courses from semesters 1-6 are still missing, and RPW is done', () => {
    const remaining = remainingFrom(1);
    const core = new Set(remaining.filter((c) => COURSES.find((x) => x.code === c.code).courseType === 'Core' && c.code !== 'MNGT 601' && c.recommendedSemester <= 6).map((c) => c.code));
    const early = pathFor({ semester: 1 });
    early.routes.forEach((route) => {
      const thesisAt = route.terms.findIndex((t) => t.isThesis);
      const doneBefore = new Set(route.terms.slice(0, thesisAt).flatMap((t) => t.courses.map((c) => c.code)));
      const missing = [...core].filter((code) => !doneBefore.has(code)).length;
      expect(missing).toBeLessThanOrEqual(2);
      expect(doneBefore.has('RPW 401')).toBe(true);
    });
  });

  it('adds no thesis for a student already in semester 8, who is writing it now', () => {
    const now = pathFor({ semester: 9 });
    now.routes.forEach((route) => expect(route.terms.some((t) => t.isThesis)).toBe(false));
  });

  it('counts the thesis semester in the finish date, even when it is the last thing left', () => {
    const one = [{
      id: 'X', code: 'CSEN 999', name: 'Last course', creditHours: 4, recommendedSemester: 5, courseType: 'Core',
      offeringSeasons: ['Winter', 'Spring'], isRetake: false, prerequisites: [],
    }];
    const result = buildAcademicPath({
      student: { major: 'Computer Science', currentSemester: 4, academicStanding: 'Good Standing' },
      history: { remaining: one, summary: { gpa: 2, completedHours: 100, currentHours: 0, remainingHours: 4 } },
      now: NOW,
    });
    const fastest = result.routes.find((r) => r.id === 'fastest');
    const last = fastest.terms[fastest.terms.length - 1];
    expect(last.isThesis).toBe(true);
    expect(last.semester).toBeGreaterThanOrEqual(8);
    expect(fastest.graduationTerm).toBe(last.label);
  });

  it('does not count the thesis among the courses a route covers or in its hours', () => {
    const route = path.routes.find((r) => r.id === 'fastest');
    const courseHours = route.terms.filter((t) => !t.isThesis).reduce((sum, t) => sum + t.hours, 0);
    expect(route.totalHours).toBe(courseHours);
  });

  it('says so in the assumptions, and ties the thesis to the 3.70 GPA', () => {
    expect(path.assumptions.join(' ')).toMatch(/bachelor thesis is planned as one full-load Winter or Spring semester/);
    expect(pathFor({ semester: 5, gpa: 3.9 }).insights.join(' ')).toMatch(/to graduate and to start the bachelor thesis/);
  });
});

describe('study regulations', () => {
  it('flags terms under 60% of the regular load, but never the last term', () => {
    const path = pathFor({ semester: 5 });
    path.routes.forEach((route) => {
      route.terms.forEach((term, index) => {
        if (index === route.terms.length - 1) expect(term.belowMinimum).toBe(false);
        if (term.belowMinimum) expect(term.season).not.toBe('Summer');
      });
      expect(route.lowLoadTerms).toBe(route.terms.filter((t) => t.belowMinimum).length);
    });
  });

  it('counts semesters and Summer rounds apart, and gives the 60% mark for Winter and Spring only', () => {
    const path = pathFor({ semester: 3, failed: ['CSEN 301'] });
    path.routes.forEach((route) => {
      expect(route.semesterCount + route.summerRoundCount).toBe(route.termCount);
      expect(route.summerRoundCount).toBe(route.terms.filter((t) => t.season === 'Summer').length);
      route.terms.forEach((term) => {
        // The thesis semester may show a raised limit when courses sit beside it.
        if (term.isThesis) return;
        if (term.season === 'Summer') expect(term.minimumHours).toBeNull();
        else expect(term.minimumHours).toBe(Math.ceil(0.6 * (term.limit / (route.id === 'balanced' ? 0.8 : 1))));
      });
    });
    expect(path.routes.find((r) => r.id === 'fastest').summerRoundCount).toBe(0);
  });

  it('says semesters, with Summer rounds counted separately, in the computed advice', () => {
    const path = pathFor({ semester: 3, failed: ['CSEN 301'] });
    const text = JSON.stringify(buildFallbackAdvice(path));
    expect(text).toMatch(/\d+ semesters?/);
    expect(text).not.toMatch(/\d+ terms?\b/);
    expect(text).toMatch(/Summer rounds?/);
  });

  it('warns once, in plain words, when the fastest route leaves terms under 60%', () => {
    const path = pathFor({ semester: 5, failed: ['CSEN 301'] });
    if (path.routes[0].lowLoadTerms > 0) {
      expect(path.insights.join(' ')).toMatch(/under 60% of the regular load/);
      expect(path.insights.join(' ')).toMatch(/military deferment/);
    }
  });

  it('counts semesters at the finish and flags a route past the 65% extension', () => {
    const path = pathFor({ semester: 5 });
    path.routes.forEach((route) => {
      expect(route.totalSemesters).toBeGreaterThan(4);
      expect(route.exceedsMaxDuration).toBe(route.totalSemesters > MAX_SEMESTERS);
    });
    expect(MAX_SEMESTERS).toBe(16);
    // A student already in semester 15 with courses left must go past 16.
    const late = pathFor({ semester: 15 });
    const fastest = late.routes.find((r) => r.id === 'fastest');
    if (fastest) {
      expect(fastest.exceedsMaxDuration).toBe(fastest.totalSemesters > MAX_SEMESTERS);
    }
  });

  it('warns that graduation needs a cumulative GPA of 3.70 or better', () => {
    const weak = pathFor({ semester: 5, gpa: 3.9 });
    expect(weak.insights.join(' ')).toMatch(/3\.90.*3\.70 \(D\+\) or better is required to graduate/);
    expect(pathFor({ semester: 5, gpa: GRADUATION_GPA }).insights.join(' ')).not.toMatch(/required to graduate/);
    expect(pathFor({ semester: 5, gpa: 1.5 }).insights.join(' ')).not.toMatch(/required to graduate/);
  });

  it('mentions the compulsory internship on the Summer route and in the assumptions', () => {
    const path = pathFor({ semester: 3, failed: ['CSEN 301'], summer: { 'CSEN 301': [1] } });
    const summer = path.routes.find((r) => r.id === 'summer');
    expect(summer.condition.text).toMatch(/internship/);
    expect(path.assumptions.join(' ')).toMatch(/internship.*is not planned here/);
  });

  it('tells a probation student about the two-semester recovery period', () => {
    const path = pathFor({ semester: 4, standing: 'Probation', gpa: 3.9 });
    const advice = buildFallbackAdvice(path);
    expect(advice.watchOuts.join(' ')).toMatch(/two semesters to bring your cumulative GPA to 3\.70/);
  });
});

describe('advisor exception for a failed prerequisite', () => {
  /**
   * A student like Ziad: the current semester is in progress, everything older
   * is passed except one failed course and the courses that depend on it, so
   * the failed course (not the workload) sets the finish date.
   */
  const stuckBehind = (failedCode, { inProgressSemester = 5 } = {}) => {
    const required = COURSES.filter((c) => c.courseType !== 'Elective' && c.majors.includes('Computer Science'));
    const blocked = new Set([failedCode]);
    for (let grew = true; grew; ) {
      grew = false;
      required.forEach((c) => {
        if (!blocked.has(c.code) && c.prerequisites.some((code) => blocked.has(code))) {
          blocked.add(c.code);
          grew = true;
        }
      });
    }
    const owed = required.filter((c) => c.recommendedSemester > inProgressSemester || blocked.has(c.code));
    const remaining = owed.map((c) => ({
      id: c.code, code: c.code, name: c.name, creditHours: c.creditHours,
      recommendedSemester: c.recommendedSemester, courseType: c.courseType, offeringSeasons: c.offeringSeasons, summerRounds: [],
      isRetake: c.code === failedCode,
      prerequisites: c.prerequisites.map((code) => ({
        id: code, code, name: code, passed: !owed.some((o) => o.code === code),
      })),
    }));
    return buildAcademicPath({
      student: { major: 'Computer Science', currentSemester: inProgressSemester, academicStanding: 'Good Standing' },
      history: { remaining, summary: { gpa: 1.8, completedHours: 90, currentHours: 24, remainingHours: 60 } },
      now: NOW,
    });
  };
  const path = stuckBehind('CSEN 301');
  const fastest = path.routes.find((r) => r.id === 'fastest');
  const exception = path.routes.find((r) => r.id === 'exception');

  it('adds a conditional route that finishes strictly earlier and passes the rules', () => {
    expect(exception).toBeDefined();
    expect(exception.conditional).toBe(true);
    expect(exception.condition.kind).toBe('exception');
    expect(exception.finishIndex).toBeLessThan(fastest.finishIndex);
    expect(exception.rulesCheck).toEqual({ passed: true, errors: [] });
    expect(path.recommendedRouteId).not.toBe('exception');
  });

  it('still places the failed course itself, and names it in the notice', () => {
    const placed = exception.terms.flatMap((t) => t.courses.map((c) => c.code));
    expect(placed).toContain('CSEN 301');
    expect(exception.exception.retakes.map((c) => c.code)).toEqual(['CSEN 301']);
    expect(exception.condition.text).toMatch(/at least D/);
    expect(exception.condition.text).toMatch(/within one year/);
  });

  it('flags exactly the courses that start before the failed one is passed', () => {
    const termOf = new Map();
    exception.terms.forEach((t, index) => t.courses.forEach((c) => termOf.set(c.code, { index, course: c })));
    const retakeAt = termOf.get('CSEN 301').index;
    const flagged = [...termOf].filter(([, v]) => v.course.needsApproval).map(([code]) => code);
    expect(flagged.length).toBeGreaterThan(0);
    expect(exception.approvalCourses).toEqual(flagged);
    flagged.forEach((code) => expect(termOf.get(code).index).toBeLessThanOrEqual(retakeAt));
    // A course that needs nothing from CSEN 301 is never flagged.
    const unrelated = [...termOf.values()].find((v) => !v.course.needsApproval && v.course.code !== 'CSEN 301');
    expect(unrelated.course.needsApproval).toBe(false);
  });

  it('gives the other routes no approval marks', () => {
    path.routes
      .filter((r) => r.id !== 'exception')
      .forEach((r) => r.terms.forEach((t) => t.courses.forEach((c) => expect(c.needsApproval).toBe(false))));
  });

  it('says so in the insights', () => {
    expect(path.insights.join(' ')).toMatch(/lets you take .* before you pass CSEN 301/);
  });

  it('adds nothing when no failed course holds another one up', () => {
    // CSEN 703 is a semester-7 course that nothing depends on.
    expect(stuckBehind('CSEN 703').routes.map((r) => r.id)).not.toContain('exception');
    expect(pathFor({ semester: 5 }).routes.map((r) => r.id)).not.toContain('exception');
  });
});

describe('repeat limit', () => {
  const attempt = (term, code = 'CSEN 301', grade = 'F') => ({
    course: { id: code, code }, grade, passed: grade !== 'F', term, semester: 3,
  });
  const limits = (completed) => pathFor({ semester: 5, failed: ['CSEN 301'], completed }).repeatLimits;

  it('says nothing about a course failed once (two repeats left)', () => {
    expect(limits([attempt('2024/2025 Winter')])).toEqual([]);
  });

  it('warns when only one repeat is left', () => {
    const [entry] = limits([attempt('2024/2025 Winter'), attempt('2025/2026 Winter')]);
    expect(entry).toMatchObject({ code: 'CSEN 301', failedAttempts: 2, repeatsLeft: 1 });
    const path = pathFor({ semester: 5, failed: ['CSEN 301'], completed: [attempt('2024/2025 Winter'), attempt('2025/2026 Winter')] });
    expect(path.insights.join(' ')).toMatch(/CSEN 301 has been failed 2 times, so this is your last repeat/);
    expect(path.priorities.find((p) => p.code === 'CSEN 301').reasons.join(' ')).toMatch(/only 1 repeat is left/);
  });

  it('warns when no repeat is left', () => {
    const three = [attempt('2023/2024 Winter'), attempt('2024/2025 Winter'), attempt('2025/2026 Winter')];
    expect(limits(three)[0]).toMatchObject({ failedAttempts: 3, repeatsLeft: 0 });
    const path = pathFor({ semester: 5, failed: ['CSEN 301'], completed: three });
    expect(path.insights.join(' ')).toMatch(/no repeats left for CSEN 301/);
    expect(path.priorities.find((p) => p.code === 'CSEN 301').reasons.join(' ')).toMatch(/no repeats left/);
  });

  it('does not count makeup attempts as repeats', () => {
    expect(limits([attempt('2024/2025 Winter'), attempt('2024/2025 First Makeup')])).toEqual([]);
  });
});

describe('makeup exam route', () => {
  /** One failed attempt of `code`, in the given term. */
  const failedIn = (term, code = 'DMET 502') => ({
    course: { id: code, code },
    grade: 'F',
    passed: false,
    term,
    semester: 7,
  });
  const historyFor = (completed, failed = ['DMET 502']) => ({
    remaining: remainingFrom(7, { failed }),
    completed,
    summary: { gpa: 2, completedHours: 100, currentHours: 0, remainingHours: 40 },
  });
  const candidates = (completed, now = NOW, failed) =>
    makeupCandidates(historyFor(completed, failed), now).map((c) => c.code);

  it('applies to a Winter failure while the next Spring revision week is ahead', () => {
    // Today is 9 December 2026: Winter 2026/2027 is running, Spring is next.
    expect(candidates([failedIn('2026/2027 Winter')])).toEqual(['DMET 502']);
  });

  it('applies to a Spring failure, held in the next Winter revision week', () => {
    expect(candidates([failedIn('2026/2027 Spring')], new Date('2027-06-20T10:00:00'))).toEqual(['DMET 502']);
  });

  it('does not apply once that revision week has passed', () => {
    expect(candidates([failedIn('2025/2026 Winter')])).toEqual([]);
    expect(candidates([failedIn('2025/2026 Spring')])).toEqual([]);
  });

  it('does not apply after a makeup attempt, or to a Summer failure', () => {
    expect(candidates([failedIn('2026/2027 Winter'), failedIn('2026/2027 First Makeup')])).toEqual([]);
    expect(candidates([failedIn('2026/2027 Summer')])).toEqual([]);
  });

  it('ignores courses that were never failed', () => {
    expect(candidates([], NOW, [])).toEqual([]);
  });

  const withMakeup = pathFor({
    semester: 7,
    failed: ['DMET 502'],
    completed: [failedIn('2026/2027 Winter')],
  });
  const route = (path, id) => path.routes.find((r) => r.id === id);

  it('adds a conditional route that clears the failed course and passes the rules', () => {
    const makeup = route(withMakeup, 'makeup');
    expect(makeup.conditional).toBe(true);
    expect(makeup.condition.kind).toBe('makeup');
    expect(makeup.makeupCourses.map((c) => c.code)).toEqual(['DMET 502']);
    expect(makeup.makeupFeeLE).toBe(MAKEUP_FEE_LE);
    expect(makeup.rulesCheck).toEqual({ passed: true, errors: [] });
    const placed = makeup.terms.flatMap((t) => t.courses.map((c) => c.code));
    expect(placed).not.toContain('DMET 502');
    expect(placed.length).toBe(route(withMakeup, 'fastest').terms.flatMap((t) => t.courses).length - 1);
  });

  it('names the term whose revision week holds the exam, and never recommends the route', () => {
    expect(route(withMakeup, 'makeup').condition.text).toMatch(/revision week of 2026\/2027 Spring/);
    expect(route(withMakeup, 'makeup').condition.text).toMatch(/3,900/);
    expect(withMakeup.recommendedRouteId).not.toBe('makeup');
  });

  it('finishes no later than the fastest route, and says when it finishes sooner', () => {
    const makeup = route(withMakeup, 'makeup');
    expect(makeup.finishIndex).toBeLessThanOrEqual(route(withMakeup, 'fastest').finishIndex);
    if (makeup.finishIndex < route(withMakeup, 'fastest').finishIndex) {
      expect(withMakeup.insights.join(' ')).toMatch(/pass the makeup exam for DMET 502/);
    }
  });

  describe('second makeup', () => {
    const second = route(withMakeup, 'makeup2');

    it('adds a second-attempt route that costs both exams and passes the rules', () => {
      expect(second.conditional).toBe(true);
      expect(second.makeupFeeLE).toBe(MAKEUP_FEE_LE + SECOND_MAKEUP_FEE_LE);
      expect(second.rulesCheck).toEqual({ passed: true, errors: [] });
      expect(second.condition.text).toMatch(/fail the first makeup|do not pass the first makeup/);
      expect(second.condition.text).toMatch(/revision week of 2027\/2028 Winter/);
      expect(withMakeup.recommendedRouteId).not.toBe('makeup2');
    });

    it('is never faster than the first makeup, and a term-held dependent waits for it', () => {
      const first = route(withMakeup, 'makeup');
      expect(second.finishIndex).toBeGreaterThanOrEqual(first.finishIndex);
      // DMET 901 needs DMET 502, which is only cleared at the second makeup
      // (start of Winter 2027/2028), so it cannot sit in the Spring before it.
      second.terms
        .filter((t) => t.label === '2026/2027 Spring')
        .forEach((t) => expect(t.courses.map((c) => c.code)).not.toContain('DMET 901'));
    });

    it('is only offered with at most two failed courses', () => {
      const three = pathFor({
        semester: 7,
        failed: ['DMET 502', 'CSEN 701', 'CSEN 702'],
        completed: ['DMET 502', 'CSEN 701', 'CSEN 702'].map((code) => failedIn('2026/2027 Winter', code)),
      });
      expect(three.routes.map((r) => r.id)).toContain('makeup');
      expect(three.routes.map((r) => r.id)).not.toContain('makeup2');
    });

    it('notes that the price policy and the old regulations differ', () => {
      expect(withMakeup.assumptions.join(' ')).toMatch(/older makeup regulations mention free attempts/);
      expect(pathFor({ semester: 7 }).assumptions.join(' ')).not.toMatch(/free attempts/);
    });
  });

  it('adds no makeup route when nothing qualifies', () => {
    const none = pathFor({ semester: 7, failed: ['DMET 502'], completed: [failedIn('2025/2026 Winter')] });
    expect(none.routes.map((r) => r.id).filter((id) => !id.startsWith('thesis'))).toEqual(['fastest', 'balanced', 'curriculum', 'summer']);
  });
});

describe('course summer rounds', () => {
  const Course = require('../models/Course');
  const base = {
    code: 'CSEN 999', name: 'Test', creditHours: 4, courseType: 'Core', faculty: 'MET',
    majors: ['Computer Science'], recommendedSemester: 3, offeringSeasons: ['Winter'],
  };

  it('sorts rounds, drops duplicates and adds Summer to the offering seasons', async () => {
    const course = new Course({ ...base, summerRounds: [2, 1, 1] });
    await course.validate();
    expect([...course.summerRounds]).toEqual([1, 2]);
    expect([...course.offeringSeasons]).toEqual(['Winter', 'Summer']);
  });

  it('rejects a round that does not exist and leaves ordinary courses alone', async () => {
    await expect(new Course({ ...base, summerRounds: [3] }).validate()).rejects.toThrow(/Summer round must be 1 or 2/);
    const plain = new Course(base);
    await plain.validate();
    expect([...plain.summerRounds]).toEqual([]);
    expect([...plain.offeringSeasons]).toEqual(['Winter']);
  });
});

describe('academic situations', () => {
  it('says so when lightening the load costs no time', () => {
    const path = pathFor({ semester: 5, failed: ['CSEN 301'] });
    const [fastest, balanced] = path.routes;
    if (fastest.finishIndex === balanced.finishIndex) {
      expect(path.insights[0]).toMatch(/not by your workload/);
      expect(buildFallbackAdvice(path).watchOuts[0]).toBe(path.insights[0]);
    } else {
      expect(path.insights.join(' ')).not.toMatch(/not by your workload/);
    }
  });

  it('puts a retake first and flags it as a priority', () => {
    const path = pathFor({ semester: 5, failed: ['CSEN 301'] });
    expect(path.summary.retakes).toBe(1);
    expect(path.priorities[0].code).toBe('CSEN 301');
    expect(path.priorities[0].reasons[0]).toMatch(/retake/i);
  });

  it('lowers the allowance for a probation student, which can only slow the routes down', () => {
    const good = pathFor({ semester: 3, gpa: 1.8 });
    const probation = pathFor({ semester: 3, standing: 'Probation', gpa: 3.9 });
    expect(probation.summary.isProbation).toBe(true);
    expect(probation.routes[0].peakHours).toBeLessThanOrEqual(26);
    expect(probation.routes[0].finishIndex).not.toBeNull();
    expect(probation.routes[0].finishIndex).toBeGreaterThanOrEqual(good.routes[0].finishIndex);
  });

  it('reports a finished student as complete with no routes', () => {
    const path = pathFor({ semester: 99 });
    expect(path.complete).toBe(true);
    expect(path.routes).toEqual([]);
    expect(path.recommendedRouteId).toBeNull();
  });

  it('reports a course that cannot be offered as unplaced instead of guessing', () => {
    const remaining = [
      {
        id: 'X', code: 'XXXX 101', name: 'Never offered', creditHours: 4, recommendedSemester: 5,
        offeringSeasons: [], isRetake: false, prerequisites: [],
      },
    ];
    const path = buildAcademicPath({
      student: { major: 'DMET', currentSemester: 4, academicStanding: 'Good Standing' },
      history: { remaining, summary: { gpa: 2, completedHours: 0, currentHours: 0, remainingHours: 4 } },
      now: NOW,
    });
    // Never offered in Winter or Spring: only a Summer opening on demand could place it.
    path.routes.filter((r) => !r.conditional).forEach((r) => {
      expect(r.graduationTerm).toBeNull();
      expect(r.unplaced.map((c) => c.code)).toEqual(['XXXX 101']);
    });
    const summer = path.routes.find((r) => r.id === 'summer');
    // The likely plan cannot place it; only the best case, opening it on demand, can.
    expect(summer.graduationTerm).toBeNull();
    expect(summer.bestCase.terms[0].courses[0]).toMatchObject({ code: 'XXXX 101', summerDemand: true });
    expect(path.recommendedRouteId).toBeNull();
  });

  it('ranks a gateway course by what it unlocks', () => {
    const impact = courseImpact(remainingFrom(1));
    expect(impact.get('CSEN 102').chain).toBeGreaterThan(impact.get('CSEN 401').chain);
    expect(impact.get('CSEN 102').unlocks).toBeGreaterThan(0);
  });

  it('extends the usual three planning terms across a whole degree', () => {
    const terms = termSequence(NOW);
    expect(terms[0]).toEqual({ season: 'Spring', academicYear: '2026/2027' });
    expect(terms[1]).toEqual({ season: 'Summer', academicYear: '2026/2027', round: 1 });
    expect(terms[2]).toEqual({ season: 'Summer', academicYear: '2026/2027', round: 2 });
    expect(terms[3]).toEqual({ season: 'Winter', academicYear: '2027/2028' });
    expect(terms.length).toBe(32);
  });
});

describe('advice layer', () => {
  const path = pathFor({ semester: 5, failed: ['CSEN 301'] });
  const goodAnswer = () => ({
    headline: 'Take the fastest route.',
    routes: path.routes.map((r) => ({ id: r.id, summary: `Summary ${r.id}`, tradeoff: `Tradeoff ${r.id}` })),
    priorities: path.priorities.map((p) => ({ code: p.code, why: `Because ${p.code}` })),
    watchOuts: ['Mind the retake.'],
  });

  beforeEach(() => {
    clearAdviceCache();
    delete process.env.GEMINI_API_KEY;
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('answers from computed facts when no key is set', async () => {
    const generate = jest.fn();
    const { advice, ai } = await adviseOnPath({ path, studentKey: 's1', generate });
    expect(ai.status).toBe('disabled');
    expect(generate).not.toHaveBeenCalled();
    expect(advice.headline).toMatch(/gets you to/);
    expect(advice.routes.map((r) => r.id)).toEqual(path.routes.map((r) => r.id));
    expect(advice.priorities[0].code).toBe('CSEN 301');
  });

  it('uses Gemini wording when it validates, then serves the repeat from cache', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const generate = jest.fn().mockResolvedValue(goodAnswer());

    const first = await adviseOnPath({ path, studentKey: 's1', generate });
    expect(first.ai.status).toBe('ok');
    expect(first.advice.headline).toBe('Take the fastest route.');
    expect(first.advice.routes[0].summary).toBe('Summary fastest');

    const second = await adviseOnPath({ path, studentKey: 's1', generate });
    expect(second.ai.status).toBe('cached');
    expect(generate).toHaveBeenCalledTimes(1);

    await adviseOnPath({ path, studentKey: 's1', generate, force: true });
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('drops a date that is not one the engine computed, or another route\'s date quoted as its own', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const [first, second] = path.routes;
    const answer = goodAnswer();
    answer.headline = 'You will finish in March 1999.';
    // A route summary quoting a different route's finish date as if it were its own.
    answer.routes[0].summary = `This route finishes in ${second.expectedFinish}.`;
    answer.routes[1].summary = `This route finishes in ${second.expectedFinish}.`;
    const { advice } = await adviseOnPath({ path, studentKey: 's6', generate: async () => answer });
    expect(advice.headline).toBe(buildFallbackAdvice(path).headline);
    if (first.expectedFinish !== second.expectedFinish) {
      expect(advice.routes[0].summary).toBe(buildFallbackAdvice(path).routes[0].summary);
    }
    expect(advice.routes[1].summary).toBe(`This route finishes in ${second.expectedFinish}.`);
  });

  it('keeps text that names June, July or August dates and a "2026/2027 Spring" semester', () => {
    const fake = {
      routes: [{ id: 'fastest', expectedFinish: 'June 2028', bestCase: null, terms: [{ courses: [{ code: 'CSEN 301' }] }] }],
      priorities: [],
    };
    const fallback = { headline: 'fb', routes: [{ id: 'fastest', summary: 'fb', tradeoff: 'fb' }], priorities: [], watchOuts: [] };
    const answer = {
      headline: 'You finish in June 2028, starting in the 2026/2027 Spring semester.',
      routes: [{ id: 'fastest', summary: 'You take CSEN 301 first and finish in June 2028.', tradeoff: 'July 2028 is not this route.' }],
      priorities: [],
      watchOuts: [],
    };
    const merged = mergeAdvice(fake, fallback, answer);
    expect(merged.headline).toBe(answer.headline);
    expect(merged.routes[0].summary).toBe(answer.routes[0].summary);
    // July 2028 is not a date any route has, so that sentence is rejected.
    expect(merged.routes[0].tradeoff).toBe('fb');
  });

  it('does not crash on a warning that contains a date, and drops one with an unknown date', () => {
    const fake = { routes: [{ id: 'fastest', expectedFinish: 'June 2028', bestCase: null, terms: [{ courses: [{ code: 'CSEN 301' }] }] }], priorities: [] };
    const fallback = { headline: 'fb', routes: [{ id: 'fastest', summary: 'fb', tradeoff: 'fb' }], priorities: [], watchOuts: ['computed warning'] };
    const merged = mergeAdvice(fake, fallback, {
      headline: 'h',
      routes: [{ id: 'fastest', summary: 'ok', tradeoff: 'ok' }],
      priorities: [],
      // The second and third warnings have dates; only the first of them is one the engine computed.
      watchOuts: ['Plain warning.', 'You could finish in June 2028.', 'You could finish in March 1999.'],
    });
    expect(merged.watchOuts).toEqual(['Plain warning.', 'You could finish in June 2028.']);
    const allBad = mergeAdvice(fake, fallback, { headline: 'h', routes: [], priorities: [], watchOuts: ['March 1999 only.'] });
    expect(allBad.watchOuts).toEqual(['computed warning']);
  });

  it('still rejects an invented course code written in capitals', () => {
    const fake = { routes: [{ id: 'fastest', expectedFinish: 'June 2028', bestCase: null, terms: [{ courses: [{ code: 'CSEN 301' }] }] }], priorities: [] };
    const fallback = { headline: 'fb', routes: [{ id: 'fastest', summary: 'fb', tradeoff: 'fb' }], priorities: [], watchOuts: [] };
    const merged = mergeAdvice(fake, fallback, {
      headline: 'Take MATH 999 first.',
      routes: [{ id: 'fastest', summary: 'Start with CSEN 301 and FAKE 101.', tradeoff: 'ok' }],
      priorities: [],
      watchOuts: [],
    });
    expect(merged.headline).toBe('fb');
    expect(merged.routes[0].summary).toBe('fb');
    expect(merged.routes[0].tradeoff).toBe('ok');
  });

  it('accepts a long headline that restates several insights', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const answer = goodAnswer();
    answer.headline = 'Take the fastest route. '.repeat(30).trim();
    const { advice, ai } = await adviseOnPath({ path, studentKey: 's5', generate: async () => answer });
    expect(ai.status).toBe('ok');
    expect(advice.headline).toBe(answer.headline);
  });

  it('ignores routes and courses Gemini invents', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const answer = goodAnswer();
    answer.routes.push({ id: 'teleport', summary: 'Graduate tomorrow', tradeoff: 'None' });
    answer.priorities.push({ code: 'FAKE 999', why: 'Made up' });
    const { advice } = await adviseOnPath({ path, studentKey: 's2', generate: async () => answer });
    expect(advice.routes.map((r) => r.id)).toEqual(path.routes.map((r) => r.id));
    expect(advice.priorities.map((p) => p.code)).not.toContain('FAKE 999');
  });

  it('drops explanations that mention a course that is not in the data', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const answer = goodAnswer();
    answer.routes[0].summary = 'Start with FAKE 999 right away.';
    answer.headline = 'Take MATH 101, which is not in your plan.';
    const { advice } = await adviseOnPath({ path, studentKey: 's4', generate: async () => answer });
    expect(advice.routes[0].summary).not.toMatch(/FAKE 999/);
    expect(advice.routes[0].summary).toMatch(/Finishes in/);
    expect(advice.headline).toBe(buildFallbackAdvice(path).headline);
    expect(advice.routes[1].summary).toBe('Summary balanced');
  });

  it.each([
    ['a malformed answer', async () => ({ headline: 5 })],
    ['a Gemini failure', async () => { throw new GeminiError('boom', { code: 'timeout' }); }],
  ])('falls back to computed advice on %s', async (_label, generate) => {
    process.env.GEMINI_API_KEY = 'test-key';
    const { advice, ai } = await adviseOnPath({ path, studentKey: 's3', generate });
    expect(ai.status).toBe('unavailable');
    expect(advice).toEqual(buildFallbackAdvice(path));
  });
});

describe('gemini client', () => {
  const env = { GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-2.5-flash' };
  const reply = (body, ok = true, status = 200) => async () => ({ ok, status, json: async () => body });

  it('refuses to call out without a key', async () => {
    await expect(generateJson({ prompt: 'x', schema: {}, env: {}, fetchImpl: jest.fn() })).rejects.toMatchObject({
      code: 'not_configured',
    });
  });

  it('sends the key as a header, never in the URL, and parses the JSON answer', async () => {
    const fetchImpl = jest.fn(reply({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] }));
    await expect(generateJson({ prompt: 'x', schema: { type: 'OBJECT' }, env, fetchImpl })).resolves.toEqual({ a: 1 });
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).not.toContain('k=');
    expect(options.headers['x-goog-api-key']).toBe('k');
    expect(JSON.parse(options.body).generationConfig.responseMimeType).toBe('application/json');
  });

  it('retries a busy model up to twice, but not a bad key', async () => {
    const ok = { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] }) };
    const busy = { ok: false, status: 503, json: async () => ({ error: { message: 'overloaded' } }) };
    const flaky = jest.fn().mockResolvedValueOnce(busy).mockResolvedValueOnce(ok);
    await expect(generateJson({ prompt: 'x', schema: {}, env, fetchImpl: flaky, retryDelaysMs: [0, 0] })).resolves.toEqual({ a: 1 });
    expect(flaky).toHaveBeenCalledTimes(2);

    const twice = jest.fn().mockResolvedValueOnce(busy).mockResolvedValueOnce(busy).mockResolvedValueOnce(ok);
    await expect(generateJson({ prompt: 'x', schema: {}, env, fetchImpl: twice, retryDelaysMs: [0, 0] })).resolves.toEqual({ a: 1 });
    const always = jest.fn().mockResolvedValue(busy);
    await expect(generateJson({ prompt: 'x', schema: {}, env, fetchImpl: always, retryDelaysMs: [0, 0] })).rejects.toMatchObject({ status: 503 });
    expect(always).toHaveBeenCalledTimes(3);

    const badKey = jest.fn().mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: { message: 'API key not valid.' } }) });
    await expect(generateJson({ prompt: 'x', schema: {}, env, fetchImpl: badKey, retryDelaysMs: [0, 0] })).rejects.toMatchObject({ status: 400 });
    expect(badKey).toHaveBeenCalledTimes(1);
  });

  it('maps rate limits and bad output to typed errors', async () => {
    await expect(generateJson({ prompt: 'x', schema: {}, env, fetchImpl: reply({}, false, 429), retryDelaysMs: [0, 0] })).rejects.toMatchObject({
      code: 'rate_limited',
    });
    await expect(
      generateJson({ prompt: 'x', schema: {}, env, fetchImpl: reply({ candidates: [{ content: { parts: [{ text: 'nope' }] } }] }) })
    ).rejects.toMatchObject({ code: 'bad_json' });
  });
});

describe('electives and the seminar', () => {
  const codes = (route) => route.terms.flatMap((t) => t.courses.map((c) => c.code));

  it('plans nothing extra when the elective count is unknown', () => {
    const path = pathFor({ semester: 5 });
    expect(codes(path.routes[0]).some((code) => /^Elective|^Seminar/.test(code))).toBe(false);
    expect(path.assumptions.join(' ')).toMatch(/Electives and the seminar are not planned/);
  });

  it('adds four electives and the seminar as placeholders on every route, and still passes the plan rules', () => {
    const path = pathFor({ semester: 5, electivesTaken: 0 });
    path.routes.forEach((route) => {
      const extras = route.terms.flatMap((t) => t.courses.filter((c) => c.isPlaceholder));
      expect(extras.map((c) => c.code).sort()).toEqual(['Elective 1', 'Elective 2', 'Elective 3', 'Elective 4', 'Seminar']);
      expect(extras.filter((c) => /Elective/.test(c.code)).every((c) => c.creditHours === 4)).toBe(true);
      expect(extras.find((c) => c.code === 'Seminar').creditHours).toBe(2);
      expect(route.rulesCheck).toEqual({ passed: true, errors: [] });
    });
  });

  it('puts the seminar in a Spring semester', () => {
    const path = pathFor({ semester: 5, electivesTaken: 0 });
    path.routes.forEach((route) => {
      const term = route.terms.find((t) => t.courses.some((c) => c.code === 'Seminar'));
      expect(term.season).toBe('Spring');
    });
  });

  it('subtracts the electives the student already has', () => {
    const three = pathFor({ semester: 5, electivesTaken: 3 });
    expect(codes(three.routes[0]).filter((code) => /^Elective/.test(code))).toEqual(['Elective 4']);
    const four = pathFor({ semester: 5, electivesTaken: 4 });
    expect(codes(four.routes[0]).filter((code) => /^Elective/.test(code))).toEqual([]);
    expect(codes(four.routes[0])).toContain('Seminar');
  });

  it('never makes a route finish earlier, and leaves the counts taken from the record alone', () => {
    const without = pathFor({ semester: 5 });
    const withExtras = pathFor({ semester: 5, electivesTaken: 0 });
    withExtras.routes.forEach((route, index) => expect(route.finishIndex).toBeGreaterThanOrEqual(without.routes[index].finishIndex));
    expect(withExtras.summary.remainingCourses).toBe(without.summary.remainingCourses);
    expect(withExtras.assumptions.join(' ')).toMatch(/Four electives and the seminar/);
  });
});

describe('the GPA needed for the thesis', () => {
  it('does not move the thesis for a student at or under 3.70', () => {
    const path = pathFor({ semester: 7, gpa: 3.5, gradedHours: 150 });
    const fastest = path.routes.find((r) => r.id === 'fastest');
    expect(fastest.gpaDelayed).toBe(false);
    expect(fastest.gpaUnreachable).toBe(false);
  });

  it('waits for the GPA when that gets the student there later, and says so', () => {
    const ok = pathFor({ semester: 7, gpa: 3.9, gradedHours: 150 });
    const late = pathFor({ semester: 7, gpa: 4.1, gradedHours: 150 });
    const fastestOk = ok.routes.find((r) => r.id === 'fastest');
    const fastestLate = late.routes.find((r) => r.id === 'fastest');
    expect(fastestLate.gpaDelayed).toBe(true);
    expect(fastestLate.finishIndex).toBeGreaterThan(fastestOk.finishIndex);
    expect(fastestLate.thesisGpa).toBeLessThanOrEqual(GRADUATION_GPA);
    expect(late.insights.join(' ')).toMatch(/assuming a B/i);
  });

  it('keeps the thesis in the plan with a warning when no planned course can lift the GPA enough', () => {
    const path = pathFor({ semester: 7, gpa: 4.6, gradedHours: 150 });
    const fastest = path.routes.find((r) => r.id === 'fastest');
    expect(fastest.hasThesis).toBe(true);
    expect(fastest.gpaUnreachable).toBe(true);
    expect(path.insights.join(' ')).toMatch(/Even with a B in every course/);
  });

  it('states the assumed B in the assumptions', () => {
    expect(pathFor({ semester: 5 }).assumptions.join(' ')).toMatch(/earn a B \(2\.0\)/);
  });
});

describe('courses beside the thesis', () => {
  const path = pathFor({ semester: 7, electivesTaken: 0 });
  const route = path.routes.find((r) => r.id === 'thesisAlongside');
  const fastest = path.routes.find((r) => r.id === 'fastest');

  it('is a conditional route that finishes strictly earlier than the fastest one', () => {
    expect(route).toBeTruthy();
    expect(route.conditional).toBe(true);
    expect(route.condition.kind).toBe('thesis');
    expect(route.condition.text).toMatch(/delayed students/);
    expect(route.condition.text).toMatch(/approval/);
    expect(route.finishIndex).toBeLessThan(fastest.finishIndex);
    expect(path.recommendedRouteId).not.toBe('thesisAlongside');
  });

  it('takes at most 2 core courses and a German or humanity course beside the thesis, within 34 hours', () => {
    const term = route.terms.find((t) => t.isThesis);
    const beside = term.courses.filter((c) => c.besideThesis);
    expect(beside.length).toBeGreaterThan(0);
    const type = (code) => COURSES.find((c) => c.code === code)?.courseType;
    const humanities = beside.filter((c) => type(c.code) === 'Huma' || c.code === 'MNGT 601');
    expect(beside.length - humanities.length).toBeLessThanOrEqual(2);
    expect(humanities.length).toBeLessThanOrEqual(2);
    expect(term.hours).toBeLessThanOrEqual(34);
  });

  it('prices every course beside the thesis as extra hours', () => {
    expect(route.besideThesis.extraHours).toBe(route.terms.find((t) => t.isThesis).courses.filter((c) => c.besideThesis).reduce((s, c) => s + c.creditHours, 0));
    expect(route.besideThesis.feeLE).toBe(route.besideThesis.extraHours * 5300);
    expect(route.rulesCheck).toEqual({ passed: true, errors: [] });
  });

  it('is not offered on probation, where extra hours are not allowed', () => {
    const probation = pathFor({ semester: 7, electivesTaken: 0, standing: 'Probation', gpa: 3.9 });
    expect(probation.routes.find((r) => r.id === 'thesisAlongside')).toBeUndefined();
  });

  it('keeps the plain routes free of courses beside the thesis', () => {
    path.routes
      .filter((r) => !r.id.startsWith('thesis'))
      .forEach((r) => expect(r.terms.find((t) => t.isThesis).courses).toHaveLength(1));
  });
});

describe('a repeated thesis', () => {
  it('shows a setback route that adds one more full-load semester and finishes later', () => {
    const path = pathFor({ semester: 7, electivesTaken: 0 });
    const repeat = path.routes.find((r) => r.id === 'thesisRepeat');
    const fastest = path.routes.find((r) => r.id === 'fastest');
    expect(repeat.conditional).toBe(true);
    expect(repeat.condition.kind).toBe('thesisRepeat');
    expect(repeat.finishIndex).toBeGreaterThan(fastest.finishIndex);
    const thesisTerms = repeat.terms.filter((t) => t.isThesis);
    expect(thesisTerms.map((t) => t.courses.map((c) => c.code))).toEqual([['Thesis'], ['Thesis (repeat)']]);
    expect(thesisTerms.every((t) => t.season !== 'Summer' && t.belowMinimum === false)).toBe(true);
    expect(path.recommendedRouteId).not.toBe('thesisRepeat');
  });

  it('is left out for students still far from the thesis', () => {
    const early = pathFor({ semester: 3, electivesTaken: 0 });
    expect(early.routes.find((r) => r.id === 'thesisRepeat')).toBeUndefined();
  });
});

describe('the thesis abroad', () => {
  it('mentions it, without moving any date, for a student who meets the conditions', () => {
    const path = pathFor({ semester: 7, gpa: 1.8, electivesTaken: 0 });
    expect(path.thesis.abroad.eligible).toBe(true);
    expect(path.insights.join(' ')).toMatch(/thesis abroad/);
  });

  it('says what is missing when the GPA is above 2.5', () => {
    const path = pathFor({ semester: 7, gpa: 3.0, electivesTaken: 0 });
    expect(path.thesis.abroad.eligible).toBe(false);
    expect(path.thesis.abroad.missing.join(' ')).toMatch(/2\.5/);
    expect(path.insights.join(' ')).not.toMatch(/thesis abroad/);
  });
});

describe('courses beside the thesis on the Summer route', () => {
  const path = pathFor({ semester: 6, electivesTaken: 0 });
  const summer = path.routes.find((r) => r.id === 'summer');
  const fastest = path.routes.find((r) => r.id === 'fastest');

  it('may take courses beside the thesis, as optional extra hours that finish it sooner', () => {
    expect(summer.besideThesis.courses.length).toBeGreaterThan(0);
    expect(summer.besideThesis.feeLE).toBe(summer.besideThesis.extraHours * 5300);
    expect(summer.finishIndex).toBeLessThan(fastest.finishIndex);
  });

  it('says they are optional and when the route finishes without them', () => {
    expect(summer.besideThesis.finishWithout).toBeTruthy();
    expect(summer.condition.text).toMatch(/optional/);
    expect(summer.condition.text).toContain(summer.besideThesis.finishWithout);
    expect(summer.condition.text).toMatch(/approval as a delayed student/);
  });

  it('only keeps them when they bring the finish forward', () => {
    expect(summer.besideThesis).toBeTruthy();
    const without = pathFor({ semester: 6, electivesTaken: 0, standing: 'Probation', gpa: 3.9 }).routes.find((r) => r.id === 'summer');
    expect(without.besideThesis).toBeUndefined();
    expect(summer.finishIndex).toBeLessThan(without.finishIndex);
    // Whatever the student, a route that has courses beside the thesis finishes sooner than its own plain version.
    [3, 4, 5, 6, 7].forEach((semester) => {
      const route = pathFor({ semester, electivesTaken: 0 }).routes.find((r) => r.id === 'summer');
      if (route.besideThesis) expect(route.besideThesis.finishWithout).not.toBe(route.expectedFinish);
    });
  });

  it('adds nothing beside the thesis for a student on probation', () => {
    const probation = pathFor({ semester: 6, electivesTaken: 0, standing: 'Probation', gpa: 3.9 });
    probation.routes.forEach((route) =>
      expect(route.terms.flatMap((t) => t.courses).some((c) => c.besideThesis)).toBe(false)
    );
  });

  it('lets Gemini quote the without-them date, but no other unknown date', () => {
    const fallback = buildFallbackAdvice(path);
    const answer = {
      headline: fallback.headline,
      routes: [{ id: 'summer', summary: `Finishes in ${summer.besideThesis.finishWithout} without them.`, tradeoff: 'Costs extra hours.' }],
      priorities: [],
      watchOuts: [],
    };
    const merged = mergeAdvice(path, fallback, answer);
    expect(merged.routes.find((r) => r.id === 'summer').summary).toContain(summer.besideThesis.finishWithout);
  });
});
