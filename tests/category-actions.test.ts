import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { z } from 'zod';
import { RiseupApiError, type RiseupClientConfig } from '../src/client.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  changeBusinessNamesCategoryInputSchema, changeSequenceCategoryInputSchema, changeTransactionsCategoryInputSchema, excludeTransactionsInputSchema,
  includeTransactionsInputSchema, makeTransactionsFixedInputSchema, makeTransactionsNotFixedInputSchema, registerCategoryActionTools, runCategoryAction,
  UNCONFIRMED_MESSAGE,
} from '../src/tools/category-actions.js';
import { fetchLatestVersion } from '../src/tools/version.js';

const VALID_TOKEN = 'riseup_pat_TEST_FIXTURE_not_a_real_token';
const CONFIG: RiseupClientConfig = { pat: VALID_TOKEN, apiBase: 'http://localhost:3000' };
const INPUT = { transaction_ids: ['t1', 't2'], category: 'רכב' };

function mockResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(text, { status, headers }));
}

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('category action input', () => {
  it('accepts ids and exact names, and caps how many a call carries', () => {
    const transactions = z.object(changeTransactionsCategoryInputSchema);
    expect(transactions.safeParse(INPUT).success).toBe(true);
    expect(transactions.safeParse({ ...INPUT, transaction_ids: [] }).success).toBe(false);
    const tooMany = transactions.safeParse({ ...INPUT, transaction_ids: Array.from({ length: 51 }, (_, i) => `t${i}`) });
    expect(tooMany.error?.issues[0]?.message).toBe('At most 50 items per call: send the rest in further calls');
    const names = z.object(changeBusinessNamesCategoryInputSchema);
    expect(names.parse({ business_names: [' מט"ח / המרה '], category: 'משתנות' }).business_names).toEqual([' מט"ח / המרה ']);
    expect(names.safeParse({ business_names: Array.from({ length: 21 }, (_, i) => `b${i}`), category: 'רכב' }).success).toBe(false);
    expect(z.object(changeSequenceCategoryInputSchema).safeParse({ transaction_id: '', category: 'ביטוח' }).success).toBe(false);
  });
});

describe('transaction type actions', () => {
  type Registered = { name: string, description: string, handler: (input: Record<string, unknown>) => Promise<{ isError?: boolean }> };
  function registered(): Registered[] {
    const tools: Registered[] = [];
    registerCategoryActionTools({
      registerTool: (name: string, config: { description: string }, handler: Registered['handler']) => tools.push({ name, description: config.description, handler }),
    } as unknown as McpServer);
    return tools;
  }

  it('takes 1 to 50 transactions to make fixed, with a category and an optional period of 1 to 24 months', () => {
    const fixed = z.object(makeTransactionsFixedInputSchema);
    const input = { transaction_ids: ['t1', 't2'], category: 'ביטוח' };
    expect(fixed.parse(input)).toEqual(input);
    [1, 2, 12, 24].forEach(months => expect(fixed.safeParse({ ...input, months_period: months }).success).toBe(true));
    [0, 25, 1.5, '2'].forEach(months => expect(fixed.safeParse({ ...input, months_period: months }).success).toBe(false));
    expect(fixed.safeParse({ transaction_ids: ['t1'] }).success).toBe(false);
    expect(fixed.safeParse({ ...input, transaction_ids: [] }).success).toBe(false);
    expect(fixed.safeParse({ ...input, transaction_ids: Array.from({ length: 51 }, (_, i) => `t${i}`) }).success).toBe(false);
  });

  it.each([
    ['make_transactions_not_fixed', makeTransactionsNotFixedInputSchema], ['exclude_transactions', excludeTransactionsInputSchema],
    ['include_transactions', includeTransactionsInputSchema],
  ])('%s takes 1 to 50 transactions', (_tool, schema) => {
    const transactions = z.object(schema);
    expect(transactions.safeParse({ transaction_ids: ['t1', 't2'] }).success).toBe(true);
    expect(transactions.safeParse({ transaction_ids: [] }).success).toBe(false);
    expect(transactions.safeParse({ transaction_ids: Array.from({ length: 51 }, (_, i) => `t${i}`) }).error?.issues[0]?.message)
      .toBe('At most 50 items per call: send the rest in further calls');
  });

  it('registers each as its own tool, which needs the user\'s approval and posts to its own route', async () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    const tools = registered().filter(tool => !tool.name.startsWith('change_'));
    expect(tools.map(tool => tool.name))
      .toEqual(['make_transactions_fixed', 'make_transactions_not_fixed', 'exclude_transactions', 'include_transactions']);
    const routes = ['make-transactions-fixed', 'make-transactions-not-fixed', 'exclude-transactions', 'include-transactions'];
    for (const [index, tool] of tools.entries()) {
      expect(tool.description).toContain('MANDATORY HUMAN APPROVAL');
      expect(tool.description).toContain('For this tool the exact change is');
      const fetchSpy = mockResponse(200, { updated: true, error: null });
      // eslint-disable-next-line no-await-in-loop
      expect((await tool.handler({ transaction_ids: ['t1'] })).isError).toBeUndefined();
      expect(String(fetchSpy.mock.calls.at(-1)?.[0])).toMatch(new RegExp(`/api/external/actions/${routes[index]}$`));
    }
    expect(tools[0]?.description).toContain('ask them: do not assume it is every month');
  });

  it('answers the API\'s refusal as an error result', async () => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    const exclude = registered().find(tool => tool.name === 'exclude_transactions');
    mockResponse(400, { updated: false, error: 'These transactions are already excluded from the cashflow. Transactions: t1. Nothing was changed.' });
    expect(await exclude?.handler({ transaction_ids: ['t1'] })).toMatchObject({ isError: true });
  });
});

describe('runCategoryAction', () => {
  it('POSTs the input to the action route and answers only { updated, error }', async () => {
    const fetchSpy = mockResponse(200, { updated: true, error: null, _meta: { source: 'riseup-external-api', tokenRef: 'ref' } });
    await expect(runCategoryAction('change-transactions-category', INPUT, CONFIG)).resolves.toEqual({ updated: true, error: null });
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:3000/api/external/actions/change-transactions-category');
    expect(init.method).toBe('POST');
    expect(init.body).toBe(JSON.stringify(INPUT));
  });

  it('passes on the API\'s whole error, however long', async () => {
    const error = `Unsupported category "x". Supported categories: ${'קטגוריה ארוכה מאוד, '.repeat(30)}. Nothing was changed.`;
    mockResponse(400, { updated: false, error });
    await expect(runCategoryAction('change-transactions-category', INPUT, CONFIG)).resolves.toEqual({ updated: false, error });
  });

  it('passes on the API\'s own text for both rate limits, the actions\' and the general one', async () => {
    mockResponse(429, { updated: false, error: 'Too many category changes for this customer: at most 30 calls per day.' });
    expect((await runCategoryAction('change-sequence-category', {}, CONFIG)).error).toMatch(/^Too many category changes/);
    const general = 'Too many requests to the RiseUp API: its general request limit per minute was reached. Nothing was changed. Send it again in 7 seconds.';
    mockResponse(429, { updated: false, error: general, window: 'minute', retryAfterSeconds: 7 }, { 'Retry-After': '7' });
    expect(await runCategoryAction('change-sequence-category', {}, CONFIG)).toEqual({ updated: false, error: general });
  });

  it('words a 429 that has no action body itself (e.g. from a gateway in front of the API)', async () => {
    mockResponse(429, { error: 'rate_limit_exceeded', window: 'minute', retryAfterSeconds: 7 }, { 'Retry-After': '7' });
    expect(await runCategoryAction('change-sequence-category', {}, CONFIG)).toEqual({
      updated: false,
      error: 'The RiseUp API\'s general request limit for this token was reached (per minute). Nothing was changed. Send it again after 7 seconds.',
    });
  });

  it('answers a 403 with the permissions every change needs, not which one the token is missing', async () => {
    mockResponse(403, { error: 'missing_scope', required: 'budget:write', availableOnToken: ['budget:read'] });
    const result = await runCategoryAction('change-business-names-category', {}, CONFIG);
    expect(result.updated).toBe(false);
    expect(result.error).toBe('A change needs both the budget:read and budget:write permissions, and RiseUp did not accept this token'
      + ' for the change. Nothing was changed. Sending it again won\'t help: the user needs to create a new RiseUp token with both permissions.');
    expect(result.error).not.toMatch(/missing|Your token has/i);
  });

  it('is not confirmed after a 5xx or a network error, and never shows the 5xx body', async () => {
    mockResponse(502, { updated: false, error: 'internal detail' });
    await expect(runCategoryAction('change-payment-app-addressees-category', {}, CONFIG)).resolves.toEqual({ updated: false, error: UNCONFIRMED_MESSAGE });
    jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(runCategoryAction('change-payment-app-addressees-category', {}, CONFIG)).resolves.toEqual({ updated: false, error: UNCONFIRMED_MESSAGE });
  });

  it('throws a rejected token like every other tool', async () => {
    mockResponse(401, '');
    await expect(runCategoryAction('change-sequence-category', {}, CONFIG)).rejects.toBeInstanceOf(RiseupApiError);
  });
});

describe('get_latest_version', () => {
  it('reads the latest version id', async () => {
    const fetchSpy = mockResponse(200, { version_id: 3455 });
    await expect(fetchLatestVersion(CONFIG)).resolves.toEqual({ version_id: 3455 });
    expect((fetchSpy.mock.calls[0] as [string])[0]).toBe('http://localhost:3000/api/external/latest-version');
  });
});
