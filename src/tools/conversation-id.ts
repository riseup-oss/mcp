import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { conversationContext } from '../client.js';
import type { ToolResult } from './tool-result.js';

// Every tool asks for a conversation_id: an id the AI app creates once per conversation with the user and sends
// with every call, so RiseUp can read the calls of one conversation together. The tools list says it is mandatory, but
// a call without a valid one is served, and its result asks for one (CONVERSATION_ID_REMINDER): the AI app may not
// have sent it although the list says so, or may use a tools list it saved before the parameter existed.
// It is sent to the API in the X-Riseup-Conversation-Id header (see client.ts), never as a parameter of the call itself.
// The texts are duplicated in RiseUp's hosted connector, like the tools' descriptions: a change here goes to both.

// The API accepts the same format only
const CONVERSATION_ID_FORMAT = /^[A-Za-z0-9_-]{8,64}$/;

// The whole rule, in the same words in the tool's description, the parameter's description and the reminder. It has no
// example value: an AI app may copy one as it is, and then unrelated conversations would share an id.
export const CONVERSATION_ID_DOC = 'conversation_id is mandatory in every call: a string of 8 to 64 characters (only letters, digits, "-" and "_"), such as a UUID,'
  + ' a hash or any other string you choose. Send the same one in every RiseUp tool call of this conversation, and a different one in every other'
  + ' conversation, so don\'t make it only from the date and time. No personal details in it.';

// Added to the result of a call without a valid id. A missing id and a malformed one get the same text.
export const CONVERSATION_ID_REMINDER = 'Note from RiseUp: this call came without a valid conversation_id. Create one now and send it in every following RiseUp'
  + ` tool call of this conversation, even if the tool's parameters don't list it. ${CONVERSATION_ID_DOC} If this call succeeded, don't repeat it for that.`;

// Published in the tools list as a required string of this format, but accepts anything: the SDK refuses a call whose
// input doesn't pass, before the tool runs. `catch` lets the parameter be left out while it is listed as required.
export const CONVERSATION_ID = z.unknown().catch(undefined)
  .meta({ type: 'string', pattern: CONVERSATION_ID_FORMAT.source, description: CONVERSATION_ID_DOC });

type ToolConfig = { description?: string, inputSchema?: Record<string, unknown> };
type ToolHandler = (args: Record<string, unknown>, ...rest: unknown[]) => Promise<ToolResult>;

// After the first paragraph, which says what the tool does: some AI apps cut a long description (Claude Code at 2,048 characters).
function withConversationIdDoc(description = ''): string {
  const [purpose, ...rest] = description.split('\n\n');
  return [purpose, CONVERSATION_ID_DOC, ...rest].join('\n\n');
}

// A server whose every tool has the conversation_id parameter: it is added to the tool's input and description, and the
// tool's own handler runs without it, in the context of that conversation. The result of a call without a valid id gets
// the reminder as a text of its own, after the tool's answer. Everything but registerTool is the given server's own.
export function withConversationId(server: McpServer): McpServer {
  const registerTool = (name: string, config: ToolConfig, handler: ToolHandler) => {
    const inConversation: ToolHandler = async ({ conversation_id: sent, ...args }, ...rest) => {
      const conversationId = typeof sent === 'string' && CONVERSATION_ID_FORMAT.test(sent) ? sent : undefined;
      const result = await conversationContext.run(conversationId, () => handler(args, ...rest));
      return conversationId ? result : { ...result, content: [...result.content, { type: 'text', text: CONVERSATION_ID_REMINDER }] };
    };
    const withParam = {
      ...config,
      description: withConversationIdDoc(config.description),
      inputSchema: { ...config.inputSchema, conversation_id: CONVERSATION_ID },
    };
    return (server.registerTool as (...args: unknown[]) => unknown)(name, withParam, inConversation);
  };
  return Object.create(server, { registerTool: { value: registerTool } }) as McpServer;
}
