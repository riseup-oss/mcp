import { AsyncLocalStorage } from 'node:async_hooks';

const DEFAULT_API_BASE = 'https://input.riseup.co.il';
const TOKENS_URL = 'https://input.riseup.co.il/developer/tokens';
const PAT_PREFIX = 'riseup_pat_';
const TRUSTED_HOST_ROOT = 'riseup.co.il';
const TRUSTED_HOST_SUFFIX = `.${TRUSTED_HOST_ROOT}`;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

// The conversation id of the tool call being handled (see tools/conversation-id.ts): every API request made while
// handling it carries the id in this header. undefined: the call came without a valid id, and no header is sent.
export const CONVERSATION_ID_HEADER = 'X-Riseup-Conversation-Id';
export const conversationContext = new AsyncLocalStorage<string | undefined>();

// loadConfigFromEnv() is called on every tool invocation. Track which untrusted
// hosts we've already warned about so the stderr line is emitted once per host
// per process, not on every call.
const _warnedHosts = new Set<string>();

export type RiseupClientConfig = {
  pat: string;
  apiBase: string;
};

export function loadConfigFromEnv(): RiseupClientConfig {
  const pat = process.env.RISEUP_PAT;
  if (pat === undefined) {
    throw new Error(
      `RISEUP_PAT environment variable is not set. Add it to your MCP client config (e.g. claude_desktop_config.json under mcpServers.<name>.env.RISEUP_PAT). Create a token at ${TOKENS_URL}`,
    );
  }
  if (pat === '') {
    throw new Error(
      `RISEUP_PAT environment variable is empty. Set it to the actual token value, not an empty string. Create a token at ${TOKENS_URL}`,
    );
  }
  if (!pat.startsWith(PAT_PREFIX)) {
    throw new Error(
      `RISEUP_PAT doesn't look like a RiseUp token — expected prefix "${PAT_PREFIX}", got "${pat.slice(0, 12)}…". Each token is shown only once at ${TOKENS_URL} — make sure you copied the full value.`,
    );
  }
  const rawBase = process.env.RISEUP_API_BASE ?? DEFAULT_API_BASE;
  const apiBase = _validateApiBase(rawBase).replace(/\/$/, '');
  return { pat, apiBase };
}

function _validateApiBase(rawBase: string): string {
  let url: URL;
  try {
    url = new URL(rawBase);
  } catch {
    throw new Error(`RISEUP_API_BASE is not a valid URL: "${rawBase}"`);
  }
  // Reject URL credentials (https://user:pass@host). Auth is done via the
  // Bearer header from RISEUP_PAT; credentials in the URL would only leak
  // into error messages on network failures (which get logged by clients).
  if (url.username || url.password) {
    throw new Error(
      'RISEUP_API_BASE must not contain URL credentials (user:pass@). '
      + 'Authenticate via RISEUP_PAT instead.',
    );
  }
  // Node's URL parser keeps IPv6 hostnames bracketed (`[::1]`); normalize so
  // the LOCAL_HOSTS check matches the bare `::1`.
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const isLocal = LOCAL_HOSTS.has(hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new Error(
      `RISEUP_API_BASE must use https (got "${url.protocol}//${url.host}"). `
      + `Plain http is only allowed for loopback hosts (localhost, 127.0.0.1, ::1).`,
    );
  }
  const isTrustedHost = hostname === TRUSTED_HOST_ROOT || hostname.endsWith(TRUSTED_HOST_SUFFIX);
  if (!isTrustedHost && !isLocal && !_warnedHosts.has(url.host)) {
    // Stderr only — don't throw. A test/staging host outside riseup.co.il may be intentional,
    // but the user should see this so a typo or hostile override is obvious. Emit once
    // per host per process (loadConfigFromEnv is called on every tool invocation).
    process.stderr.write(
      `WARNING: RISEUP_API_BASE host "${url.host}" is not a ${TRUSTED_HOST_ROOT} host. Your PAT will be sent to this host on every call. Make sure this is intentional.\n`,
    );
    _warnedHosts.add(url.host);
  }
  return rawBase;
}

// A non-2xx answer from the RiseUp API. `status` lets a tool tell e.g. a rate limit (429) from other failures.
// `body` is the parsed JSON error body (undefined when the body wasn't JSON), so a tool can tell which error it is.
// `retryAfterSeconds` is how long the API asked to wait: the Retry-After header, or the body's retryAfterSeconds.
export class RiseupApiError extends Error {
  constructor(readonly status: number, message: string, readonly body?: unknown, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = 'RiseupApiError';
  }
}

// `signal` aborts the request (e.g. AbortSignal.timeout), which then fails like any network error.
export async function riseupGet<T>(config: RiseupClientConfig, path: string, signal?: AbortSignal): Promise<T> {
  return _request<T>(config, path, { method: 'GET', signal });
}

// For the one read whose empty 2xx body means "nothing there" (a month without a budget, from an API that did not
// yet answer it with a body): null instead of a failure. Everywhere else an empty body stays an unreadable response.
export async function riseupGetOrNothing<T>(config: RiseupClientConfig, path: string): Promise<T | null> {
  return _request<T | null>(config, path, { method: 'GET', emptyBodyIsNull: true });
}

// The writes: send_riseup_feedback sends a feedback report (it never changes the customer's data), and the category
// actions (the change_*_category tools) change categories, with a token that has the budget:read and budget:write scopes.
export async function riseupPost<T>(config: RiseupClientConfig, path: string, body: unknown): Promise<T> {
  return _request<T>(config, path, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
}

async function _request<T>(
  config: RiseupClientConfig,
  path: string,
  init: { method: 'GET' | 'POST', body?: string, headers?: Record<string, string>, emptyBodyIsNull?: boolean, signal?: AbortSignal },
): Promise<T> {
  const url = `${config.apiBase}${path}`;
  const conversationId = conversationContext.getStore();
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${config.pat}`,
        Accept: 'application/json',
        ...(conversationId ? { [CONVERSATION_ID_HEADER]: conversationId } : {}),
        ...init.headers,
      },
      ...(init.body === undefined ? {} : { body: init.body }),
      ...(init.signal ? { signal: init.signal } : {}),
    });
  } catch (e) {
    const cause = (e as { cause?: { code?: string, message?: string } }).cause;
    const detail = cause?.code ?? cause?.message ?? (e as Error).message;
    throw new Error(`Network error calling ${url}: ${detail}`);
  }
  if (response.status === 401) {
    const body = _parseJson(await _errorText(response));
    throw new RiseupApiError(401, `RiseUp PAT was rejected (401). Token may be expired or revoked. Recreate at ${TOKENS_URL}`, body);
  }
  if (response.status === 403) {
    const body = _parseJson(await _errorText(response));
    throw new RiseupApiError(403, _forbiddenMessage(body), body);
  }
  if (!response.ok) {
    const text = await _errorText(response);
    const body = _parseJson(text);
    throw new RiseupApiError(
      response.status, `RiseUp API ${response.status}: ${text.slice(0, 200)}`, body, _retryAfterSeconds(response, body),
    );
  }
  if (init.emptyBodyIsNull) {
    const text = await response.text();
    return (text.trim() === '' ? null : JSON.parse(text)) as T;
  }
  return (await response.json()) as T;
}

// The body of a refused response. Its status is already known, so a body that can't be read (cut off, or aborted by
// the request's signal) is read as an empty one: the error keeps its status, and is not taken for a network error.
function _errorText(response: Response): Promise<string> {
  return response.text().catch(() => '');
}

function _parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// The header wins; the body's retryAfterSeconds carries the same value for the general rate limit.
function _retryAfterSeconds(response: Response, body: unknown): number | undefined {
  const header = response.headers.get('Retry-After');
  const candidates = [header === null ? undefined : Number(header), (body as { retryAfterSeconds?: unknown } | null)?.retryAfterSeconds];
  return candidates.find((value): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0);
}

// A 403 is a permission problem, and its message says so. A missing scope (the usual case) names the scope and what the
// token has; any other refusal gives the API's own explanation.
function _forbiddenMessage(body: unknown): string {
  const parsed = (body ?? {}) as { required?: string | string[]; availableOnToken?: string[]; error?: string; message?: string };
  const isMissingScope = parsed.required !== undefined || parsed.error === undefined || parsed.error === 'missing_scope';
  if (!isMissingScope) {
    const reason = parsed.message ?? parsed.error ?? '';
    return reason.startsWith('Permission problem') ? reason : `Permission problem: RiseUp refused this call (403): ${reason}`;
  }
  let detail = '';
  if (parsed.required) {
    detail = ` Missing scope: ${[parsed.required].flat().join(', ')}.`;
    if (Array.isArray(parsed.availableOnToken)) {
      detail += parsed.availableOnToken.length > 0
        ? ` Your token has: ${parsed.availableOnToken.join(', ')}.`
        : ' Your token has no scopes.';
    }
  }
  return `Permission problem: RiseUp PAT lacks the required scope (403).${detail} Recreate the token with the right scopes at ${TOKENS_URL}`;
}
