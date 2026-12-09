import { apiFetch } from './api';
import type { AcademicPathResponse } from './types';

/**
 * AI Academic Path. The server builds the routes from the academic rules and
 * asks Gemini only to explain them; `refresh` asks Gemini for a new wording
 * instead of reusing a recent one.
 */
export const fetchMyAcademicPath = (refresh = false): Promise<AcademicPathResponse> =>
  apiFetch<AcademicPathResponse>(`/api/academic-path/me${refresh ? '?refresh=1' : ''}`);
