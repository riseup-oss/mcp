#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAllTools } from './tools/all-tools.js';
import { SERVER_INSTRUCTIONS } from './tools/customer-type.js';
import { serveRetiredToolNames } from './tools/retired-tools.js';

const server = new McpServer({
  name: 'riseup-mcp',
  version: '0.12.0',
}, { instructions: SERVER_INSTRUCTIONS });

registerAllTools(server);

const transport = new StdioServerTransport();
await server.connect(transport);
serveRetiredToolNames(transport);
