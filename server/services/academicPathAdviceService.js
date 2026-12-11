const crypto = require('crypto');
const { z } = require('zod');
const { GeminiError, generateJson, isConfigured, modelName } = require('./geminiClient');

/**
 * Turns the deterministic routes into advice a student can read.
 *
 * The fallback text below is always built first, from the numbers alone, so
 * the page is complete even when Gemini is off, slow or wrong. Gemini's answer
 * is then merged over it, field by field, only where it passes validation and
 * only for courses and routes that really exist in the data we sent. It cannot
 * add a course, move one, or change a date.
 */

const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const cache = new Map();

// The headline restates every insight, so it is allowed to run longer than the rest.
const TEXT_LIMIT = 600;
const HEADLINE_LIMIT = 1200;
const text = (max = TEXT_LIMIT) => z.string().trim().min(1).max(max);

const geminiAnswerSchema = z.object({
  headline: text(HEADLINE_LIMIT),
  routes: z.array(z.object({ id: z.string(), summary: text(), tradeoff: text() })).max(12),
  priorities: z.array(z.object({ code: z.string(), why: text() })).max(10),
  watchOuts: z.array(text()).max(5),
});

/** The responseSchema Gemini is asked to follow (its own, upper-case dialect). */
const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    headline: { type: 'STRING' },
    routes: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { id: { type: 'STRING' }, summary: { type: 'STRING' }, tradeoff: { type: 'STRING' } },
        required: ['id', 'summary', 'tradeoff'],
      },
    },
    priorities: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { code: { type: 'STRING' }, why: { type: 'STRING' } },
        required: ['code', 'why'],
      },
    },
    watchOuts: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['headline', 'routes', 'priorities', 'watchOuts'],
};

/** "6 semesters and 2 Summer rounds": Summer rounds are not semesters, so they are counted apart. */
const span = (route) =>
  `${plural(route.semesterCount, 'semester')}${route.summerRoundCount ? ` and ${plural(route.summerRoundCount, 'Summer round')}` : ''}`;

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** What the student sees when Gemini is unavailable: facts only, no flourish. */
const buildFallbackAdvice = (path) => {
  if (path.complete) {
    return {
      headline: 'You have no required courses left to plan. Your remaining work is whatever you are taking this semester.',
      routes: [],
      priorities: [],
      watchOuts: [],
    };
  }

  const recommended = path.routes.find((route) => route.id === path.recommendedRouteId);
  const unreachable = path.routes.filter((route) => route.finishIndex === null);
  const { summary } = path;

  const headline = recommended
    ? `The ${recommended.label.toLowerCase()} gets you to ${recommended.expectedFinish} in ${span(recommended)}, with at most ${recommended.peakHours} credit hours in one semester.`
    : 'No route reaches graduation within the planning horizon. Consult your academic department.';

  const routes = path.routes.map((route) => ({
    id: route.id,
    summary:
      route.finishIndex === null
        ? 'This route cannot finish every required course within the planning horizon.'
        : `Finishes in ${route.expectedFinish} after ${span(route)}, with at most ${route.peakHours} credit hours in one semester.${route.bestCase ? ` Best case: ${route.bestCase.expectedFinish} if enough students register for ${route.bestCase.demandCourses.join(', ')}.` : ''}${route.condition ? ` ${route.condition.short}` : ''}`,
    tradeoff: route.description,
  }));

  const priorities = path.priorities.map((priority) => ({
    code: priority.code,
    why: priority.reasons.join(' '),
  }));

  const watchOuts = [...(path.insights ?? [])];
  if (summary.isProbation) {
    watchOuts.push(
      'You are on probation: your credit-hour allowance is reduced by 25% and cannot be raised. You have two semesters to bring your cumulative GPA to 3.70 or better, otherwise you may be advised to change programme or be excluded.'
    );
  }
  if (summary.retakes > 0) {
    watchOuts.push(`You have ${plural(summary.retakes, 'failed course')} to retake. Place them first.`);
  }
  if (unreachable.length) {
    watchOuts.push('At least one route cannot finish in time. Consult your academic department about the courses left over.');
  }

  return { headline, routes, priorities, watchOuts };
};

/** The compact, anonymous view of the path that Gemini reasons over. */
const promptPayload = (path) => ({
  student: {
    major: path.summary.major,
    currentSemester: path.summary.currentSemester,
    academicStanding: path.summary.academicStanding,
    gpa: path.summary.gpa,
    onProbation: path.summary.isProbation,
    remainingCourses: path.summary.remainingCourses,
    remainingHours: path.summary.remainingHours,
    retakes: path.summary.retakes,
  },
  recommendedRouteId: path.recommendedRouteId,
  insights: path.insights ?? [],
  routes: path.routes.map((route) => ({
    id: route.id,
    label: route.label,
    expectedFinish: route.expectedFinish,
    condition: route.condition?.text ?? null,
    ...(route.bestCase
      ? {
          bestCase: {
            expectedFinish: route.bestCase.expectedFinish,
            coursesNeedingEnoughRegistrations: route.bestCase.demandCourses,
          },
        }
      : {}),
    semesters: route.semesterCount,
    summerRounds: route.summerRoundCount,
    peakHoursInATerm: route.peakHours,
    plan: route.terms.map((term) => ({
      term: term.label,
      hours: term.hours,
      courses: term.courses.map((course) => course.code),
    })),
  })),
  priorityCourses: path.priorities.map((priority) => ({
    code: priority.code,
    name: priority.name,
    facts: priority.reasons,
  })),
});

const buildPrompt = (path) =>
  [
    'You are an academic advising assistant for a university student.',
    'Below is a graduation analysis computed by the registrar system. It is correct and final.',
    'Explain it to the student. Do not change it.',
    '',
    'Rules:',
    '- Use only the course codes, route ids, dates and numbers in the data. Never invent a course, grade, date, rule or route.',
    '- Grades use the German scale: 0.7 is the best, 5.0 is a fail, and a higher GPA is worse.',
    '- Write one entry in "routes" for every route id, and one entry in "priorities" for every priority course.',
    '- "summary" is at most two sentences and 40 words: when the route finishes (and the best case, if it has one) and the first one or two courses they take (when a semester holds "Thesis", call it "the thesis semester" and never say they take Thesis first). Do not repeat the route\'s condition, hour limits, fees or rules; the page already shows them in a notice.',
    '- "tradeoff" says what the student gives up or risks on that route (one sentence).',
    '- Each "why" explains in one or two sentences why that course goes first, using only its facts.',
    `- "headline" is ONE sentence of at most 30 words recommending the route with id "${path.recommendedRouteId}" and why. Leave Summer and makeup possibilities out of it; they belong in the route summaries or in watchOuts.`,
    '- If "insights" is not empty, state each insight in plain words as a watchOut (not in the headline).',
    '- If a route has a bestCase, give its likely date (expectedFinish) and its best-case date, and name the coursesNeedingEnoughRegistrations. Never present the best case as certain.',
    '- A route with a non-null condition only works if that condition holds. State the condition briefly in its summary, and never recommend that route.',
    '- "watchOuts" lists at most three risks that are specific to THIS student, such as probation, a retake, or an insight above. Do not repeat general rules the page already explains (Summer fees and limits, courses offered once a year). Use an empty list if there are none.',
    '- "Elective 1" to "Elective 4" and "Seminar" are placeholders the student chooses later; "Thesis" is the full-load bachelor thesis semester. Treat them as courses to schedule, not as named courses.',
    '- Say "semester", never "term". A Summer round is a "Summer round", not a semester.',
    '- Address the student as "you". Plain, calm tone. No emoji, no markdown.',
    '',
    'Data:',
    JSON.stringify(promptPayload(path)),
  ].join('\n');

/**
 * Keeps only the parts of Gemini's answer that refer to things we really sent.
 * Anything else falls back to the computed text for that entry.
 */
// A course code is capital letters, then a number (CSEN 301, DMET 1001), with the odd trailing
// lower-case letter (CHEMp 102). Months such as "June 2028" and "the 2026" must not match.
const COURSE_CODE = /\b[A-Z]{2,6}[a-z]? \d{3,4}\b/g;
const MONTH_YEAR =
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/g;
const datesIn = (value) => String(value).match(MONTH_YEAR) ?? [];

const NON_COURSE_CODES = /^(?:LE|GUC) \d{3,4}$/;
const mergeAdvice = (path, fallback, answer) => {
  // Free text may only mention courses that are really in a route or priority.
  const known = new Set([
    ...path.routes.flatMap((route) => route.terms.flatMap((term) => term.courses.map((course) => course.code))),
    ...path.priorities.map((priority) => priority.code),
  ]);
  // A date may only be one the engine computed. A route's own summary may only
  // name that route's dates, so it cannot quote another route's finish as its own.
  const knownDates = new Set(
    path.routes
      .flatMap((route) => [route.expectedFinish, route.bestCase?.expectedFinish, route.besideThesis?.finishWithout])
      .filter(Boolean)
  );
  const mentionsOnlyKnown = (value, dates = knownDates) =>
    (String(value).match(COURSE_CODE) ?? []).filter((code) => !NON_COURSE_CODES.test(code)).every((code) => known.has(code)) &&
    datesIn(value).every((date) => dates.has(date));
  const safe = (value, alternative, dates) => (mentionsOnlyKnown(value, dates) ? value : alternative);
  const ownDates = (id) => {
    const route = path.routes.find((entry) => entry.id === id);
    return new Set(
      [route?.expectedFinish, route?.bestCase?.expectedFinish, route?.besideThesis?.finishWithout].filter(Boolean)
    );
  };

  const routeIds = new Set(path.routes.map((route) => route.id));
  const codes = new Set(path.priorities.map((priority) => priority.code));
  const byRoute = new Map(answer.routes.filter((entry) => routeIds.has(entry.id)).map((entry) => [entry.id, entry]));
  const byCode = new Map(answer.priorities.filter((entry) => codes.has(entry.code)).map((entry) => [entry.code, entry]));

  return {
    headline: safe(answer.headline, fallback.headline),
    routes: fallback.routes.map((entry) => ({
      id: entry.id,
      summary: safe(byRoute.get(entry.id)?.summary ?? entry.summary, entry.summary, ownDates(entry.id)),
      tradeoff: safe(byRoute.get(entry.id)?.tradeoff ?? entry.tradeoff, entry.tradeoff),
    })),
    priorities: fallback.priorities.map((entry) => ({
      code: entry.code,
      why: safe(byCode.get(entry.code)?.why ?? entry.why, entry.why),
    })),
    // Arrow wrapper on purpose: filter would pass the array index as `dates`.
    watchOuts: answer.watchOuts.filter((warning) => mentionsOnlyKnown(warning)).length
      ? answer.watchOuts.filter((warning) => mentionsOnlyKnown(warning))
      : fallback.watchOuts,
  };
};

const cacheKeyFor = (studentKey, path) =>
  `${studentKey}:${modelName()}:${crypto.createHash('sha256').update(JSON.stringify(promptPayload(path))).digest('hex')}`;

const remember = (key, value) => {
  if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
};

/**
 * Returns `{ advice, ai }`. `ai.status` is "ok", "cached", "disabled" (no key)
 * or "unavailable" (Gemini failed); only the first two carry Gemini's wording.
 * The student never sees an error for a Gemini failure, just the plain advice.
 */
const adviseOnPath = async ({ path, studentKey, generate = generateJson, force = false }) => {
  const fallback = buildFallbackAdvice(path);
  const model = modelName();

  if (path.complete || !path.routes.length) {
    return { advice: fallback, ai: { status: 'disabled', model: null, reason: 'Nothing to plan.' } };
  }
  if (!isConfigured()) {
    return { advice: fallback, ai: { status: 'disabled', model: null, reason: 'Gemini is not configured.' } };
  }

  const key = cacheKeyFor(studentKey, path);
  const hit = cache.get(key);
  if (!force && hit && hit.expiresAt > Date.now()) {
    return { advice: hit.value, ai: { status: 'cached', model } };
  }

  try {
    const raw = await generate({ prompt: buildPrompt(path), schema: GEMINI_RESPONSE_SCHEMA });
    const parsed = geminiAnswerSchema.safeParse(raw);
    if (!parsed.success) throw new GeminiError('Gemini answered in an unexpected shape.', { code: 'invalid_shape' });

    const advice = mergeAdvice(path, fallback, parsed.data);
    remember(key, advice);
    return { advice, ai: { status: 'ok', model } };
  } catch (error) {
    const code = error instanceof GeminiError ? error.code : 'unexpected';
    console.warn(`[academic-path] Gemini unavailable (${code}): ${error.message}; using computed advice.`);
    return { advice: fallback, ai: { status: 'unavailable', model, reason: code } };
  }
};

const clearAdviceCache = () => cache.clear();

module.exports = {
  GEMINI_RESPONSE_SCHEMA,
  COURSE_CODE,
  MONTH_YEAR,
  NON_COURSE_CODES,
  promptPayload,
  buildFallbackAdvice,
  buildPrompt,
  mergeAdvice,
  adviseOnPath,
  clearAdviceCache,
};
