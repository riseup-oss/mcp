import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerBudgetTool } from './budget.js';
import { registerCashflowSummaryTool } from './cashflow-summary.js';
import { registerTransactionsTool } from './transactions.js';
import { registerRecurringChargesTool } from './recurring-charges.js';
import { registerMortgagesTool } from './mortgages.js';
import { registerBalancesTools } from './balances.js';
import { registerBenchmarksTool } from './benchmarks.js';
import { registerFutureBalancesTool } from './future-balances.js';
import { registerSavingsInvestmentsTools } from './savings-investments.js';
import { registerLoansTool } from './loans.js';
import { registerFeedbackTool } from './feedback.js';
import { registerRiseupContextTool } from './riseup-context.js';
import { registerLatestVersionTool } from './version.js';
import { registerCategoryActionTools } from './category-actions.js';
import { registerRiseupInsightsTool } from './riseup-insights.js';

// Every tool of the server. The feedback tool's tool_name list must name all of them (checked in tests/feedback.test.ts).
export function registerAllTools(server: McpServer): void {
  registerRiseupContextTool(server);
  registerRiseupInsightsTool(server);
  registerBudgetTool(server);
  registerCashflowSummaryTool(server);
  registerTransactionsTool(server);
  registerRecurringChargesTool(server);
  registerMortgagesTool(server);
  registerBalancesTools(server);
  registerBenchmarksTool(server);
  registerFutureBalancesTool(server);
  registerSavingsInvestmentsTools(server);
  registerLoansTool(server);
  registerLatestVersionTool(server);
  registerCategoryActionTools(server);
  registerFeedbackTool(server);
}
