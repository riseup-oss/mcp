import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerBudgetTool } from './budget.js';
import { registerCashflowSummaryTool } from './cashflow-summary.js';
import { registerTransactionsTool } from './transactions.js';
import { registerRecurringChargesTool } from './recurring-charges.js';
import { registerMortgagesTool } from './mortgages.js';
import { registerBalancesTools } from './balances.js';
import { registerBenchmarksTool } from './benchmarks.js';
import { registerBusinessFutureBalancesTool, registerFutureBalancesTool } from './future-balances.js';
import { registerSavingsInvestmentsTools } from './savings-investments.js';
import { registerLoansTool } from './loans.js';
import { registerFeedbackTool } from './feedback.js';
import { registerRiseupContextTool } from './riseup-context.js';
import { registerLatestVersionTool } from './version.js';
import { registerCategoryActionTools } from './category-actions.js';
import { registerRiseupInsightsTool } from './riseup-insights.js';
import { withErrorResults } from './tool-result.js';
import { withConversationId } from './conversation-id.js';

// Every tool of the server, for the customer it serves: a business customer gets its own prediction tool
// (get_future_bank_balances_prediction_for_business_customers) and not get_future_bank_balances_prediction, any other
// customer the reverse, and a customer whose kind is not known (undefined, see isBusinessCustomer) both: the API refuses
// a call to the one that is not theirs. The feedback tool's tool_name list must name all of them (checked in tests/feedback.test.ts).
// A tool that fails answers with an `error` field (see errorToolResult), never with a bare exception text.
// Every tool asks for a conversation_id (see withConversationId), which sees the results of failed calls too: they also get its reminder.
export function registerAllTools(mcpServer: McpServer, isBusinessCustomer: boolean | undefined): void {
  const server = withErrorResults(withConversationId(mcpServer));
  registerRiseupContextTool(server);
  registerRiseupInsightsTool(server);
  registerBudgetTool(server);
  registerCashflowSummaryTool(server);
  registerTransactionsTool(server);
  registerRecurringChargesTool(server);
  registerMortgagesTool(server);
  registerBalancesTools(server);
  registerBenchmarksTool(server);
  if (isBusinessCustomer !== true) {
    registerFutureBalancesTool(server);
  }
  if (isBusinessCustomer !== false) {
    registerBusinessFutureBalancesTool(server);
  }
  registerSavingsInvestmentsTools(server);
  registerLoansTool(server);
  registerLatestVersionTool(server);
  registerCategoryActionTools(server);
  registerFeedbackTool(server);
}
