import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';

// Tools that were renamed. An AI app can keep the tools list it already has for a while and go on calling the old
// name. Such a call is served as a call to the new name. The old names are not in tools/list.
// Temporary: remove a name once the AI apps have the new list.
export const RETIRED_TOOL_NAMES: ReadonlyMap<string, string> = new Map([
  ['get_future_bank_balances_prediction', 'get_future_bank_balances_prediction_for_private_customers'],
]);

// A JSON-RPC message, with the retired tool name of a tools/call replaced
export function renameRetiredTool<Message>(message: Message): Message {
  const { method, params } = (message ?? {}) as { method?: unknown, params?: { name?: unknown } };
  const name = method === 'tools/call' && typeof params?.name === 'string' ? RETIRED_TOOL_NAMES.get(params.name) : undefined;
  return name ? { ...message, params: { ...params, name } } : message;
}

// Serves the calls that arrive on a connected transport (the server set its onmessage) under the tools' current names
export function serveRetiredToolNames(transport: Transport): void {
  const { onmessage } = transport;
  transport.onmessage = (message, extra) => onmessage?.(renameRetiredTool(message), extra);
}
