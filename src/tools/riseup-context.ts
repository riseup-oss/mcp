import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { loadConfigFromEnv, riseupGet, RiseupApiError, type RiseupClientConfig } from '../client.js';
import { jsonToolResult } from './tool-result.js';

export const RISEUP_CONTEXT_DESCRIPTION = `Get RiseUp's context: RiseUp's own knowledge of how its cashflow works and how to read the customer's financial data — what the other RiseUp tools' data means and how to reason about the cashflow and the bank balance.

When to call: once, at the start of a conversation, right after get_customer_type and before the other RiseUp tools, whenever the user wants to know their financial state, to understand their cashflow, or when RiseUp's knowledge would help you understand the customer's cashflow and balance better. Then use the other RiseUp tools for the customer's data and read it in light of this context.

No input parameters besides \`conversation_id\`. The context is general RiseUp knowledge, the same for every customer: it holds no customer data, so it never answers a question about the customer's own numbers. It rarely changes, so call it once per conversation and reuse the answer — don't call it again before each tool. Limit: 20 calls per customer per day.

Response shape:
{
  riseup_context: string,   // RiseUp's context, as text
  _meta: { source: "riseup-external-api", tokenRef: string }
}`;

export const RISEUP_CONTEXT_DAILY_LIMIT_MESSAGE = 'The daily limit of get_riseup_context calls for this customer was reached. Don\'t retry today. Continue the user\'s task with the other RiseUp tools and their own descriptions.';

// A 429 whose body says riseup_context_daily_limit is this tool's own daily limit: an error that says not to retry.
// Any other 429 is the API's general per-token request limit (docs/rate-limits.md) and is thrown as is.
export async function fetchRiseupContext(config: RiseupClientConfig): Promise<unknown> {
  try {
    return await riseupGet(config, '/api/external/riseup-context');
  } catch (e) {
    if (e instanceof RiseupApiError && e.status === 429 && (e.body as { error?: unknown } | null)?.error === 'riseup_context_daily_limit') {
      // The API's own message is left out, so the tool's error is this one (it also says to continue with the other tools).
      throw new RiseupApiError(429, RISEUP_CONTEXT_DAILY_LIMIT_MESSAGE, { error: 'riseup_context_daily_limit' });
    }
    throw e;
  }
}

export function registerRiseupContextTool(server: McpServer): void {
  server.registerTool(
    'get_riseup_context',
    { description: RISEUP_CONTEXT_DESCRIPTION, inputSchema: {} },
    async () => jsonToolResult(await fetchRiseupContext(loadConfigFromEnv())),
  );
}
