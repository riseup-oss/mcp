import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CONVERSATION_ID_HEADER } from '../src/client.js';
import { registerAllTools } from '../src/tools/all-tools.js';
import { CONVERSATION_ID_DOC, CONVERSATION_ID_REMINDER } from '../src/tools/conversation-id.js';

const VALID_TOKEN = 'riseup_pat_TEST_FIXTURE_not_a_real_token';
const CONVERSATION_ID = '0190a5e2-7c1b-7000-8000-000000000001';
const ORIGINAL_ENV = { ...process.env };

type ToolResult = { isError?: boolean, content: { text: string }[] };

// The whole server, called like an AI app calls it.
async function connectedClient(): Promise<Client> {
  const server = new McpServer({ name: 'riseup-mcp', version: 'test' });
  registerAllTools(server);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function mockFetch(body: unknown = {}) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), { status: 200 }));
}

const headersOf = (fetchSpy: ReturnType<typeof mockFetch>, call = 0) => (fetchSpy.mock.calls[call]?.[1] as { headers: Record<string, string> }).headers;

beforeEach(() => {
  jest.restoreAllMocks();
  process.env.RISEUP_PAT = VALID_TOKEN;
  process.env.RISEUP_API_BASE = 'http://localhost:3000';
});

afterAll(() => {
  process.env = ORIGINAL_ENV;
});

describe('conversation_id', () => {
  it('is listed as a required parameter of every tool, with the rule in the parameter and in the tool\'s own description', async () => {
    const { tools } = await (await connectedClient()).listTools();
    expect(tools.length).toBeGreaterThanOrEqual(20);
    tools.forEach(tool => {
      expect(tool.inputSchema.required).toContain('conversation_id');
      expect(tool.inputSchema.properties?.conversation_id).toEqual({ type: 'string', pattern: '^[A-Za-z0-9_-]{8,64}$', description: CONVERSATION_ID_DOC });
      // Before the 2,048 characters some AI apps cut a description at
      expect(tool.description?.slice(0, 2048)).toContain(CONVERSATION_ID_DOC);
    });
    expect(CONVERSATION_ID_DOC).toContain('mandatory');
  });

  it('is sent to the API in the conversation id header, not as a parameter of the call', async () => {
    const fetchSpy = mockFetch({ budgetDate: '2026-12', envelopes: [], excluded: [] });
    const client = await connectedClient();
    const result = await client.callTool({ name: 'get_budget', arguments: { date: 'current', conversation_id: CONVERSATION_ID } }) as ToolResult;
    expect(result.isError).toBeFalsy();
    expect(result.content).toHaveLength(1);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('http://localhost:3000/api/external/budget/current');
    expect(headersOf(fetchSpy)[CONVERSATION_ID_HEADER]).toBe(CONVERSATION_ID);
  });

  it('is sent by a tool without other parameters, and is not in the body of a tool that posts its input', async () => {
    const fetchSpy = mockFetch({ updated: true, error: null });
    const client = await connectedClient();
    await client.callTool({ name: 'get_loans_data', arguments: { conversation_id: CONVERSATION_ID } });
    expect(headersOf(fetchSpy)[CONVERSATION_ID_HEADER]).toBe(CONVERSATION_ID);

    await client.callTool({
      name: 'change_transactions_category', arguments: { transaction_ids: ['t-1'], category: 'ביגוד', conversation_id: CONVERSATION_ID },
    });
    const posted = fetchSpy.mock.calls[1]?.[1] as { body: string };
    expect(JSON.parse(posted.body)).toEqual({ transaction_ids: ['t-1'], category: 'ביגוד' });
    expect(headersOf(fetchSpy, 1)[CONVERSATION_ID_HEADER]).toBe(CONVERSATION_ID);
  });

  it('keeps each call\'s own id when calls run at the same time', async () => {
    const fetchSpy = mockFetch({});
    const client = await connectedClient();
    const ids = ['conversation-a', 'conversation-b', 'conversation-c'];
    await Promise.all(ids.map(id => client.callTool({ name: 'get_savings_data', arguments: { conversation_id: id } })));
    expect(fetchSpy.mock.calls.map((_call, index) => headersOf(fetchSpy, index)[CONVERSATION_ID_HEADER]).sort()).toEqual(ids);
  });

  it.each([
    ['missing', {}],
    ['null', { conversation_id: null }],
    ['too short', { conversation_id: 'abc' }],
    ['too long', { conversation_id: 'x'.repeat(65) }],
    ['with other characters', { conversation_id: 'my conversation id' }],
    ['not a string', { conversation_id: 12345678 }],
  ])('serves a call whose conversation_id is %s without the header, and its result asks for one', async (_case, args) => {
    const fetchSpy = mockFetch({ budgetDate: '2026-12', envelopes: [], excluded: [] });
    const client = await connectedClient();
    const result = await client.callTool({ name: 'get_budget', arguments: { date: 'current', ...args } }) as ToolResult;
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.content[0]?.text ?? '')).toMatchObject({ budgetDate: '2026-12' });
    expect(result.content.slice(1)).toEqual([{ type: 'text', text: CONVERSATION_ID_REMINDER }]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(CONVERSATION_ID_HEADER in headersOf(fetchSpy)).toBe(false);
  });

  it('is asked for also in the result of a failed call, such as one the API refuses for having no id', async () => {
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
      JSON.stringify({ error: 'missing_conversation_id', message: 'conversation_id is needed' }), { status: 400 },
    ));
    const client = await connectedClient();
    const result = await client.callTool({ name: 'get_budget', arguments: { date: 'current' } }) as ToolResult;
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0]?.text ?? '')).toEqual({ error: 'conversation_id is needed', code: 'missing_conversation_id', status: 400 });
    expect(result.content[1]?.text).toBe(CONVERSATION_ID_REMINDER);
  });

  it('is the only parameter that is not validated', async () => {
    const fetchSpy = mockFetch();
    const client = await connectedClient();
    const result = await client.callTool({ name: 'get_budget', arguments: { conversation_id: CONVERSATION_ID } }) as ToolResult;
    expect(result.isError).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
