import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { RiseupApiError } from '../client.js';

export type ToolResult = { isError?: boolean, content: { type: 'text', text: string }[] };

// MCP tool results are returned as pretty-printed JSON text — the shape every
// RiseUp tool description documents.
export function jsonToolResult(result: unknown): { content: { type: 'text', text: string }[] } {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(result, null, 2),
      },
    ],
  };
}

// What a failed tool call returns: marked as an error, with a JSON body that always has an `error` field saying what
// the problem was, so a failure is never read as "no data". A result without an `error` field is a successful one.
// The same shape as the hosted connector's: `error` is the explanation, and for an answer of the RiseUp API there are
// also its short error `code` (e.g. missing_scope), the HTTP `status` and the missing `required` scope.
// The explanation is the API's own message (e.g. which parameter to fix), except for a 401 / 403, where the client's
// text says more (the token page, the missing scope and what the token has).
export function errorToolResult(error: unknown): ToolResult {
  if (!(error instanceof RiseupApiError)) {
    return { ...jsonToolResult({ error: error instanceof Error ? error.message : String(error) }), isError: true };
  }
  const api = (error.body ?? {}) as { error?: unknown, message?: unknown, required?: unknown };
  const apiMessage = typeof api.message === 'string' && api.message ? api.message : undefined;
  const isAccessProblem = error.status === 401 || error.status === 403;
  const body = {
    error: isAccessProblem ? error.message : apiMessage ?? error.message,
    ...(typeof api.error === 'string' && api.error ? { code: api.error } : {}),
    status: error.status,
    ...(api.required === undefined ? {} : { required: api.required }),
  };
  return { ...jsonToolResult(body), isError: true };
}

// How to tell "no data" from a failure, in the descriptions of the tools whose empty answers customers ask about.
export const EMPTY_OR_ERROR_DOC = `A result has an \`error\` field only when the call failed: it says what the problem was (e.g. a permission problem, a parameter to fix, too many requests, a temporary server problem), sometimes with \`code\`, \`status\` and \`required\`, and it is not data. A result without an \`error\` field is a successful one: if its data is empty, RiseUp found no data for this customer with these parameters — say that, and don't treat it as a failure or retry it unchanged.`;

type ToolHandler = (...args: unknown[]) => Promise<unknown>;

// A server whose tools answer a failure with errorToolResult instead of throwing. Everything but registerTool is the
// given server's own (the feedback tool reads server.server).
export function withErrorResults(server: McpServer): McpServer {
  const registerTool = (name: string, config: unknown, handler: ToolHandler) => {
    const answering: ToolHandler = async (...args) => {
      try {
        return await handler(...args);
      } catch (error) {
        return errorToolResult(error);
      }
    };
    return (server.registerTool as (...args: unknown[]) => unknown)(name, config, answering);
  };
  return Object.create(server, { registerTool: { value: registerTool } }) as McpServer;
}
