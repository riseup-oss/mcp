import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { loadConfigFromEnv, riseupGet, type RiseupClientConfig } from '../client.js';
import { jsonToolResult } from './tool-result.js';

// A version, as every tool that returns version_id explains it.
export const VERSION_DOC = `A version is a completed run of RiseUp's logic for the customer: it can load new transactions from the banks and it recalculates the cashflow, so the data the RiseUp tools return may change from one version to the next. Each version has a version id: an integer that only grows over time for a customer.`;

export const LATEST_VERSION_DESCRIPTION = `Get the id of the customer's latest version. ${VERSION_DOC}

Use it to tell whether the customer's data may have changed since you last read it. After a category change (the change_*_category tools), note the version id before the change; a higher id means a newer version has completed, not that the change is in it: a version that was already running when the change was saved completes without it. So read the data again and check that the change is there. If it isn't, it was still saved: do not send it again; wait for the next version or tell the user it will show soon. It is fast and returns no customer data.

No input parameters besides \`conversation_id\`.

Response shape:
{
  version_id: number | null,                  // the id of the customer's latest completed version, e.g. 3455. null when the customer has no completed version yet
  _meta: { source: "riseup-external-api", tokenRef: string }
}

get_budget and get_transactions return the same version_id with their data, so there is no need to call this tool right before or after them. Limit: 10 calls per customer per minute. To wait for a new version, check a few times with several seconds between the checks, not in a tight loop; if the id still didn't grow, continue without waiting and tell the user the change will show soon.`;

export async function fetchLatestVersion(config: RiseupClientConfig): Promise<unknown> {
  return riseupGet(config, '/api/external/latest-version');
}

export function registerLatestVersionTool(server: McpServer): void {
  server.registerTool(
    'get_latest_version',
    { description: LATEST_VERSION_DESCRIPTION, inputSchema: {}, annotations: { readOnlyHint: true } },
    async () => jsonToolResult(await fetchLatestVersion(loadConfigFromEnv())),
  );
}
