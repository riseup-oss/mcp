import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CONVERSATION_ID_HEADER } from '../src/client.js';
import { registerAllTools } from '../src/tools/all-tools.js';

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
  it('is a required parameter of every tool, with the rule in its own description', async () => {
    const { tools } = await (await connectedClient()).listTools();
    expect(tools.length).toBeGreaterThanOrEqual(20);
    tools.forEach(tool => {
      expect(tool.inputSchema.required).toContain('conversation_id');
      const param = (tool.inputSchema.properties as Record<string, { description?: string }>).conversation_id;
      expect(param?.description).toContain('send unchanged in every RiseUp tool call of that conversation');
    });
  });

  it('is sent to the API in the conversation id header, not as a parameter of the call', async () => {
    const fetchSpy = mockFetch({ budgetDate: '2026-12', envelopes: [], excluded: [] });
    const client = await connectedClient();
    const result = await client.callTool({ name: 'get_budget', arguments: { date: 'current', conversation_id: CONVERSATION_ID } }) as ToolResult;
    expect(result.isError).toBeFalsy();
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
    ['missing', { date: 'current' }],
    ['too short', { date: 'current', conversation_id: 'abc' }],
    ['with other characters', { date: 'current', conversation_id: 'my conversation id' }],
  ])('refuses a call whose conversation_id is %s, without calling the API', async (_case, args) => {
    const fetchSpy = mockFetch();
    const client = await connectedClient();
    const result = await client.callTool({ name: 'get_budget', arguments: args }).catch((error: Error) => ({ isError: true, content: [{ text: error.message }] })) as ToolResult;
    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('conversation_id is needed');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
