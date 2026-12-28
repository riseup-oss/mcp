import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { conversationContext } from '../client.js';

// Every tool takes a required conversation_id: an id the AI app creates once per conversation with the user and sends
// with every call, so RiseUp can read the calls of one conversation together. It is sent to the API in the
// X-Riseup-Conversation-Id header (see client.ts), never as a parameter of the call itself.
// Duplicated in RiseUp's hosted connector, like the tools' descriptions: a change here goes to both.

const CONVERSATION_ID_NEEDED = 'conversation_id is needed: an id you create once per conversation with the user (a random UUID is best) and send in every RiseUp'
  + ' tool call of that conversation. 8 to 64 characters: letters, digits, "-" or "_"';

// The whole rule is in the parameter's own description, once per tool. A missing id and a malformed one get the same message.
export const CONVERSATION_ID_DOC = 'Required. An id you create once, at the start of the conversation with the user (a random UUID is best),'
  + ' and send unchanged in every RiseUp tool call of that conversation: don\'t create a new one per call, and don\'t reuse one from another'
  + ' conversation. 8 to 64 characters: letters, digits, "-" or "_". It only groups the calls of one conversation for RiseUp: no personal details in it.';

export const CONVERSATION_ID = z.string({ error: CONVERSATION_ID_NEEDED }).regex(/^[A-Za-z0-9_-]{8,64}$/, { message: CONVERSATION_ID_NEEDED })
  .describe(CONVERSATION_ID_DOC);

type ToolConfig = { inputSchema?: Record<string, unknown> };
type ToolHandler = (args: Record<string, unknown>, ...rest: unknown[]) => Promise<unknown>;

// A server whose every tool has the conversation_id parameter: it is added to the tool's input, and the tool's own
// handler runs without it, in the context of that conversation. Everything but registerTool is the
// given server's own.
export function withConversationId(server: McpServer): McpServer {
  const registerTool = (name: string, config: ToolConfig, handler: ToolHandler) => {
    const inConversation: ToolHandler = ({ conversation_id: conversationId, ...args }, ...rest) => (
      conversationContext.run(conversationId as string, () => handler(args, ...rest))
    );
    const withParam = { ...config, inputSchema: { ...config.inputSchema, conversation_id: CONVERSATION_ID } };
    return (server.registerTool as (...args: unknown[]) => unknown)(name, withParam, inConversation);
  };
  return Object.create(server, { registerTool: { value: registerTool } }) as McpServer;
}
