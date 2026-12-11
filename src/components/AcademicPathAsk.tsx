import React, { useId, useRef, useState } from 'react';
import { MessageCircleQuestion, Send } from 'lucide-react';
import AlertBanner from './ui/AlertBanner';
import Badge from './ui/Badge';
import Card from './ui/Card';
import CustomButton from './ui/CustomButton';
import { ApiError } from '../lib/api';
import { askAboutMyPath } from '../lib/academicPathService';
import type { AcademicPathAnswer, AcademicPathRoute } from '../lib/types';

const QUESTION_MAX = 300;

/** Starting points, so a student who does not know what to ask still sees what is possible. */
const SUGGESTIONS = [
  'What happens if I fail a course next semester?',
  'Is the Summer route worth it for me?',
  'Which course should I worry about most, and why?',
];

const STATUS_TEXT: Record<Exclude<AcademicPathAnswer['status'], 'ok' | 'cached' | 'clarify'>, string> = {
  disabled: 'The assistant needs Gemini, which is not set up on this server. Your routes above are still correct.',
  withheld:
    'The answer mentioned a course or date that is not in your plan, so it was not shown. Try asking in a different way.',
  unavailable: 'Gemini did not answer just now. Wait a moment and try again.',
};

interface AcademicPathAskProps {
  routes: AcademicPathRoute[];
  /** False when the server has no Gemini key: the box explains instead of offering a form. */
  aiEnabled: boolean;
  onOpenRoute: (routeId: string) => void;
}

/**
 * "Ask about your path": one question at a time, answered by Gemini from the
 * student's own computed path. The server withholds any answer that names a
 * course or date the plan does not contain.
 */
const AcademicPathAsk: React.FC<AcademicPathAskProps> = ({ routes, aiEnabled, onOpenRoute }) => {
  const fieldId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [question, setQuestion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [result, setResult] = useState<AcademicPathAnswer | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);

  const ask = async (text: string) => {
    const trimmed = text.trim();
    if (trimmed.length < 3) {
      setError('Type a question about your path, for example one of the suggestions below.');
      inputRef.current?.focus();
      return;
    }
    if (trimmed.length > QUESTION_MAX) {
      setError(`Keep the question under ${QUESTION_MAX} characters.`);
      inputRef.current?.focus();
      return;
    }
    setError(null);
    setRequestError(null);
    setIsAsking(true);
    try {
      setResult(await askAboutMyPath(trimmed));
    } catch (caught) {
      setResult(null);
      setRequestError(caught instanceof ApiError ? caught.message : 'Could not reach the assistant. Try again.');
    } finally {
      setIsAsking(false);
    }
  };

  const related = (result?.relatedRouteIds ?? [])
    .map((id) => routes.find((route) => route.id === id))
    .filter((route): route is AcademicPathRoute => Boolean(route));

  return (
    <section aria-labelledby="ask-heading" className="mb-6">
      <h2 id="ask-heading" className="flex items-center gap-2 text-body-lg font-semibold text-on-surface">
        <MessageCircleQuestion className="h-4 w-4 text-on-surface-variant" aria-hidden />
        Ask about your path
      </h2>
      <p className="mb-3 mt-1 text-caption text-on-surface-variant">
        Gemini answers from your own routes and record. It cannot change your plan, and an answer that names a course
        or date outside your plan is not shown.
      </p>

      <Card tone="raised" className="p-4">
        {!aiEnabled ? (
          <p className="mb-0 text-body text-on-surface-variant">{STATUS_TEXT.disabled}</p>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void ask(question);
            }}
            noValidate
          >
            <label
              htmlFor={fieldId}
              className="text-caption font-medium uppercase tracking-eyebrow text-on-surface-variant"
            >
              Your question
            </label>
            <textarea
              id={fieldId}
              ref={inputRef}
              rows={2}
              maxLength={QUESTION_MAX + 50}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                // Enter asks; Shift+Enter keeps a new line.
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void ask(question);
                }
              }}
              placeholder="e.g., What if I do not pass the makeup exam?"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${fieldId}-error` : `${fieldId}-hint`}
              className={`mt-1.5 w-full resize-y rounded-lg border bg-surface-container-lowest px-3 py-3 text-body text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary ${
                error ? 'border-error focus:border-error focus:ring-error' : 'border-outline'
              }`}
            />
            {error ? (
              <p id={`${fieldId}-error`} role="alert" className="mb-0 mt-1 text-caption text-error">
                {error}
              </p>
            ) : (
              <p id={`${fieldId}-hint`} className="mb-0 mt-1 text-caption text-on-surface-variant">
                {question.trim().length}/{QUESTION_MAX} characters. Press Enter to ask.
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <CustomButton type="submit" size="sm" isLoading={isAsking} icon={<Send className="h-4 w-4" aria-hidden />}>
                Ask
              </CustomButton>
              <span className="text-caption text-on-surface-variant">or try:</span>
              {SUGGESTIONS.map((suggestion) => (
                <CustomButton
                  key={suggestion}
                  variant="secondary"
                  size="sm"
                  disabled={isAsking}
                  onClick={() => {
                    setQuestion(suggestion);
                    void ask(suggestion);
                  }}
                  className="!h-auto min-h-9 !whitespace-normal py-1.5 text-left"
                >
                  {suggestion}
                </CustomButton>
              ))}
            </div>
          </form>
        )}

        <div aria-live="polite" className="empty:hidden">
          {requestError && (
            <div className="mt-4">
              <AlertBanner tone="error">{requestError}</AlertBanner>
            </div>
          )}

          {result && (result.status === 'ok' || result.status === 'cached') && result.answer && (
            <div className="mt-4 rounded-lg border border-outline-variant bg-surface-container-low p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="indigo" dot>
                  Answered by Gemini
                </Badge>
                <span className="text-caption text-on-surface-variant">“{result.question}”</span>
              </div>
              <p className="mb-0 mt-2 text-body text-on-surface">{result.answer}</p>
              {related.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-caption text-on-surface-variant">See it in your plan:</span>
                  {related.map((route) => (
                    <CustomButton key={route.id} variant="ghost" size="sm" onClick={() => onOpenRoute(route.id)}>
                      {route.label}
                    </CustomButton>
                  ))}
                </div>
              )}
            </div>
          )}

          {result?.status === 'clarify' && (result.options?.length ?? 0) > 0 && (
            <div className="mt-4 rounded-lg border border-outline-variant bg-surface-container-low p-4">
              <p className="mb-0 text-body font-medium text-on-surface">Which course do you mean?</p>
              <p className="mb-0 mt-1 text-caption text-on-surface-variant">
                “{result.question}” could mean more than one of your courses.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {result.options?.map((option) => (
                  <CustomButton
                    key={option.code}
                    variant="secondary"
                    size="sm"
                    disabled={isAsking}
                    className="!h-auto min-h-9 !whitespace-normal py-1.5 text-left"
                    onClick={() => {
                      // The code makes the question unambiguous; the name keeps it readable.
                      const clarified = `${result.question} (${option.code} ${option.name})`;
                      setQuestion(clarified);
                      void ask(clarified);
                    }}
                  >
                    {option.code} · {option.name}
                  </CustomButton>
                ))}
              </div>
            </div>
          )}

          {result && result.status !== 'ok' && result.status !== 'cached' && result.status !== 'clarify' && (
            <div className="mt-4">
              <AlertBanner tone={result.status === 'withheld' ? 'neutral' : 'info'}>{STATUS_TEXT[result.status]}</AlertBanner>
            </div>
          )}
        </div>
      </Card>
    </section>
  );
};

export default AcademicPathAsk;
