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
import { registerCustomerTypeTool } from './customer-type.js';
import { registerRiseupContextTool } from './riseup-context.js';
import { registerLatestVersionTool } from './version.js';
import { registerCategoryActionTools } from './category-actions.js';
import { registerRiseupInsightsTool } from './riseup-insights.js';
import { withErrorResults } from './tool-result.js';
import { withConversationId } from './conversation-id.js';

// Every tool of the server: the same list for every customer. A tool that is only for one type of customer (the two
// prediction tools) is listed for the other type too: get_customer_type tells the AI app the customer's type, and the
// API refuses a call to the tool of the other type. The feedback tool's tool_name list must name all of them (checked in tests/feedback.test.ts).
// A tool that fails answers with an `error` field (see errorToolResult), never with a bare exception text.
// Every tool asks for a conversation_id (see withConversationId), which sees the results of failed calls too: they also get its reminder.
export function registerAllTools(mcpServer: McpServer): void {
  const server = withErrorResults(withConversationId(mcpServer));
  registerCustomerTypeTool(server);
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
  registerBusinessFutureBalancesTool(server);
  registerSavingsInvestmentsTools(server);
  registerLoansTool(server);
  registerLatestVersionTool(server);
  registerCategoryActionTools(server);
  registerFeedbackTool(server);
}
