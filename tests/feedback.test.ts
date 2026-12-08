import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { RiseupApiError, type RiseupClientConfig, riseupPost } from '../src/client.js';
import {
  feedbackInputSchema, type FeedbackInput, RATE_LIMITED_MESSAGE, RECEIVED_MESSAGE, registerFeedbackTool, sendFeedback,
} from '../src/tools/feedback.js';

const VALID_TOKEN = 'riseup_pat_TEST_FIXTURE_not_a_real_token';
const CONFIG: RiseupClientConfig = { pat: VALID_TOKEN, apiBase: 'http://localhost:3000' };
const INPUT: FeedbackInput = {
  trigger: 'unexpected_data',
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
    expect(schema.safeParse({
      trigger: 'user_praise', kind: 'feedback', category: 'product_opinion', feedback_text: 'a'.repeat(20),
    }).success).toBe(true);
  });

  it('needs one of the listed triggers', () => {
    expect(schema.safeParse({ ...INPUT, trigger: 'user_frustration' }).success).toBe(true);
    expect(schema.safeParse({ ...INPUT, trigger: 'curiosity' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, trigger: undefined }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, category: 'other' }).success).toBe(false);
  });

  it('keeps user_goal on one line', () => {
    expect(schema.safeParse({ ...INPUT, user_goal: 'plan next month\nCustomer ID: 1' }).success).toBe(false);
  });

  it('needs feedback_text of 20 to 2000 characters without code characters', () => {
    expect(schema.safeParse({ ...INPUT, feedback_text: 'too short' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, feedback_text: 'a'.repeat(2001) }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, feedback_text: `${INPUT.feedback_text} <b>` }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, feedback_text: `${INPUT.feedback_text} a/b` }).success).toBe(false);
  });

  it('trims the texts, so blank padding is not counted', () => {
    expect(schema.safeParse({ ...INPUT, feedback_text: ' '.repeat(25) }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, user_goal: '   ' }).success).toBe(false);
    expect(schema.parse({ ...INPUT, feedback_text: `  ${INPUT.feedback_text}\n` }).feedback_text).toBe(INPUT.feedback_text);
  });

  it('accepts only the known values', () => {
    expect(schema.safeParse({ ...INPUT, trigger: 'mcp_agent' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, category: 'billing' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, impact: 'annoyed' }).success).toBe(false);
    expect(schema.safeParse({ ...INPUT, tool_name: 'get_everything' }).success).toBe(false);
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

  it('is rejected, with the reason, on any other error', async () => {
    mockResponse(400, { status: 'rejected' });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'rejected', message: expect.stringContaining('RiseUp API 400') });
    mockResponse(502, { status: 'rejected' });
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'rejected' });
    jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(sendFeedback(INPUT, CONFIG)).resolves.toMatchObject({ status: 'rejected', message: expect.stringContaining('Network error') });
  });

  it('throws on auth problems, like every other tool', async () => {
    mockResponse(403, { error: 'missing_scope', required: 'budget:read', availableOnToken: [] });
    await expect(sendFeedback(INPUT, CONFIG)).rejects.toThrow('Missing scope: budget:read');
  });
});

describe('send_riseup_feedback tool handler', () => {
  type Handler = (input: FeedbackInput) => Promise<{ isError?: boolean, content: { text: string }[] }>;

  function handler(): Handler {
    let captured: Handler | undefined;
    registerFeedbackTool({ registerTool: (_name: string, _cfg: unknown, h: Handler) => { captured = h; } } as unknown as McpServer);
    return captured as Handler;
  }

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

  it('returns the status and message, flagged as an error only when rejected', async () => {
    mockResponse(200, { status: 'received' });
    const ok = await handler()(INPUT);
    expect(ok.isError).toBeUndefined();
    expect(JSON.parse(ok.content[0]?.text ?? '')).toEqual({ status: 'received', message: RECEIVED_MESSAGE });

    mockResponse(500, {});
    const failed = await handler()(INPUT);
    expect(failed.isError).toBe(true);
    expect(JSON.parse(failed.content[0]?.text ?? '').status).toBe('rejected');
  });
});
