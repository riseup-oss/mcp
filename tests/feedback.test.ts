import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { RiseupApiError, type RiseupClientConfig, riseupPost } from '../src/client.js';
import {
  BLOCKED_MESSAGE, FEEDBACK_TOOL_NAMES, feedbackInputSchema, type FeedbackInput, platformOf, RATE_LIMITED_MESSAGE, RECEIVED_MESSAGE, registerFeedbackTool, sendFeedback,
} from '../src/tools/feedback.js';
import { registerAllTools } from '../src/tools/all-tools.js';

const VALID_TOKEN = 'riseup_pat_TEST_FIXTURE_not_a_real_token';
const CONFIG: RiseupClientConfig = { pat: VALID_TOKEN, apiBase: 'http://localhost:3000' };
const INPUT: FeedbackInput = {
  source: 'agent',
  kind: 'bug',
  category: 'unexpected_data',
  impact: 'worked_around',
  tool_name: 'get_budget',
  user_goal: 'plan next month',
  feedback_text: 'get_budget returned the same transaction in two cashflow months.',
};

function mockResponse(status: number, body: unknown, headers: Record<string, string> = {}) {
  return jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(JSON.stringify(body), { status, headers }));
}

const schema = z.object(feedbackInputSchema);

beforeEach(() => {
  jest.restoreAllMocks();
});

describe('send_riseup_feedback input', () => {
  it('accepts a full input and a minimal one', () => {
    expect(schema.safeParse(INPUT).success).toBe(true);
    expect(schema.safeParse({ source: 'user', kind: 'feedback', category: 'product_opinion', feedback_text: 'a'.repeat(20) }).success).toBe(true);
  });

  it('needs feedback_text of 20 to 2000 characters, and leaves code characters to the API, which makes them spaces', () => {
    expect(schema.safeParse({ ...INPUT, feedback_text: 'too short' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, feedback_text: 'a'.repeat(2001) }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, feedback_text: `${INPUT.feedback_text} <b>` }).success).toBe(true);
    expect(schema.safeParse({ ...INPUT, feedback_text: `${INPUT.feedback_text} 50/30/20` }).success).toBe(true);
    expect(schema.safeParse({ ...INPUT, user_goal: 'split 50/30/20' }).success).toBe(true);
  });

  it('trims the texts, so blank padding is not counted', () => {
    expect(schema.safeParse({ ...INPUT, feedback_text: ' '.repeat(25) }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, user_goal: '   ' }).success).toBe(false);
    expect(schema.parse({ ...INPUT, feedback_text: `  ${INPUT.feedback_text}\n` }).feedback_text).toBe(INPUT.feedback_text);
  });

  it('accepts only the known values', () => {
    expect(schema.safeParse({ ...INPUT, source: 'mcp_agent' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, category: 'billing' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, impact: 'annoyed' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, tool_name: 'get_everything' }).success).toBe(false);
  });
});

describe('platformOf', () => {
  it.each([
    ['claude-ai', 'claude'], ['claude-code', 'claude'], ['Claude Desktop', 'claude'], ['openai-mcp', 'openai'], ['codex-mcp-client', 'openai'],
    ['cursor-vscode', 'cursor'], ['gemini-cli-mcp-client', 'gemini'], ['MyCo Desktop', 'myco'], ['Zed', 'zed'], ['My <App>/v2', 'my-app-v2'],
  ])('%s is %s', (name, platform) => {
    expect(platformOf(name)).toBe(platform);
  });

  it('is nothing without a name, and an unknown name is cut to 50 characters', () => {
    expect(platformOf(undefined)).toBeUndefined();
    expect(platformOf('')).toBeUndefined();
    expect(platformOf('קלוד!')).toBeUndefined();
    expect(platformOf('x'.repeat(80))).toHaveLength(50);
  });
});

describe('sendFeedback', () => {
  it('POSTs the input as JSON to /api/external/feedback with the Bearer token', async () => {
    const fetchSpy = mockResponse(200, { status: 'received' });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toEqual({ status: 'received', message: RECEIVED_MESSAGE });
    expect(fetchSpy).toHaveBeenCalledWith('http://localhost:3000/api/external/feedback', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify(INPUT),
      headers: expect.objectContaining({ Authorization: `Bearer ${VALID_TOKEN}`, 'Content-Type': 'application/json' }),
    }));
  });

  it('is rate_limited on the daily feedback limit: a 429 whose body says rate_limited', async () => {
    mockResponse(429, { status: 'rate_limited' });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toEqual({ status: 'rate_limited', message: RATE_LIMITED_MESSAGE });
  });

  it('is rejected, with the wait, on the general request limit: any other 429', async () => {
    mockResponse(429, { error: 'rate_limit_exceeded', window: 'minute', retryAfterSeconds: 12 }, { 'Retry-After': '12' });
    const throttled = await sendFeedback(INPUT, CONFIG);
    expect(throttled.status).toBe('rejected');
    expect(throttled.message).toContain('general request limit for this token was reached (per minute)');
    expect(throttled.message).toContain('after 12 seconds');
    expect(throttled.message).not.toBe(RATE_LIMITED_MESSAGE);

    mockResponse(429, { error: 'rate_limit_exceeded', window: 'day', retryAfterSeconds: 3600 });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'rejected', message: expect.stringContaining('after 3600 seconds') });

    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }));
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'rejected', message: expect.stringContaining('once more later') });
  });

  it('keeps the error body and the retry wait on RiseupApiError', async () => {
    mockResponse(429, { error: 'rate_limit_exceeded', window: 'minute', retryAfterSeconds: 12 }, { 'Retry-After': '30' });
    await expect(riseupPost(CONFIG, '/api/external/feedback', INPUT)).rejects.toMatchObject({
      status: 429, body: { error: 'rate_limit_exceeded', window: 'minute', retryAfterSeconds: 12 }, retryAfterSeconds: 30,
    });
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('<html>', { status: 502 }));
    const notJson = await riseupPost(CONFIG, '/api/external/feedback', INPUT).catch((e: unknown) => e);
    expect(notJson).toBeInstanceOf(RiseupApiError);
    expect(notJson).toMatchObject({ status: 502, body: undefined, retryAfterSeconds: undefined });
  });

  it('is rejected, with the reason, on any other 4xx', async () => {
    mockResponse(400, { status: 'rejected' });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'rejected', message: expect.stringContaining('RiseUp API 400') });
    mockResponse(422, { status: 'rejected' });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'rejected', message: expect.stringContaining('not saved') });
  });

  it('is unconfirmed, with no resend, when the report may have been saved: a 5xx, a network error or an unreadable success', async () => {
    mockResponse(502, { status: 'rejected' });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'unconfirmed', message: expect.stringContaining('Don\'t send it again') });
    mockResponse(500, {});
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'unconfirmed' });
    jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'unconfirmed', message: expect.stringContaining('Network error') });
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'unconfirmed' });
  });

  it('throws on a rejected token, like every other tool', async () => {
    mockResponse(401, {});
    await expect(sendFeedback(INPUT, CONFIG)).rejects.toThrow('RiseUp PAT was rejected (401)');
  });

  it('is rejected on a 403 (e.g. a WAF block of the text), without saying the token lacks a scope', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('<html>Request blocked</html>', { status: 403 }));
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toEqual({ status: 'rejected', message: BLOCKED_MESSAGE });
    mockResponse(403, { error: 'missing_scope', required: 'budget:read', availableOnToken: [] });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toEqual({ status: 'rejected', message: BLOCKED_MESSAGE });
  });
});

describe('send_riseup_feedback tool handler', () => {
  type Handler = (input: FeedbackInput) => Promise<{ isError?: boolean, content: { text: string }[] }>;

  function handler(clientName?: string): Handler {
    let captured: Handler | undefined;
    registerFeedbackTool({
      registerTool: (_name: string, _cfg: unknown, h: Handler) => { captured = h; },
      server: { getClientVersion: () => (clientName ? { name: clientName, version: '1.0.0' } : undefined) },
    } as unknown as McpServer);
    return captured as Handler;
  }

  it('sends the AI app\'s platform from the MCP handshake, and none when the app gave no name', async () => {
    const fetchSpy = mockResponse(200, { status: 'received' });
    await handler('claude-code')(INPUT);
    expect(fetchSpy.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ ...INPUT, platform: 'claude' }));
    mockResponse(200, { status: 'received' });
    await handler()(INPUT);
    expect(fetchSpy.mock.calls[1]?.[1]?.body).toBe(JSON.stringify(INPUT));
  });

  const savedEnv = { RISEUP_PAT: process.env.RISEUP_PAT, RISEUP_API_BASE: process.env.RISEUP_API_BASE };

  beforeEach(() => {
    process.env.RISEUP_PAT = VALID_TOKEN;
    process.env.RISEUP_API_BASE = CONFIG.apiBase;
  });

  afterAll(() => {
    Object.entries(savedEnv).forEach(([key, value]) => {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    });
  });

  it('returns the status and message, flagged as an error only when rejected or unconfirmed', async () => {
    mockResponse(200, { status: 'received' });
    const ok = await handler()(INPUT);
    expect(ok.isError).toBeUndefined();
    expect(JSON.parse(ok.content[0]?.text ?? '')).toEqual({ status: 'received', message: RECEIVED_MESSAGE });

    expect(JSON.parse(ok.content[0]?.text ?? '')).not.toHaveProperty('error');

    mockResponse(429, { status: 'rate_limited' });
    const limited = await handler()(INPUT);
    expect(limited.isError).toBeUndefined();
    const limitedBody = JSON.parse(limited.content[0]?.text ?? '');
    expect(limitedBody).toEqual({ status: 'rate_limited', message: limitedBody.message, error: limitedBody.message });

    mockResponse(400, {});
    const rejected = await handler()(INPUT);
    expect(rejected.isError).toBe(true);
    const rejectedBody = JSON.parse(rejected.content[0]?.text ?? '');
    expect(rejectedBody.status).toBe('rejected');
    expect(rejectedBody.error).toBe(rejectedBody.message);

    mockResponse(500, {});
    const unconfirmed = await handler()(INPUT);
    expect(unconfirmed.isError).toBe(true);
    expect(JSON.parse(unconfirmed.content[0]?.text ?? '').status).toBe('unconfirmed');
  });
});

describe('send_riseup_feedback tool_name', () => {
  function registeredTools(isBusinessCustomer: boolean | undefined): string[] {
    const registered: string[] = [];
    registerAllTools({ registerTool: (name: string) => { registered.push(name); } } as unknown as McpServer, isBusinessCustomer);
    return registered;
  }

  it('lists every tool the server registers for a business customer or for any other customer, itself included', () => {
    const registered = new Set([...registeredTools(false), ...registeredTools(true)]);
    expect([...FEEDBACK_TOOL_NAMES].sort()).toEqual([...registered].sort());
  });

  it('a customer gets one prediction tool: a business customer its own, any other customer the other one', () => {
    const [regular, business] = ['get_future_bank_balances_prediction', 'get_future_bank_balances_prediction_for_business_customers'];
    const onlyIn = (tools: string[], others: string[]) => tools.filter(tool => !others.includes(tool));
    expect(onlyIn(registeredTools(false), registeredTools(true))).toEqual([regular]);
    expect(onlyIn(registeredTools(true), registeredTools(false))).toEqual([business]);
    expect(registeredTools(true)).toHaveLength(registeredTools(false).length);
  });

  it('a customer whose kind is not known gets both prediction tools', () => {
    expect([...registeredTools(undefined)].sort()).toEqual([...FEEDBACK_TOOL_NAMES].sort());
  });
});
