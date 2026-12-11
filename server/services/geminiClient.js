/**
 * A thin Gemini REST client for structured (JSON) answers.
 *
 * No SDK: Node's built-in fetch is enough, and it keeps the dependency list
 * unchanged. The key is read from GEMINI_API_KEY on the server only and is
 * never sent to the browser.
 */

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_TIMEOUT_MS = 20000;
const API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

class GeminiError extends Error {
  constructor(message, { code = 'gemini_error', status = null } = {}) {
    super(message);
    this.name = 'GeminiError';
    this.code = code;
    this.status = status;
  }
}

const isConfigured = (env = process.env) => Boolean((env.GEMINI_API_KEY ?? '').trim());
const modelName = (env = process.env) => (env.GEMINI_MODEL ?? '').trim() || DEFAULT_MODEL;

/**
 * Sends one prompt and returns the parsed JSON the model produced.
 *
 * `schema` uses Gemini's responseSchema dialect (upper-case type names), which
 * makes the model return JSON of that shape. The caller still validates the
 * result: a schema is a request, not a guarantee.
 */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAY_MS = 1500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const requestJson = async ({
  prompt,
  schema,
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) => {
  if (!isConfigured(env)) {
    throw new GeminiError('GEMINI_API_KEY is not set.', { code: 'not_configured' });
  }

  const model = modelName(env);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const generationConfig = {
    temperature: 0.4,
    responseMimeType: 'application/json',
    responseSchema: schema,
  };
  // The 2.5 Flash models "think" first by default, which is slow and spends
  // output tokens; the explanations here do not need it.
  if (/2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  let response;
  try {
    response = await fetchImpl(`${API_ROOT}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY.trim() },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }),
      signal: controller.signal,
    });
  } catch (error) {
    const timedOut = error?.name === 'AbortError';
    throw new GeminiError(timedOut ? 'Gemini took too long to answer.' : 'Could not reach Gemini.', {
      code: timedOut ? 'timeout' : 'network',
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    // Gemini explains its refusals in the body; keep that, never the request.
    let detail = '';
    try {
      detail = (await response.json())?.error?.message ?? '';
    } catch {
      /* no readable body */
    }
    throw new GeminiError(`Gemini answered with status ${response.status}${detail ? `: ${detail}` : '.'}`, {
      code: response.status === 429 ? 'rate_limited' : 'http_error',
      status: response.status,
    });
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new GeminiError('Gemini returned an unreadable response.', { code: 'bad_response' });
  }

  const text = body?.candidates?.[0]?.content?.parts
    ?.filter((part) => !part.thought)
    .map((part) => part.text ?? '')
    .join('');
  if (!text) throw new GeminiError('Gemini returned no answer.', { code: 'empty' });

  try {
    return JSON.parse(text);
  } catch {
    throw new GeminiError('Gemini did not return valid JSON.', { code: 'bad_json' });
  }
};

/**
 * Retries the short-lived refusals a busy model gives (rate limit or
 * overload): up to two more tries, a little further apart each time. Anything
 * else, such as a bad key, fails straight away.
 */
const generateJson = async (options) => {
  const delays = options.retryDelaysMs ?? [RETRY_DELAY_MS, RETRY_DELAY_MS * 2];
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await requestJson(options);
    } catch (error) {
      const retryable = error instanceof GeminiError && RETRYABLE.has(error.status);
      if (!retryable || attempt >= delays.length) throw error;
      await sleep(delays[attempt]);
    }
  }
};

module.exports = { GeminiError, DEFAULT_MODEL, isConfigured, modelName, generateJson };
