import { apiFetch } from './api';
import type { AcademicPathAnswer, AcademicPathResponse } from './types';

/**
 * AI Academic Path. The server builds the routes from the academic rules and
 * asks Gemini only to explain them; `refresh` asks Gemini for a new wording
 * instead of reusing a recent one.
 */
export const fetchMyAcademicPath = (refresh = false): Promise<AcademicPathResponse> =>
  apiFetch<AcademicPathResponse>(`/api/academic-path/me${refresh ? '?refresh=1' : ''}`);

/** Asks Gemini one question about the student's own path; the server checks the answer against it. */
export const askAboutMyPath = (question: string): Promise<AcademicPathAnswer> =>
  apiFetch<AcademicPathAnswer>('/api/academic-path/me/ask', {
    method: 'POST',
    body: JSON.stringify({ question }),
  });
