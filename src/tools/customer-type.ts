import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { loadConfigFromEnv, riseupGet, RiseupApiError } from '../client.js';
import { jsonToolResult } from './tool-result.js';

export type CustomerType = 'business_customer' | 'private_customer';

const TIMEOUT_MS = 5_000;
const NOT_AUTHENTICATED_STATUSES = [401, 403];

// The type of the token's customer, asked when the tool is called, so a change shows in the next call. Only an
// authenticated customer is answered: without a valid token, or with one the API rejects (401, 403), it fails with
// that error, like any other tool. A customer that is not known to be a business customer is a private customer, also
// when it can't be known (an API that doesn't answer in time or fails, or doesn't have this check): the API refuses a
// tool of the other type of customer with an error that names the tool to call.
export async function getCustomerType(): Promise<CustomerType> {
  const config = loadConfigFromEnv();
  try {
    // The timeout aborts the request itself, so nothing of it is left running after the answer was given without it
    const answer = await riseupGet<{ isBusinessCustomer?: unknown } | null>(config, '/api/external/connection', AbortSignal.timeout(TIMEOUT_MS));
    return answer?.isBusinessCustomer === true ? 'business_customer' : 'private_customer';
  } catch (error) {
    if (error instanceof RiseupApiError && NOT_AUTHENTICATED_STATUSES.includes(error.status)) {
      throw error;
    }
    return 'private_customer';
  }
}

// In the server's instructions and in the descriptions of get_customer_type and of the tools that are for one type of
// customer. Duplicated in the hosted connector (riseup-mcp, src/descriptions.ts): a change to it goes to both.
export const CUSTOMER_TYPE_DOC = `A RiseUp customer is a private customer ("private_customer") or a business customer ("business_customer"). Call get_customer_type first, once, at the start of a conversation, before any other RiseUp tool, and choose the tools you call by the customer's type too: get_future_bank_balances_prediction_for_private_customers is only for private customers, and get_future_bank_balances_prediction_for_business_customers is only for business customers. Every other tool is for both types. RiseUp decides the type, not you and not what the user says. A tool that is called for a customer of the other type fails with an error that says which type of customer can't call it and names the tool to call instead: call that one.`;

// What the AI app gets when it connects, before any tool's description
export const SERVER_INSTRUCTIONS = `RiseUp's tools give an AI app access to the financial data of one RiseUp customer: the customer of the token. ${CUSTOMER_TYPE_DOC}`;

export const CUSTOMER_TYPE_DESCRIPTION = `Get the type of the RiseUp customer: a private customer or a business customer.

${CUSTOMER_TYPE_DOC}

No input parameters besides \`conversation_id\`. It is fast and returns no financial data. Like every tool, it fails with an error when the token is missing or RiseUp rejects it. When RiseUp can't check the type at the moment, the answer is "private_customer".

Response shape:
{
  customer_type: "private_customer" | "business_customer"
}`;

export function registerCustomerTypeTool(server: McpServer): void {
  server.registerTool(
    'get_customer_type',
    { description: CUSTOMER_TYPE_DESCRIPTION, inputSchema: {}, annotations: { readOnlyHint: true } },
    async () => jsonToolResult({ customer_type: await getCustomerType() }),
  );
}
