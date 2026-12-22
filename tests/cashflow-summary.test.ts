import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { type RiseupClientConfig } from '../src/client.js';
import { fetchCashflowSummary } from '../src/tools/cashflow-summary.js';

const CONFIG: RiseupClientConfig = { pat: 'riseup_pat_TEST_FIXTURE_not_a_real_token', apiBase: 'http://localhost:3000' };

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('fetchCashflowSummary', () => {
  it.each([
    [{ fromMonth: '2026-01', toMonth: '2026-05' }, '?fromMonth=2026-01&toMonth=2026-05'],
    [{ fromMonth: '2026-01', toMonth: '2026-05', includeCategories: false }, '?fromMonth=2026-01&toMonth=2026-05'],
    [{ fromMonth: '2026-01', toMonth: '2026-05', includeCategories: true }, '?fromMonth=2026-01&toMonth=2026-05&includeCategories=true'],
  ])('calls the endpoint for %j', async (input, query) => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify({ months: [] }), { status: 200 }));
    await expect(fetchCashflowSummary(input, CONFIG)).resolves.toEqual({ months: [] });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(`http://localhost:3000/api/external/cashflow-summary${query}`);
  });
});
