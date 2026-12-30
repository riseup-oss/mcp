import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAllTools } from '../src/tools/all-tools.js';
import { renameRetiredTool, serveRetiredToolNames } from '../src/tools/retired-tools.js';

const OLD = 'get_future_bank_balances_prediction';
const NEW = 'get_future_bank_balances_prediction_for_private_customers';
const ORIGINAL_ENV = { ...process.env };
const ARGUMENTS = { futureDateForPrediction: '2027-01-31', conversation_id: '0190a5e2-7c1b-7000-8000-000000000001' };

type ToolResult = { isError?: boolean, content: { text: string }[] };

// The whole server, connected like index.ts connects it
async function connectedClient(): Promise<Client> {
  const server = new McpServer({ name: 'riseup-mcp', version: 'test' });
  registerAllTools(server);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await server.connect(serverTransport);
  serveRetiredToolNames(serverTransport);
  await client.connect(clientTransport);
  return client;
}

describe('retired tool names', () => {
  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    jest.restoreAllMocks();
  });

  it('serves a call to the old prediction tool name as the private customers tool, and does not list the old name', async () => {
    process.env.RISEUP_PAT = 'riseup_pat_TEST_FIXTURE_not_a_real_token';
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ balances: [] }), { status: 200 }));
    const client = await connectedClient();

    const [oldResult, newResult] = await Promise.all([OLD, NEW].map(name => client.callTool({ name, arguments: ARGUMENTS }) as Promise<ToolResult>));
    expect(oldResult.isError).toBeFalsy();
    expect(oldResult).toEqual(newResult);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe(String(fetchSpy.mock.calls[1]?.[0]));

    const names = (await client.listTools()).tools.map(tool => tool.name);
    expect(names).toContain(NEW);
    expect(names).not.toContain(OLD);
  });

  it('leaves every other message as it is', () => {
    const call = (name: unknown, method = 'tools/call') => ({ jsonrpc: '2.0', id: 1, method, params: { name } });
    expect(renameRetiredTool(call(OLD))).toEqual(call(NEW));
    [call(NEW), call('get_budget'), call(OLD, 'tools/list'), call('constructor'), call(7), { method: 'tools/call' }, null, undefined]
      .forEach(message => expect(renameRetiredTool(message)).toBe(message));
  });
});
