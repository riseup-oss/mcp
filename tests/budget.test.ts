import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { fetchBudget, NO_BUDGET_NOTE, registerBudgetTool } from '../src/tools/budget.js';
import { withErrorResults } from '../src/tools/tool-result.js';
import { loadConfigFromEnv, riseupGet, type RiseupClientConfig } from '../src/client.js';

const VALID_TOKEN = 'riseup_pat_abcdef1234567890';
const CONFIG: RiseupClientConfig = {
  pat: VALID_TOKEN,
  apiBase: 'http://localhost:3000',
};

beforeEach(() => {
  jest.restoreAllMocks();
  delete process.env.RISEUP_PAT;
  delete process.env.RISEUP_API_BASE;
});

describe('loadConfigFromEnv', () => {
  it('returns a config when RISEUP_PAT is set with the riseup_pat_ prefix', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    const config = loadConfigFromEnv();
    expect(config.pat).toBe(VALID_TOKEN);
    expect(config.apiBase).toBe('https://input.riseup.co.il');
  });

  it('honors RISEUP_API_BASE override and strips trailing slash', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'http://localhost:3000/';
    expect(loadConfigFromEnv().apiBase).toBe('http://localhost:3000');
  });

  it('throws a "not set" error when RISEUP_PAT is undefined', () => {
    expect(() => loadConfigFromEnv()).toThrow(/RISEUP_PAT environment variable is not set/);
  });

  it('throws a distinct "is empty" error when RISEUP_PAT is set to an empty string', () => {
    process.env.RISEUP_PAT = '';
    expect(() => loadConfigFromEnv()).toThrow(/RISEUP_PAT environment variable is empty/);
  });

  it('throws a "does not look like a RiseUp token" error when prefix is wrong, including received prefix', () => {
    process.env.RISEUP_PAT = 'sk-someothertokenformat-1234567890';
    expect(() => loadConfigFromEnv()).toThrow(/doesn't look like a RiseUp token/);
    expect(() => loadConfigFromEnv()).toThrow(/got "sk-someother…"/);
  });

  it('throws when RISEUP_API_BASE is plain http on a non-local host', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'http://example.com';
    expect(() => loadConfigFromEnv()).toThrow(/must use https/);
  });

  it('throws when RISEUP_API_BASE contains URL credentials (user@host)', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'https://someuser@input.riseup.co.il';
    expect(() => loadConfigFromEnv()).toThrow(/must not contain URL credentials/);
  });

  it('throws when RISEUP_API_BASE contains URL credentials (user:pass@host)', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'https://someuser:secret@input.riseup.co.il';
    expect(() => loadConfigFromEnv()).toThrow(/must not contain URL credentials/);
  });

  it('allows http for localhost (local-dev exception)', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'http://localhost:6040';
    expect(loadConfigFromEnv().apiBase).toBe('http://localhost:6040');
  });

  it('allows http for 127.0.0.1 (local-dev exception)', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'http://127.0.0.1:6040';
    expect(loadConfigFromEnv().apiBase).toBe('http://127.0.0.1:6040');
  });

  it('allows http for [::1] (IPv6 loopback)', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'http://[::1]:6040';
    expect(loadConfigFromEnv().apiBase).toBe('http://[::1]:6040');
  });

  it('throws when RISEUP_API_BASE is not a valid URL', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'not-a-url';
    expect(() => loadConfigFromEnv()).toThrow(/not a valid URL/);
  });

  it('emits a stderr warning when RISEUP_API_BASE host is not riseup.co.il', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'https://api.example.com';
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    loadConfigFromEnv();
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringMatching(/api\.example\.com.*not a riseup\.co\.il host/));
  });

  it('does NOT warn for hosts under riseup.co.il', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'https://staging.riseup.co.il';
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    loadConfigFromEnv();
    expect(stderrSpy).not.toHaveBeenCalled();
  });

  it('does NOT warn for localhost (local-dev exception)', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'http://localhost:6040';
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    loadConfigFromEnv();
    expect(stderrSpy).not.toHaveBeenCalled();
  });

  it('emits the untrusted-host warning at most once per host per process', () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = 'https://once-only.example.com';
    const stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
    loadConfigFromEnv();
    loadConfigFromEnv();
    loadConfigFromEnv();
    expect(stderrSpy).toHaveBeenCalledTimes(1);
  });
});

describe('riseupGet', () => {
  it('calls fetch with the configured base URL + path and a Bearer Authorization header', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      JSON.stringify({ ok: true }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    await riseupGet(CONFIG, '/api/external/budget/2026-05');
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/budget/2026-05',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: `Bearer ${VALID_TOKEN}`,
          Accept: 'application/json',
        }),
      }),
    );
  });

  it('throws a clear 401 message when the token is rejected', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 401 }));
    await expect(riseupGet(CONFIG, '/api/external/budget/current')).rejects.toThrow(/PAT was rejected/);
  });

  it('throws a generic 403 message when the response body is empty', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 403 }));
    await expect(riseupGet(CONFIG, '/api/external/budget/current')).rejects.toThrow(/lacks the required scope/);
  });

  it('surfaces "required" scope from 403 JSON body in the error message', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      JSON.stringify({ required: 'budget:read', availableOnToken: ['transactions:read'] }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    ));
    await expect(riseupGet(CONFIG, '/api/external/budget/current')).rejects.toThrow(
      /Missing scope: budget:read.*Your token has: transactions:read/,
    );
  });

  it('handles 403 JSON body with availableOnToken=[] (no scopes)', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      JSON.stringify({ required: 'budget:read', availableOnToken: [] }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    ));
    await expect(riseupGet(CONFIG, '/api/external/budget/current')).rejects.toThrow(
      /Missing scope: budget:read.*token has no scopes/,
    );
  });

  it('falls back to generic 403 message when body is not valid JSON', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '<html><body>Forbidden</body></html>',
      { status: 403 },
    ));
    await expect(riseupGet(CONFIG, '/api/external/budget/current')).rejects.toThrow(/lacks the required scope/);
  });

  it('surfaces the underlying network error with URL + cause code', async () => {
    const cause = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const fetchErr = Object.assign(new TypeError('fetch failed'), { cause });
    jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(fetchErr);
    await expect(riseupGet(CONFIG, '/api/external/budget/current')).rejects.toThrow(
      /Network error calling http:\/\/localhost:3000\/api\/external\/budget\/current: ECONNREFUSED/,
    );
  });
});

describe('fetchBudget', () => {
  it('calls /api/external/budget/:date and returns the parsed JSON body', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      JSON.stringify({ budgetDate: '2026-05', total: 1234 }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    const result = await fetchBudget('2026-05', CONFIG);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/budget/2026-05',
      expect.anything(),
    );
    expect(result).toEqual({ budgetDate: '2026-05', total: 1234 });
  });

  it('URL-encodes the date path component', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 200 }));
    await fetchBudget('current', CONFIG);
    expect((fetchSpy.mock.calls[0][0] as string)).toBe('http://localhost:3000/api/external/budget/current');
  });

  it('answers a month without a budget with a note, keeping the version', async () => {
    const noBudget = { envelopes: [], excluded: [], version_id: 7 };
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify(noBudget), { status: 200 }));
    expect(await fetchBudget('2031-01', CONFIG)).toEqual({ date: '2031-01', budget: null, ...noBudget, note: NO_BUDGET_NOTE });
    // An API from before that change answers with an empty body
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 200 }));
    const legacy = { date: '2031-01', budget: null, envelopes: [], excluded: [], version_id: null, note: NO_BUDGET_NOTE };
    expect(await fetchBudget('2031-01', CONFIG)).toEqual(legacy);
    // Only the budget read: an empty body is still an unreadable response anywhere else
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('', { status: 200 }));
    await expect(riseupGet(CONFIG, '/api/external/transactions?cashflowMonth=2026-12')).rejects.toThrow();
  });
});

describe('withErrorResults', () => {
  it('keeps the rest of the server (the feedback tool reads server.server)', () => {
    const inner = { getClientVersion: () => ({ name: 'claude-code' }) };
    const wrapped = withErrorResults({ server: inner, registerTool: () => undefined } as unknown as McpServer);
    expect(wrapped.server).toBe(inner);
  });
});

describe('a failed tool call', () => {
  type Result = { isError?: boolean, content: { text: string }[] };
  function budgetHandler(): (input: { date: string }) => Promise<Result> {
    let handler: ((input: { date: string }) => Promise<Result>) | undefined;
    const server = { registerTool: (_name: string, _config: unknown, h: typeof handler) => { handler = h; } } as unknown as McpServer;
    registerBudgetTool(withErrorResults(server));
    return handler!;
  }
  const answer = async (response: Response) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response);
    process.env.RISEUP_PAT = VALID_TOKEN;
    const result = await budgetHandler()({ date: 'current' });
    return { isError: result.isError, body: JSON.parse(result.content[0].text) };
  };

  it('has an error field that says a missing scope is a permission problem, with the API\'s code and the scope', async () => {
    const api = { error: 'missing_scope', required: 'budget:read', availableOnToken: ['balances:read'], message: 'Permission problem: the token lacks the scope.' };
    const { isError, body } = await answer(new Response(JSON.stringify(api), { status: 403 }));
    expect(isError).toBe(true);
    expect(body).toEqual({
      error: expect.stringMatching(/^Permission problem: RiseUp PAT lacks the required scope \(403\)\. Missing scope: budget:read\. Your token has: balances:read\./),
      status: 403,
      code: 'missing_scope',
      required: 'budget:read',
    });
  });

  it('has an error field for any other refusal, a server problem and a problem before the call', async () => {
    const refused = await answer(new Response(JSON.stringify({ error: 'customer_not_enabled', message: 'Not enabled for this customer.' }), { status: 403 }));
    expect(refused.body).toMatchObject({ error: 'Permission problem: RiseUp refused this call (403): Not enabled for this customer.', code: 'customer_not_enabled' });
    const repeated = await answer(new Response(JSON.stringify({ error: 'forbidden', message: 'Permission problem: not allowed.' }), { status: 403 }));
    expect(repeated.body.error).toBe('Permission problem: not allowed.');
    // Any other answer of the API: its own message
    const server = await answer(new Response(JSON.stringify({ error: 'internal_error', message: 'A temporary problem.' }), { status: 500 }));
    expect(server).toEqual({ isError: true, body: { error: 'A temporary problem.', code: 'internal_error', status: 500 } });
    const noMessage = await answer(new Response('oops', { status: 500 }));
    expect(noMessage.body).toEqual({ error: 'RiseUp API 500: oops', status: 500 });
    delete process.env.RISEUP_PAT;
    const result = await budgetHandler()({ date: 'current' });
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toEqual({ error: expect.stringContaining('RISEUP_PAT environment variable is not set') });
  });

  it('a successful result has no error field, also when it is empty', async () => {
    const { isError, body } = await answer(new Response(JSON.stringify({ envelopes: [], excluded: [], version_id: 7 }), { status: 200 }));
    expect(isError).toBeUndefined();
    expect(body).not.toHaveProperty('error');
    expect(body).toMatchObject({ budget: null, envelopes: [], version_id: 7 });
  });
});
