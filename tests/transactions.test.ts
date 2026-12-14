import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { fetchTransactions, registerTransactionsTool } from '../src/tools/transactions.js';
import { type RiseupClientConfig } from '../src/client.js';

const VALID_TOKEN = 'riseup_pat_abcdef1234567890';
const CONFIG: RiseupClientConfig = {
  pat: VALID_TOKEN,
  apiBase: 'http://localhost:3000',
};

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('fetchTransactions', () => {
  it('calls /api/external/transactions with no query string when no filters given', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      JSON.stringify({ transactions: [] }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    await fetchTransactions({}, CONFIG);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:3000/api/external/transactions',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Bearer ${VALID_TOKEN}` }),
      }),
    );
  });

  it('sends cashflowMonth as a query param', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"transactions":[]}', { status: 200 },
    ));
    await fetchTransactions({ cashflowMonth: '2026-06' }, CONFIG);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/external/transactions?cashflowMonth=2026-06',
    );
  });

  it('sends transactionDate as a query param', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"transactions":[]}', { status: 200 },
    ));
    await fetchTransactions({ transactionDate: '2026-06-15' }, CONFIG);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/external/transactions?transactionDate=2026-06-15',
    );
  });

  it('combines all three filters in the query string', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"transactions":[]}', { status: 200 },
    ));
    await fetchTransactions(
      { cashflowMonth: '2026-06', transactionDate: '2026-06-15', businessName: 'restaurant' },
      CONFIG,
    );
    const url = fetchSpy.mock.calls[0][0] as string;
    expect(url).toContain('cashflowMonth=2026-06');
    expect(url).toContain('transactionDate=2026-06-15');
    expect(url).toContain('businessName=restaurant');
  });

  it('sends maxTransactions as a query param', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"transactions":[]}', { status: 200 },
    ));
    await fetchTransactions({ cashflowMonth: '2026-06', maxTransactions: 50 }, CONFIG);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/external/transactions?cashflowMonth=2026-06&maxTransactions=50',
    );
  });

  it('sends fetchedAtFrom / fetchedAtTo as query params', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"transactions":[]}', { status: 200 },
    ));
    await fetchTransactions({ fetchedAtFrom: '2026-06-15 08:30:00.000', fetchedAtTo: '2026-06-16 08:30:00.000' }, CONFIG);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/external/transactions?fetchedAtFrom=2026-06-15+08%3A30%3A00.000&fetchedAtTo=2026-06-16+08%3A30%3A00.000',
    );
  });

  it('URL-encodes businessName with special characters', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"transactions":[]}', { status: 200 },
    ));
    await fetchTransactions({ businessName: 'Café & Bar' }, CONFIG);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/external/transactions?businessName=Caf%C3%A9+%26+Bar',
    );
  });

  it('returns the parsed JSON body', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      JSON.stringify({ transactions: [{ transactionId: 't1' }], _meta: { source: 'x' } }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    ));
    const result = await fetchTransactions({ cashflowMonth: 'current' }, CONFIG);
    expect(result).toEqual({ transactions: [{ transactionId: 't1' }], _meta: { source: 'x' } });
  });

  it('omits empty-string filters from the query', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"transactions":[]}', { status: 200 },
    ));
    await fetchTransactions({ cashflowMonth: '2026-06', businessName: '' }, CONFIG);
    expect(fetchSpy.mock.calls[0][0]).toBe(
      'http://localhost:3000/api/external/transactions?cashflowMonth=2026-06',
    );
  });
});

describe('get_transactions tool handler', () => {
  type ToolHandler = (args: {
    cashflowMonth?: string,
    transactionDate?: string,
    businessName?: string,
    fetchedAtFrom?: string,
    fetchedAtTo?: string,
  }) => Promise<{ isError?: boolean, content: { type: string, text: string }[] }>;

  function captureHandler(): ToolHandler {
    let handler: ToolHandler | undefined;
    const fakeServer = {
      registerTool: (_name: string, _config: unknown, h: ToolHandler) => {
        handler = h;
      },
    } as unknown as McpServer;
    registerTransactionsTool(fakeServer);
    return handler!;
  }

  it('rejects a businessName-only call before hitting the network', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const handler = captureHandler();
    const result = await handler({ businessName: 'restaurant' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('cashflowMonth');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('accepts a fetchedAtFrom-only call', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(
      '{"transactions":[]}', { status: 200 },
    ));
    process.env.RISEUP_PAT = VALID_TOKEN;
    try {
      const result = await captureHandler()({ fetchedAtFrom: '2026-06-15 08:30:00.000' });
      expect(result.isError).toBeUndefined();
      expect(String(fetchSpy.mock.calls[0][0])).toContain('/api/external/transactions?fetchedAtFrom=2026-06-15+08%3A30%3A00.000');
    } finally {
      delete process.env.RISEUP_PAT;
    }
  });

  it('rejects a fetchedAtTo-only call before hitting the network', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const result = await captureHandler()({ fetchedAtTo: '2026-06-15 08:30:00.000', businessName: 'restaurant' });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('fetchedAtTo alone is not enough');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects a no-filter call before hitting the network', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch');
    const handler = captureHandler();
    const result = await handler({});
    expect(result.isError).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('get_transactions input schema', () => {
  type Field = { safeParse: (value: unknown) => { success: boolean } };

  // The schema the tool is registered with - what an MCP client's arguments are validated against.
  function registeredInputSchema(): Record<string, Field> {
    let inputSchema: Record<string, Field> | undefined;
    const fakeServer = {
      registerTool: (_name: string, config: { inputSchema: Record<string, Field> }) => {
        inputSchema = config.inputSchema;
      },
    } as unknown as McpServer;
    registerTransactionsTool(fakeServer);
    return inputSchema!;
  }

  describe.each(['fetchedAtFrom', 'fetchedAtTo'])('%s', field => {
    const accepts = (value: unknown) => registeredInputSchema()[field].safeParse(value).success;

    it.each([
      '2026-06-15 08:30:00.000',
      '2026-01-01 00:00:00.000',
      '2026-12-31 23:59:59.999',
    ])('accepts %s', value => {
      expect(accepts(value)).toBe(true);
    });

    it('is optional', () => {
      expect(accepts(undefined)).toBe(true);
    });

    it.each([
      ['an ISO value with T and Z', '2026-06-15T08:30:00.000Z'],
      ['an ISO value with T and an offset, as fetchedAt is returned', '2026-06-15T11:30:12.345+03:00'],
      ['an offset after the time', '2026-06-15 08:30:00.000+03:00'],
      ['missing milliseconds', '2026-06-15 08:30:00'],
      ['too few millisecond digits', '2026-06-15 08:30:00.00'],
      ['a date only', '2026-06-15'],
      ['month 13', '2026-13-15 08:30:00.000'],
      ['month 00', '2026-00-15 08:30:00.000'],
      ['day 32', '2026-06-32 08:30:00.000'],
      ['day 00', '2026-06-00 08:30:00.000'],
      ['hour 24', '2026-06-15 24:00:00.000'],
      ['minute 60', '2026-06-15 08:60:00.000'],
      ['second 60', '2026-06-15 08:30:60.000'],
      ['surrounding spaces', ' 2026-06-15 08:30:00.000 '],
      ['an empty string', ''],
      ['a number', 20260615],
    ])('rejects %s', (_label, value) => {
      expect(accepts(value)).toBe(false);
    });
  });
});
