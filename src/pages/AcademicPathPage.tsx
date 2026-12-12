import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, ChevronDown, ChevronUp, Flag, RefreshCw, Sparkles, TriangleAlert } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import AlertBanner from '../components/ui/AlertBanner';
import Badge from '../components/ui/Badge';
import Card from '../components/ui/Card';
import CustomButton from '../components/ui/CustomButton';
import FilterTabs from '../components/FilterTabs';
import AcademicPathAsk from '../components/AcademicPathAsk';
import EmptyState from '../components/ui/EmptyState';
import { ApiError } from '../lib/api';
import { fetchMyAcademicPath } from '../lib/academicPathService';
import { gapToFastest, plural } from '../lib/academicPathDisplay';
import type { AcademicPathResponse, AcademicPathRoute } from '../lib/types';

/** How many semesters a plan shows before "Show all". */
const VISIBLE_TERMS = 4;

/** "6 semesters + 2 Summer rounds": a Summer round is not a semester, so they are counted apart. */
const spanText = (route: { semesterCount: number; summerRoundCount: number }) =>
  `${plural(route.semesterCount, 'semester')}${
    route.summerRoundCount ? ` + ${plural(route.summerRoundCount, 'Summer round')}` : ''
  }`;

/** Says who wrote a piece of text: Gemini, or the computed fallback built from the same numbers. */
const ExplanationLabel: React.FC<{ usesGemini: boolean }> = ({ usesGemini }) => (
  <Badge tone={usesGemini ? 'indigo' : 'neutral'} dot>
    {usesGemini ? 'Explained by Gemini' : 'Explained from your record'}
  </Badge>
);

/** The first few sentences of a long text, with a button for the rest. */
const ShortText: React.FC<{ text: string; sentences?: number; className?: string }> = ({
  text,
  sentences = 2,
  className = '',
}) => {
  const [expanded, setExpanded] = useState(false);
  const parts = text.split(/(?<=[.!?])\s+/);
  const isLong = parts.length > sentences;
  const shown = expanded || !isLong ? text : parts.slice(0, sentences).join(' ');
  return (
    <div>
      <p className={`mb-0 ${className}`}>{shown}</p>
      {isLong && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 min-h-11 rounded-md text-caption font-semibold text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
};

/** A grey block that stands where content will be. It only pulses when motion is welcome. */
const Bone: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`rounded-md bg-surface-container-high motion-safe:animate-pulse ${className}`} aria-hidden />
);

/** The page's own layout, empty, while the routes are being worked out. */
const PathSkeleton: React.FC = () => (
  <div role="status" aria-live="polite">
    <span className="sr-only">Working out your routes to graduation...</span>
    <Card tone="raised" className="mb-5 p-4">
      <Bone className="h-5 w-40" />
      <Bone className="mt-3 h-5 w-full max-w-2xl" />
      <Bone className="mt-2 h-5 w-full max-w-xl" />
      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-outline-variant pt-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((item) => (
          <div key={item}>
            <Bone className="h-4 w-24" />
            <Bone className="mt-2 h-5 w-16" />
          </div>
        ))}
      </div>
    </Card>
    <Bone className="mb-3 h-6 w-32" />
    <div className="grid gap-3 md:grid-cols-3">
      {[0, 1, 2].map((item) => (
        <div key={item} className="rounded-lg border border-outline-variant bg-surface-container-low p-4">
          <Bone className="h-5 w-32" />
          <Bone className="mt-4 h-4 w-14" />
          <Bone className="mt-2 h-7 w-36" />
          <Bone className="mt-4 h-4 w-full" />
        </div>
      ))}
    </div>
  </div>
);

/** Hours taken against the limit; the thin line marks 60% of a full load. */
const HoursBar: React.FC<{ hours: number; limit: number; minimum: number | null; isLow: boolean }> = ({
  hours,
  limit,
  minimum,
  isLow,
}) => {
  const width = Math.min(100, Math.round((hours / limit) * 100));
  const mark = minimum === null ? null : Math.min(100, Math.round((minimum / limit) * 100));
  return (
    <div
      className="relative mt-2 h-2 rounded-full bg-surface-container-high"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={limit}
      aria-valuenow={hours}
      aria-label={`${hours} of ${limit} credit hours`}
    >
      <div className={`h-full rounded-full ${isLow ? 'bg-warning' : 'bg-primary'}`} style={{ width: `${width}%` }} />
      {mark !== null && (
        <span className="absolute -top-0.5 h-3 w-px bg-on-surface-variant" style={{ left: `${mark}%` }} aria-hidden />
      )}
    </div>
  );
};

interface RouteCardProps {
  route: AcademicPathRoute;
  isSelected: boolean;
  isRecommended: boolean;
  /** The Fastest route's finish, for the gap line. Null on the Fastest card itself. */
  fastestFinish: string | null;
  onSelect: () => void;
}

/**
 * One route in the route list: its name, its finish month and how it compares
 * with the Fastest route. A route that depends on something outside the
 * student's control shows its condition and, when there is one, a best case.
 * The details (semesters, peak hours) live in the plan beside the list.
 */
const RouteCard: React.FC<RouteCardProps> = ({ route, isSelected, isRecommended, fastestFinish, onSelect }) => {
  const gap = fastestFinish ? gapToFastest(route.expectedFinish, fastestFinish) : null;
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onSelect}
      className={`flex min-h-11 w-full flex-col rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        isSelected
          ? 'border-primary bg-primary-container text-on-primary-container'
          : 'border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container'
      }`}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="text-body font-semibold">{route.label}</span>
        {isRecommended && (
          <Badge tone="emerald" dot>
            Recommended
          </Badge>
        )}
      </span>
      <span className="mt-1 flex flex-wrap items-baseline gap-x-2">
        <span className="text-body-lg font-bold tabular-nums">{route.expectedFinish ?? 'Not reachable'}</span>
        {gap && <span className="text-caption opacity-80">{gap}</span>}
      </span>
      {route.bestCase && (
        <span className="block text-caption opacity-80">
          Best case: <span className="font-semibold tabular-nums">{route.bestCase.expectedFinish}</span>
        </span>
      )}
      {route.condition && (
        <Badge tone="amber" dot className="mt-2 max-w-full !whitespace-normal leading-snug">
          {route.condition.badge}
        </Badge>
      )}
    </button>
  );
};

/**
 * AI Academic Path: three routes to graduation for a student.
 *
 * The routes, dates and course order come from the academic rules on the
 * server. Gemini, when configured, only words the explanations, so nothing on
 * this page can suggest a course placement the rules would refuse.
 */
const AcademicPathPage: React.FC = () => {
  const [data, setData] = useState<AcademicPathResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Which Summer plan is shown: the likely one, or the best case that needs enough registrations. */
  const [summerPlan, setSummerPlan] = useState<'likely' | 'best'>('likely');
  const [showAllWarnings, setShowAllWarnings] = useState(false);
  /** A plan opens on its first few semesters; the rest is one button away. */
  const [showAllTerms, setShowAllTerms] = useState(false);
  const detailRef = useRef<HTMLElement | null>(null);
  const [scrollTick, setScrollTick] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);
    try {
      const response = await fetchMyAcademicPath(refresh);
      setData(response);
      setSelectedId((current) =>
        current && response.routes.some((route) => route.id === current)
          ? current
          : response.recommendedRouteId ?? response.routes[0]?.id ?? null
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load your academic path.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // After a route is chosen the plan swaps in place. The page only scrolls when the plan's top is out of
  // view: on a phone (the list sits above the plan), from "Ask about your path" below it, or after reading
  // far down a long plan. Picking routes side by side on a wide screen never moves the page.
  useEffect(() => {
    const plan = detailRef.current;
    if (scrollTick === 0 || !plan) return;
    const top = plan.getBoundingClientRect().top;
    if (top >= 0 && top < window.innerHeight * 0.6) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    plan.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }, [scrollTick]);

  const choose = (routeId: string) => {
    setSelectedId(routeId);
    setSummerPlan('likely');
    setShowAllTerms(false);
    setScrollTick((tick) => tick + 1);
  };

  const selected: AcademicPathRoute | undefined = useMemo(
    () => data?.routes.find((route) => route.id === selectedId),
    [data, selectedId]
  );
  /** "Take these first" rank by course code, so the plan can mark those courses (#4). */
  const priorityRank = useMemo(
    () => new Map((data?.priorities ?? []).map((priority, index) => [priority.code, index + 1])),
    [data]
  );
  const adviceFor = (routeId: string) => data?.advice.routes.find((entry) => entry.id === routeId);
  const whyFor = (code: string) => data?.advice.priorities.find((entry) => entry.code === code)?.why;

  if (isLoading) {
    return (
      <>
        <PageHeader title="AI Academic Path" description="Routes to graduation based on your academic record." />
        <PathSkeleton />
      </>
    );
  }

  const usesGemini = data?.ai.status === 'ok' || data?.ai.status === 'cached';
  const fastestFinish = data?.routes.find((route) => route.id === 'fastest')?.expectedFinish ?? null;
  const calculatedAt = data
    ? new Date(data.generatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : '';

  /** The open route's plan. It always sits in the same place, beside (or, on a phone, under) the route list. */
  const shownPlan = selected ? (summerPlan === 'best' && selected.bestCase ? selected.bestCase : selected) : null;
  const detail = selected && shownPlan && (
    <section
      ref={detailRef}
      aria-labelledby="selected-heading"
      aria-live="polite"
      className="scroll-mt-4 border-t border-outline-variant pt-5 lg:border-t-0 lg:pt-0"
    >
      {/* Stays at the top while this plan is on screen, so you always know which route you are reading.
          The page area is padded p-4 / md:p-6 / lg:p-8 and a sticky element respects that padding, so the
          negative top offset cancels it and the bar sits flush under the top bar. */}
      <div className="sticky -top-4 z-sticky flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-outline-variant bg-surface py-2 md:-top-6 lg:-top-8">
        <div className="min-w-0">
          <h2 id="selected-heading" className="text-body-lg font-semibold text-on-surface">
            {selected.label}
            <span className="ml-3 text-body font-normal tabular-nums text-on-surface-variant">
              {shownPlan.expectedFinish ? `finishes ${shownPlan.expectedFinish}` : 'cannot finish'}
            </span>
          </h2>
          {shownPlan.expectedFinish && (
            <p className="mb-0 text-caption tabular-nums text-on-surface-variant">
              {spanText(shownPlan)} · most hours in one semester: {shownPlan.peakHours}
            </p>
          )}
        </div>
        {/* On a wide screen the route list stays beside the plan, so this link is only for phones. */}
        <button
          type="button"
          onClick={() => {
            const heading = document.getElementById('routes-heading');
            heading?.scrollIntoView({ block: 'start' });
            heading?.focus();
          }}
          className="min-h-11 rounded-md text-caption font-semibold text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:hidden"
        >
          Choose another route
        </button>
      </div>

      <div key={`${selected.id}-${summerPlan}`} className="motion-fade">
      <div className="mt-3 grid gap-4">
        <div className="space-y-1">
          <ExplanationLabel usesGemini={usesGemini} />
          <ShortText key={selected.id} text={adviceFor(selected.id)?.summary ?? ''} className="text-body text-on-surface" />
          <p className="mb-0 text-caption text-on-surface-variant">
            <span className="font-medium">Trade-off: </span>
            {adviceFor(selected.id)?.tradeoff}
          </p>
        </div>

        {selected.condition && (
          <AlertBanner tone="info" title={selected.condition.title}>
            {selected.condition.text}
          </AlertBanner>
        )}
      </div>

      {selected.bestCase && (
        <div className="mt-4">
          <FilterTabs
            label="Choose a Summer plan"
            value={summerPlan}
            onChange={(value) => {
              setSummerPlan(value as 'likely' | 'best');
              setShowAllTerms(false);
            }}
            tabs={[
              { value: 'likely', label: `Likely: ${selected.expectedFinish ?? 'not reachable'}` },
              { value: 'best', label: `Best case: ${selected.bestCase.expectedFinish}` },
            ]}
          />
          {summerPlan === 'best' && (
            <p className="mb-0 mt-2 text-caption text-on-surface-variant">
              Adds {selected.bestCase.demandCourses.join(', ')} in the other Summer round. The university only opens a
              course there if enough students register for it.
            </p>
          )}
        </div>
      )}

      {shownPlan.unplaced.length > 0 && (
        <div className="mt-3">
          <AlertBanner tone="error" title="This route cannot finish">
            Not placed within the planning horizon: {shownPlan.unplaced.map((course) => course.code).join(', ')}. Ask
            your Advisor about these courses.
          </AlertBanner>
        </div>
      )}

      <p className="mb-0 mt-4 text-caption text-on-surface-variant">
        Bar: hours against your limit · thin line: 60% of a full load · Priority: on your "Take these first" list.
      </p>

      <ol className="mt-3 grid gap-4 md:grid-cols-2">
        {(showAllTerms ? shownPlan.terms : shownPlan.terms.slice(0, VISIBLE_TERMS)).map((term) => (
          <li key={term.label}>
            <Card tone="raised" className="h-full p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-body font-semibold text-on-surface">{term.label}</h3>
                <span className="shrink-0 whitespace-nowrap text-caption tabular-nums text-on-surface-variant">
                  {term.isThesis
                    ? term.courses.some((course) => course.besideThesis)
                      ? `Full load + ${term.courses.filter((course) => course.besideThesis).reduce((sum, course) => sum + course.creditHours, 0)} extra hrs`
                      : 'Full load'
                    : `${term.hours} / ${term.limit} hrs`}
                </span>
              </div>
              {!term.isThesis && (
                <HoursBar hours={term.hours} limit={term.limit} minimum={term.minimumHours} isLow={term.belowMinimum} />
              )}
              {term.belowMinimum && (
                <p className="mb-0 mt-2">
                  <Badge tone="amber" dot>
                    Under 60% of a full load
                  </Badge>
                </p>
              )}
              <ul className="mt-3 space-y-2">
                {term.courses.map((course) => (
                  <li
                    key={course.id}
                    className={`text-body ${
                      course.isThesis ? 'rounded-md bg-primary-container px-2 py-2 text-on-primary-container' : ''
                    } ${
                      priorityRank.has(course.code) ? 'border-l-2 border-primary pl-2' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="font-medium text-on-surface">{course.code}</span>
                        <span className="block truncate text-caption text-on-surface-variant">{course.name}</span>
                      </span>
                      {/* Short badges stay beside the hours; the long ones get their own line below. */}
                      <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        {priorityRank.has(course.code) && (
                          <Badge tone="indigo">Priority {priorityRank.get(course.code)}</Badge>
                        )}
                        {course.isRetake && (
                          <Badge tone="rose" dot>
                            Retake
                          </Badge>
                        )}
                        {course.isPlaceholder && <Badge tone="neutral">You choose</Badge>}
                        {!course.isThesis && (
                          <span className="text-caption tabular-nums text-on-surface-variant">{course.creditHours} hrs</span>
                        )}
                      </span>
                    </div>
                    {(course.isThesis || course.summerDemand || course.besideThesis || course.needsApproval) && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {course.isThesis && <Badge tone="indigo">Winter or Spring only</Badge>}
                        {course.summerDemand && (
                          <Badge tone="amber" dot className="!whitespace-normal">
                            Needs enough registrations
                          </Badge>
                        )}
                        {course.besideThesis && (
                          <Badge tone="amber" dot className="!whitespace-normal">
                            Extra hours
                          </Badge>
                        )}
                        {course.needsApproval && (
                          <Badge tone="amber" dot className="!whitespace-normal">
                            Needs Advisor approval
                          </Badge>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          </li>
        ))}
      </ol>

      {shownPlan.terms.length > VISIBLE_TERMS && (
        <div className="mt-4 flex justify-center">
          <CustomButton
            variant="secondary"
            size="sm"
            aria-expanded={showAllTerms}
            icon={showAllTerms ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
            onClick={() => setShowAllTerms((value) => !value)}
          >
            {showAllTerms
              ? 'Show fewer semesters'
              : `Show all ${shownPlan.terms.length} (${shownPlan.terms.length - VISIBLE_TERMS} more)`}
          </CustomButton>
        </div>
      )}
      </div>
    </section>
  );

  return (
    <>
      <PageHeader
        title="AI Academic Path"
        description="Compare routes to graduation, see which courses to take first and when you could finish."
        meta={
          data && !data.complete ? (
            <div className="flex flex-col items-start gap-1 sm:items-end">
              <CustomButton
                variant="secondary"
                size="sm"
                icon={<RefreshCw className="h-4 w-4" aria-hidden />}
                isLoading={isRefreshing}
                onClick={() => void load(true)}
              >
                {data.ai.status === 'disabled' ? 'Recalculate' : 'Rewrite explanation'}
              </CustomButton>
              <p className="mb-0 text-caption text-on-surface-variant">
                Calculated {calculatedAt}
                {data.ai.status === 'disabled' ? '' : ' · same dates, new wording'}
              </p>
            </div>
          ) : undefined
        }
      />

      {error && (
        <div className="mb-4">
          <AlertBanner tone="error" title="Could not load your academic path">
            {error}{' '}
            <button type="button" className="font-semibold underline" onClick={() => void load()}>
              Try again
            </button>
          </AlertBanner>
        </div>
      )}

      {!error && data?.complete && (
        <EmptyState
          icon={<CalendarCheck className="h-5 w-5" aria-hidden />}
          title="No required courses left to plan"
          description="Every course your major requires is either passed or in progress this term, so there is no route to compare."
        />
      )}

      {data && !data.complete && (
        <>
          <Card tone="raised" className="mb-5 p-4">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8">
              <div className="flex items-start gap-3">
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                <div className="min-w-0 flex-1 space-y-2">
                  <ExplanationLabel usesGemini={usesGemini} />
                  <ShortText text={data.advice.headline} className="text-body-lg font-medium text-on-surface" />
                </div>
              </div>

              <div className="border-t border-outline-variant pt-4 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                <p className="mb-2 text-caption font-medium text-on-surface-variant">From your record</p>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
                  {[
                    ['Remaining courses', String(data.summary.remainingCourses)],
                    ['Remaining credit hours', String(data.summary.remainingHours)],
                    ['GPA (lower is better)', data.summary.gpa === null ? 'Not graded yet' : data.summary.gpa.toFixed(2)],
                    ['Standing', data.summary.academicStanding],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-caption text-on-surface-variant">{label}</dt>
                      <dd className="text-body font-semibold text-on-surface">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </Card>

          {data.advice.watchOuts.length > 0 && (
            <div className="mb-5 rounded-lg border border-warning bg-warning-container px-4 py-3 text-on-warning-container">
              <p className="mb-0 flex items-center gap-2 text-body font-semibold">
                <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
                Things to watch
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-6 text-body">
                {(showAllWarnings ? data.advice.watchOuts : data.advice.watchOuts.slice(0, 2)).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
              {data.advice.watchOuts.length > 2 && (
                <button
                  type="button"
                  aria-expanded={showAllWarnings}
                  onClick={() => setShowAllWarnings((value) => !value)}
                  className="mt-1 min-h-11 rounded-md text-caption font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {showAllWarnings ? 'Show fewer' : `Show ${data.advice.watchOuts.length - 2} more`}
                </button>
              )}
            </div>
          )}

          {/* Route list on the left, the chosen plan on the right. Choosing a route swaps the plan in place,
              so the page does not jump; on a phone the list sits above the plan. */}
          <div className="mb-6 grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)]">
            <div className="space-y-5 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-8rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
              {[
                {
                  id: 'routes-heading',
                  title: 'Your routes',
                  note: 'From your record: course seasons, prerequisites and your hour allowance.',
                  routes: data.routes.filter((route) => !route.conditional),
                },
                {
                  id: 'if-heading',
                  title: 'If things go your way',
                  note: 'Only if something outside your control happens. Do not plan around these yet.',
                  routes: data.routes.filter((route) => route.conditional && route.id !== 'thesisRepeat'),
                },
                {
                  id: 'setback-heading',
                  title: 'If something goes wrong',
                  note: 'What a failed bachelor thesis would cost.',
                  routes: data.routes.filter((route) => route.id === 'thesisRepeat'),
                },
              ]
                .filter((group) => group.routes.length > 0)
                .map((group) => (
                  <section key={group.id} aria-labelledby={group.id}>
                    <h2
                      id={group.id}
                      tabIndex={-1}
                      className="rounded-md text-body font-semibold text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {group.title}
                    </h2>
                    <p className="mb-2 mt-0.5 text-caption text-on-surface-variant">{group.note}</p>
                    <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1" role="group" aria-labelledby={group.id}>
                      {group.routes.map((route) => (
                        <RouteCard
                          key={route.id}
                          route={route}
                          isSelected={route.id === selectedId}
                          isRecommended={route.id === data.recommendedRouteId}
                          fastestFinish={route.id === 'fastest' ? null : fastestFinish}
                          onSelect={() => choose(route.id)}
                        />
                      ))}
                    </div>
                  </section>
                ))}
            </div>
            <div className="min-w-0">{detail}</div>
          </div>

          {data.priorities.length > 0 && (
            <section aria-labelledby="priorities-heading" className="mb-6">
              <h2 id="priorities-heading" className="flex items-center gap-2 text-body-lg font-semibold text-on-surface">
                <Flag className="h-4 w-4 text-on-surface-variant" aria-hidden />
                Take these first
              </h2>
              <div className="mb-3 mt-1 flex flex-wrap items-center gap-2 text-caption text-on-surface-variant">
                <span>The order comes from your record. The reasons are:</span>
                <ExplanationLabel usesGemini={usesGemini} />
              </div>
              <div className="grid gap-px overflow-hidden rounded-lg border border-outline-variant bg-outline-variant lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
                {data.priorities.map((priority, index) => (
                  <div key={priority.id} className="flex items-start gap-3 bg-surface-container-low p-4">
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-container text-caption font-bold text-on-primary-container"
                      aria-hidden
                    >
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="mb-0 text-body font-semibold text-on-surface">
                        {priority.code} <span className="font-normal text-on-surface-variant">· {priority.name}</span>
                        {priority.isRetake && (
                          <Badge tone="rose" dot className="ml-2">
                            Retake
                          </Badge>
                        )}
                      </p>
                      <p className="mb-0 mt-1 text-body text-on-surface">
                        {whyFor(priority.code) ?? priority.reasons.join(' ')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {data.routes.length > 0 && (
            <AcademicPathAsk routes={data.routes} aiEnabled={data.ai.status !== 'disabled'} onOpenRoute={choose} />
          )}

          <section aria-label="How these dates are worked out" className="mb-4">
            <details className="group rounded-lg border border-outline-variant bg-surface-container-low px-4">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md py-2 text-body font-semibold text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
                How these dates are worked out
                <ChevronDown
                  className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
                  aria-hidden
                />
              </summary>
              <ul className="list-disc space-y-1 pb-3 pl-5 text-caption text-on-surface-variant">
                {data.assumptions.map((assumption) => (
                  <li key={assumption}>{assumption}</li>
                ))}
                <li>
                  This is guidance, not an approved plan. Your Advisor and the Coordinator decide your graduation
                  plan.
                </li>
              </ul>
            </details>
          </section>
        </>
      )}
    </>
  );
};

export default AcademicPathPage;
