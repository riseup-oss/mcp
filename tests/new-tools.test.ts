import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { type RiseupClientConfig } from '../src/client.js';
import { fetchMortgagesData } from '../src/tools/mortgages.js';
import { fetchCurrentBankBalances, fetchHistoricalBankBalances } from '../src/tools/balances.js';
import { fetchBenchmarks } from '../src/tools/benchmarks.js';
import { fetchBusinessFutureBankBalancesPrediction, fetchFutureBankBalancesPrediction } from '../src/tools/future-balances.js';
import { getCustomerType } from '../src/tools/customer-type.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { fetchInvestmentsData, fetchSavingsData, registerSavingsInvestmentsTools } from '../src/tools/savings-investments.js';
import { fetchLoansData, registerLoansTool } from '../src/tools/loans.js';
import { fetchRecurringCharges, registerRecurringChargesTool } from '../src/tools/recurring-charges.js';
import { fetchRiseupContext, RISEUP_CONTEXT_DAILY_LIMIT_MESSAGE } from '../src/tools/riseup-context.js';
import { fetchRiseupInsights } from '../src/tools/riseup-insights.js';
import { errorToolResult, jsonToolResult } from '../src/tools/tool-result.js';

const VALID_TOKEN = 'riseup_pat_TEST_FIXTURE_not_a_real_token';
const CONFIG: RiseupClientConfig = {
  pat: VALID_TOKEN,
  apiBase: 'http://localhost:3000',
};

function mockFetch(body: unknown = {}) {
  return jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
    JSON.stringify(body),
    { status: 200, headers: { 'content-type': 'application/json' } },
  ));
}

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('fetchRiseupContext', () => {
  it('calls /api/external/riseup-context and returns the parsed body', async () => {
    const fetchSpy = mockFetch({ riseup_context: 'How the cashflow works' });
    await expect(fetchRiseupContext(CONFIG)).resolves.toEqual({ riseup_context: 'How the cashflow works' });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/riseup-context');
  });

  function mock429(body: unknown) {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 429 }));
  }

  it('fails on its daily limit with an error that says not to retry today', async () => {
    mock429({ error: 'riseup_context_daily_limit' });
    await expect(fetchRiseupContext(CONFIG)).rejects.toThrow(RISEUP_CONTEXT_DAILY_LIMIT_MESSAGE);
  });

  it('keeps that error as the tool\'s error also when the API sends its own message', async () => {
    mock429({ error: 'riseup_context_daily_limit', message: 'The daily limit was reached.' });
    const error = await fetchRiseupContext(CONFIG).catch((e: unknown) => e);
    expect(JSON.parse(errorToolResult(error).content[0].text)).toEqual({
      error: RISEUP_CONTEXT_DAILY_LIMIT_MESSAGE, code: 'riseup_context_daily_limit', status: 429,
    });
  });

  it('passes on the general request limit as is', async () => {
    mock429({ error: 'rate_limit_exceeded', window: 'minute', retryAfterSeconds: 12 });
    await expect(fetchRiseupContext(CONFIG)).rejects.toThrow(/RiseUp API 429: .*rate_limit_exceeded/);
  });
});

describe('fetchRiseupInsights', () => {
  it('calls /api/external/riseup-insights with maxInsights and returns the parsed body', async () => {
    const fetchSpy = mockFetch({ insights: ['תובנה'] });
    await expect(fetchRiseupInsights(2, CONFIG)).resolves.toEqual({ insights: ['תובנה'] });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/riseup-insights?maxInsights=2');
  });

  it('sends no query without maxInsights, so the API uses its default', async () => {
    const fetchSpy = mockFetch({ insights: [] });
    await fetchRiseupInsights(undefined, CONFIG);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/riseup-insights');
  });
});

describe('fetchMortgagesData', () => {
  it('calls /api/external/mortgages with no query string and the Bearer token', async () => {
    const fetchSpy = mockFetch({ hasMortgageData: false });
    const result = await fetchMortgagesData(CONFIG);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/mortgages',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${VALID_TOKEN}` }),
      }),
    );
    expect(result).toEqual({ hasMortgageData: false });
  });
});

describe('fetchCurrentBankBalances', () => {
  it('calls /api/external/balances/current and returns the parsed body', async () => {
    const fetchSpy = mockFetch({ balances: [] });
    await expect(fetchCurrentBankBalances(CONFIG)).resolves.toEqual({ balances: [] });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/balances/current');
  });
});

describe('fetchHistoricalBankBalances', () => {
  it('calls /api/external/balances/history with daysBack', async () => {
    const fetchSpy = mockFetch({ accounts: [] });
    await fetchHistoricalBankBalances(30, CONFIG);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/balances/history?daysBack=30');
  });
});

describe('fetchBenchmarks', () => {
  it('calls /api/external/benchmarks with no query string when no spend areas given', async () => {
    const fetchSpy = mockFetch({ benchmarks: [] });
    await fetchBenchmarks(undefined, CONFIG);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/benchmarks');
  });

  it('sends each spend area as a repeated query param', async () => {
    const fetchSpy = mockFetch({ benchmarks: [] });
    await fetchBenchmarks(['eating_out', 'economy'], CONFIG);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/api/external/benchmarks?spendAreas=eating_out&spendAreas=economy',
    );
  });

  it('treats an empty list like no filter', async () => {
    const fetchSpy = mockFetch({ benchmarks: [] });
    await fetchBenchmarks([], CONFIG);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/benchmarks');
  });
});

describe('fetchFutureBankBalancesPrediction', () => {
  it('calls /api/external/future-balances with futureDateForPrediction', async () => {
    const fetchSpy = mockFetch({ accounts: [] });
    await expect(fetchFutureBankBalancesPrediction('2026-11-20', CONFIG)).resolves.toEqual({ accounts: [] });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(
      'http://localhost:3000/api/external/future-balances?futureDateForPrediction=2026-11-20',
    );
  });
});

describe('fetchBusinessFutureBankBalancesPrediction', () => {
  it('posts the date and the expected transactions as given to /api/external/future-balances-for-business-customers', async () => {
    const fetchSpy = mockFetch({ accounts: [], totalFuturePredictedBalance: null });
    const input = {
      futureDateForPrediction: '2026-11-20',
      expectedIncomes: [{ expectedDate: '2026-11-10', expectedAmount: 5000, label: 'Customer A', accountNumber: '580', sourceType: 'creditCard' as const }],
      expectedVatPayments: [],
    };
    await expect(fetchBusinessFutureBankBalancesPrediction(input, CONFIG)).resolves.toEqual({ accounts: [], totalFuturePredictedBalance: null });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/future-balances-for-business-customers',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }),
    );
  });
});

describe('a failed business prediction', () => {
  // What the RiseUp API answers when it fails the call: always an `error` code and a `message` that says why
  it.each([
    [400, 'request_refused', 'The account number \'111\' of item 1 of the expected incomes matches more than one of the customer\'s bank accounts. Nothing was predicted.'],
    [400, 'request_refused', 'RiseUp doesn\'t know the billing day of the credit card of item 2 of the expected vat payments: it has no billed transactions. Nothing was predicted.'],
    [409, 'request_refused', 'There is no future balance prediction for this customer: it is not supported for a customer with rolling credit on a credit card. The expected transactions were not used.'],
    [400, 'Bad Request', '"expectedIncomes[0].accountNumber" must be a string of exactly 3 digits'],
  ])('answers a %i with an error field that says why', async (status, code, message) => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ error: code, message }), { status }));
    const error = await fetchBusinessFutureBankBalancesPrediction({ futureDateForPrediction: '2026-11-20', expectedIncomes: [] }, CONFIG).catch((e: unknown) => e);
    const result = errorToolResult(error);
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0].text)).toEqual({ error: message, code, status });
  });
});

describe('getCustomerType', () => {
  const ENV_KEYS = ['RISEUP_PAT', 'RISEUP_API_BASE'] as const;
  const savedEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));

  beforeEach(() => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = CONFIG.apiBase;
  });

  afterAll(() => {
    ENV_KEYS.forEach(key => {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    });
  });

  it('asks /api/external/connection and is business_customer only when the API says so', async () => {
    const fetchSpy = mockFetch({ status: 'active', isBusinessCustomer: true });
    await expect(getCustomerType()).resolves.toBe('business_customer');
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/connection');
    mockFetch({ status: 'active', isBusinessCustomer: false });
    await expect(getCustomerType()).resolves.toBe('private_customer');
    mockFetch({ status: 'active' });
    await expect(getCustomerType()).resolves.toBe('private_customer');
  });

  it.each([401, 403])('fails when the customer is not authenticated (%d): no type is answered', async status => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status }));
    await expect(getCustomerType()).rejects.toMatchObject({ status });
    expect(errorToolResult(await getCustomerType().catch((error: unknown) => error))).toMatchObject({ isError: true });
  });

  it.each([401, 403])('fails for a refusal (%d) whose body can\'t be read: the status is known, so it is not answered as private_customer', async status => {
    const cutBody = new ReadableStream({ start: controller => controller.error(new Error('connection cut')) });
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(cutBody, { status }));
    await expect(getCustomerType()).rejects.toMatchObject({ status });
  });

  it('fails without a token, and asks nothing', async () => {
    delete process.env.RISEUP_PAT;
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    await expect(getCustomerType()).rejects.toThrow('RISEUP_PAT');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is private_customer when it can\'t be known: an API that fails, doesn\'t answer or doesn\'t have the check', async () => {
    for (const status of [404, 429, 503]) {
      jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status }));
      await expect(getCustomerType()).resolves.toBe('private_customer');
    }
    jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('network down'));
    await expect(getCustomerType()).resolves.toBe('private_customer');
  });

  it('gives the request a timeout that aborts it, and is private_customer when it is aborted', async () => {
    // A request that never answers: it ends only when its signal aborts it
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      if (init?.signal?.aborted) {
        reject(init.signal.reason);
      }
    }));
    const timeoutSpy = jest.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort());
    await expect(getCustomerType()).resolves.toBe('private_customer');
    expect(timeoutSpy).toHaveBeenCalledWith(5000);
    expect((fetchSpy.mock.calls[0]?.[1] as RequestInit).signal?.aborted).toBe(true);
  });
});

describe('fetchSavingsData', () => {
  it('calls /api/external/savings with no query string and the Bearer token', async () => {
    const fetchSpy = mockFetch({ savings: [] });
    await expect(fetchSavingsData(CONFIG)).resolves.toEqual({ savings: [] });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/savings',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${VALID_TOKEN}` }),
      }),
    );
  });
});

describe('fetchInvestmentsData', () => {
  it('calls /api/external/investments with no query string and the Bearer token', async () => {
    const fetchSpy = mockFetch({ investments: [] });
    await expect(fetchInvestmentsData(CONFIG)).resolves.toEqual({ investments: [] });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/investments',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${VALID_TOKEN}` }),
      }),
    );
  });
});

describe('get_savings_data / get_investments_data tool handlers', () => {
  type ToolHandler = (args: Record<string, never>) => Promise<unknown>;
  const ENV_KEYS = ['RISEUP_PAT', 'RISEUP_API_BASE'] as const;
  const savedEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));

  function captureHandlers(): Record<string, ToolHandler> {
    const handlers: Record<string, ToolHandler> = {};
    const fakeServer = {
      registerTool: (name: string, _config: unknown, handler: ToolHandler) => {
        handlers[name] = handler;
      },
    } as unknown as McpServer;
    registerSavingsInvestmentsTools(fakeServer);
    return handlers;
  }

  beforeEach(() => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = CONFIG.apiBase;
  });

  afterAll(() => {
    ENV_KEYS.forEach(key => {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    });
  });

  it('registers the tools under their documented names', () => {
    expect(Object.keys(captureHandlers())).toEqual(['get_savings_data', 'get_investments_data']);
  });

  it.each([
    ['get_savings_data', '/api/external/savings', { savings: [{ id: 'a1' }] }],
    ['get_investments_data', '/api/external/investments', { investments: [{ bankIdentifier: 'leumi' }] }],
  ])('%s calls %s and returns the body as a JSON tool result', async (name, path, body) => {
    const fetchSpy = mockFetch(body);

    const result = await captureHandlers()[name]!({});

    expect(fetchSpy.mock.calls[0]?.[0]).toBe(`http://localhost:3000${path}`);
    expect(result).toEqual(jsonToolResult(body));
  });
});

describe('get_recurring_charges', () => {
  it('calls /api/external/recurring-charges with no query string and the Bearer token', async () => {
    const fetchSpy = mockFetch({ recurring_charges: [] });
    await expect(fetchRecurringCharges(CONFIG)).resolves.toEqual({ recurring_charges: [] });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/recurring-charges',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${VALID_TOKEN}` }),
      }),
    );
  });

  it('is registered under its documented name', () => {
    const names: string[] = [];
    registerRecurringChargesTool({ registerTool: (name: string) => names.push(name) } as unknown as McpServer);
    expect(names).toEqual(['get_recurring_charges']);
  });
});

describe('get_loans_data', () => {
  it('calls /api/external/loans with no query string and the Bearer token', async () => {
    const fetchSpy = mockFetch({ loans: [] });
    await expect(fetchLoansData(CONFIG)).resolves.toEqual({ loans: [] });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/loans',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${VALID_TOKEN}` }),
      }),
    );
  });

  it('is registered under its documented name', () => {
    const names: string[] = [];
    registerLoansTool({ registerTool: (name: string) => names.push(name) } as unknown as McpServer);
    expect(names).toEqual(['get_loans_data']);
  });
});
