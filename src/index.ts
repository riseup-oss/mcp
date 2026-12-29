#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAllTools } from './tools/all-tools.js';
import { isBusinessCustomer } from './business-customer.js';

const server = new McpServer({
  name: 'riseup-mcp',
  version: '0.11.0',
});

registerAllTools(server, await isBusinessCustomer());

const transport = new StdioServerTransport();
await server.connect(transport);
