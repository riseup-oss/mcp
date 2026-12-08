#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { parseCliArgs } from './client.js';
import { registerBudgetTool } from './tools/budget.js';
import { registerTransactionsTool } from './tools/transactions.js';
import { registerMortgagesTool } from './tools/mortgages.js';
import { registerBalancesTools } from './tools/balances.js';
import { registerBenchmarksTool } from './tools/benchmarks.js';
import { registerFutureBalancesTool } from './tools/future-balances.js';
import { registerSavingsInvestmentsTools } from './tools/savings-investments.js';
import { registerLoansTool } from './tools/loans.js';

try {
  const { pat } = parseCliArgs(process.argv.slice(2));
  if (pat !== undefined) {
    process.env.RISEUP_PAT = pat;
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}

const server = new McpServer({
  name: 'riseup-mcp',
  version: '0.10.0',
});

registerBudgetTool(server);
registerTransactionsTool(server);
registerMortgagesTool(server);
registerBalancesTools(server);
registerBenchmarksTool(server);
registerFutureBalancesTool(server);
registerSavingsInvestmentsTools(server);
registerLoansTool(server);

const transport = new StdioServerTransport();
await server.connect(transport);
