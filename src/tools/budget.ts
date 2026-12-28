import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { loadConfigFromEnv, riseupGetOrNothing, type RiseupClientConfig } from '../client.js';
import { EMPTY_OR_ERROR_DOC, jsonToolResult } from './tool-result.js';

const BUDGET_DATE = z.string().regex(/^(\d{4}-\d{2}|current|previous)$/, {
  message: 'Use "YYYY-MM" (e.g. "2026-05"), "current", or "previous"',
});

// Duplicated in RiseUp's hosted connector (this note and fetchBudget's no-budget handling), like errorToolResult and
// EMPTY_OR_ERROR_DOC in tool-result.ts. The two servers share no package, so a change to one of these goes to both.
export const NO_BUDGET_NOTE = 'RiseUp has no budget for this month. The customer may have joined recently and their budget is still being built, or the month is outside their data. Try "current" or another month, or suggest checking the RiseUp app.';

// The API answers a month without a budget with empty lists and no budgetDate (with version_id, which is
// kept); an API from before that answered with an empty body, which gets the same fields. Both get the note.
export async function fetchBudget(date: string, config: RiseupClientConfig): Promise<unknown> {
  const budget = await riseupGetOrNothing<Record<string, unknown>>(config, `/api/external/budget/${encodeURIComponent(date)}`);
  const answer = budget ?? { envelopes: [], excluded: [], version_id: null };
  const isNoBudget = typeof answer === 'object' && !Array.isArray(answer) && !('budgetDate' in answer);
  return isNoBudget ? { date, budget: null, ...answer, note: NO_BUDGET_NOTE } : answer;
}

export function registerBudgetTool(server: McpServer): void {
  server.registerTool(
    'get_budget',
    {
      description: `Get the customer's RiseUp budget for a given month. The budget groups transactions into envelopes (categories) and shows the target vs. actual amount for each. Use this when the user asks about their budget as a whole, categories, envelopes, targets vs. actual spending, or overspending; use \`get_transactions\` instead when they ask about individual transactions or merchants.

Input parameters:
  - date (string, required): The month to fetch. One of:
      - "YYYY-MM" — a specific month (e.g. "2026-05"); also the month after the current one (see below)
      - "current" — the current cashflow month
      - "previous" — the previous cashflow month

Response shape:
{
  budgetDate: "YYYY-MM",                     // the cashflow month this response covers
  lastUpdatedAt: ISO datetime,                // when the cashflow was last refreshed
  riseupGoal?: number,                        // the customer's monthly goal as the RiseUp app shows it ("כמה אני אשים בצד החודש"): how much to put aside this month (ILS). When variable expenses go over their target the overspend is taken off the goal, down to 0, so it can be lower than the amount that was set
  riseupGoalWasSetManually?: boolean,         // who set the goal: true = the customer entered it, false = RiseUp calculated it from the customer's history
  variableExpenses?: {                        // the plan for variable expenses (the envelope of type 'variable'), as the app shows it
    target: number,                           // how much can go on variable expenses this month while still meeting the goal ("כדאי להוציא עד"): the month's expected income minus its fixed expenses, tracked categories and the goal. Never below 0
    leftToSpend: number,                      // target minus what was already spent on variable expenses this month; negative = over the target by that amount
    weeks: [                                  // the same per week of the cashflow month, in order
      {
        weekIndex: number,                    // 0-based week number within the month
        startDate: "YYYY-MM-DD",              // first day of the week
        endDate: "YYYY-MM-DD",                // the day AFTER the week's last day (exclusive)
        spent: number,                        // variable expenses of this week
        target?: number,                      // spent + leftToSpend. Only on the current week and the coming ones: a past week (one that ended before today) has no target and no leftToSpend field
        leftToSpend?: number                  // what is left for this week; never negative. Only on the current week and the coming ones
      }
    ]
  },
  expectedVariableIncome?: number,            // only when the customer told RiseUp how much variable income they expect this month: that total (ILS, positive), including what already arrived. Absent when they didn't
  envelopes: [
    {
      id: string,
      type: "fixed" | "variable" | "variableIncome" | "trackingCategory",
      originalAmount: number | null,          // the envelope's planned amount for the month (ILS); it stays as planned after transactions arrive. On 'trackingCategory': the category's target ("יעד בקטגוריה"); a target of 0 set by the customer means no budget. On 'fixed': the predicted amount of this fixed expense or income. null on 'variable' and 'variableIncome', which have no plan (null means "no plan", not a target of 0).
      isCustomPrediction?: boolean,           // 'trackingCategory' only: who set the target in originalAmount — true = the customer set it, false = RiseUp estimated it from the customer's history
      balancedAmount: number | null,          // deprecated, kept for compatibility: use originalAmount for the plan and the actuals for what actually happened (see 'fixed' below). It is not updated from transactions (it equals originalAmount on 'fixed' and is 0 on 'trackingCategory'), so don't read it as a target or as an amount spent
      balanceDate: string,                    // when RiseUp stops waiting for transactions in this envelope. On 'fixed': the date by which the payment is expected; if it has no actuals and this date is before lastUpdatedAt, it did not arrive this month. On 'trackingCategory': shortly after its week or month ends, when the period closes; not needed to judge over or under the target
      sequenceCustomerComment: string,        // customer's own note about this envelope
      details?: {                             // 'trackingCategory' only
        trackingCategory: {
          name: string,                       // the category name. Two stored names differ from what the customer sees in the app: "כלכלה" is shown as "סופר", and "__saving-hidden-category__" is shown as "השקעה וחיסכון" (savings). Any other name is the name the customer sees (it may be one they created)
          trackingCategoryType: string,       // "saving" for the savings category (money put aside, not spending); otherwise e.g. "custom"
          frequency: "monthly" | "weekly"     // "weekly" (usually "סופר"): the category comes as one envelope per week, all with the same name
        },
        startDate: "YYYY-MM-DD",              // weekly only: first day of this week's envelope
        endDate: "YYYY-MM-DD",                // weekly only: the day AFTER this week's last day (exclusive)
        weeklyIndex: number                   // weekly only: 0-based week number within the month
      },
      actuals: [
        {
          transactionId: string,
          transactionDate: "YYYY-MM-DD",       // when the transaction happened
          billingDate: "YYYY-MM-DD",           // when it was billed
          businessName: string,                // merchant name
          isIncome: boolean,                   // true = income, false = expense
          billingAmount: number | null,        // ILS amount for EXPENSES; null when isIncome is true
          incomeAmount: number | null,         // ILS amount for INCOMES; null when isIncome is false
                                               // exactly one of billingAmount / incomeAmount is non-null per transaction
          originalAmount: number | null,       // NOT the envelope's originalAmount. The purchase amount in its original currency, before conversion to ILS (e.g. USD for a purchase abroad); for an installment, the full purchase amount; null on bank-account transactions. Use billingAmount / incomeAmount for the ILS amount
          accountNickname: string | null,      // customer-defined label for the source account, set in the RiseUp app; null if the customer hasn't set one
          accountNumberHash: string | null,    // stable 6-character opaque identifier for the source account. Use to distinguish actuals across multiple accounts under the same \`source\` (e.g. two different Isracard cards on the same customer). Same account → same hash across every response. Not a cryptographic hash and not the raw account number. Null when no matching identifier is available.
          isInstallment: boolean,              // true when part of a payment plan
          paymentNumber: number,               // 1..totalNumberOfPayments (installments only)
          totalNumberOfPayments: number,       // total installments (installments only)
          expense: string,                     // system-computed transaction label (Hebrew), e.g. "ביגוד", "מסעדות". NOT the envelope's category name — use details.trackingCategory.name for that
          // ... plus sequenceId, placement, transactionBudgetDate, isPostponed,
          //     sourceType, source, monthsInterval when applicable
        }
      ]
    }
  ],
  excluded: [...],                            // transactions not in the scope of this budget month
  version_id: number | null,                  // the id of the customer's latest completed version when this budget was read (once per response, not per envelope). A higher id than one you saw before means RiseUp ran again and the data may have changed. null when it couldn't be read: the data is still complete; call get_latest_version if you need the id
  _meta: { source: "riseup-external-api", tokenRef: string }
}

When RiseUp has no budget for the month (it isn't built yet, or the month is outside the customer's data), the result has no budgetDate, \`budget: null\`, empty \`envelopes\` and \`excluded\` lists and a \`note\`, with version_id as usual. ${EMPTY_OR_ERROR_DOC}

Amount spent in an expense envelope = sum of its actuals' billingAmount minus the sum of their incomeAmount (refunds). For an income envelope (e.g. salary), the amount received = sum of its actuals' incomeAmount.

Envelope type semantics:
  - 'fixed': Fixed expenses and incomes (rent, subscriptions, insurance, salary) — recurring with known amounts. originalAmount is the predicted amount and does not change. What this fixed item comes to this month, as the RiseUp app shows it: once it has actuals, the amount actually paid (or received) = the amount from its actuals; if it has no actuals and its balanceDate is before lastUpdatedAt, 0 (it did not arrive this month); otherwise still the predicted originalAmount.
  - 'trackingCategory': A category the customer tracks against a target, e.g. "סופר" with a 2,900 ILS target. Compare the amount spent with originalAmount, and call the category by its name as shown in the app (see details.trackingCategory.name). When isCustomPrediction is true the customer set the target; a customer-set target of 0 means no budget for this category. When it is false RiseUp estimated the target from the customer's history — say so rather than calling it the customer's goal. For a weekly category, add up its weekly envelopes to answer about the whole month; judge over/under for a single week only when the customer asks about a week. A partial week at the start or end of the month has a smaller target. The savings category ("__saving-hidden-category__", type "saving") holds money put aside — never describe it as overspending.
  - 'variable': "Other" day-to-day discretionary spending — not fixed and not in a tracked category. When users ask about "variable expenses" they mean this bucket. Its target is not on the envelope: use the top-level variableExpenses (target, leftToSpend and the weeks).
  - 'variableIncome': Variable (non-fixed) income — freelance, one-off payments, etc. It has no target; when the customer set an expected amount it is the top-level expectedVariableIncome.

The monthly goal (how much the customer wants to put aside this month) is not an envelope: it is the top-level riseupGoal, with riseupGoalWasSetManually.

The month's plan (top-level \`riseupGoal\`, \`riseupGoalWasSetManually\`, \`variableExpenses\`, \`expectedVariableIncome\`) holds the numbers the RiseUp app shows for the month; use them instead of calculating a goal or a variable-expenses target from the envelopes. RiseUp divides what is left for variable expenses between the current week and the coming ones by their number of days, so a partial week at the start or end of the month gets less, and an overspend of the current week is taken off the coming weeks. A past week (one that ended before today, i.e. its endDate is today or earlier) has no \`target\` and no \`leftToSpend\` field, only what was spent in it: don't report a target, an amount left or an over/under for it. For "how much is left this week" use the \`leftToSpend\` of the week that contains today; for the whole month use \`variableExpenses.leftToSpend\`. The amounts of the plan are calculated when RiseUp runs, so they are as of \`lastUpdatedAt\`, and a change made since then is not in them yet. Which weeks are past is decided by today's date in Israel, as in the RiseUp app, not by \`lastUpdatedAt\`. The weeks may not add up exactly to the month. In a month that ended, target is what was expected and leftToSpend what was left unspent (or the overspend). When \`expectedVariableIncome\` is present, the income RiseUp counts on from variable incomes is the larger of it and the variable income that actually arrived. A budget is never returned with part of these fields because of a problem: if RiseUp fails to read the plan, the whole call fails with an \`error\`, like any other failure. A successful result lacks them only when they don't exist: \`riseupGoal\` and \`riseupGoalWasSetManually\` when the budget has no goal, \`expectedVariableIncome\` when the customer set none, and all of them for a month RiseUp keeps no plan for (e.g. an old month). Then say the figure isn't available rather than estimating it.

The month after the current one can be requested by its "YYYY-MM" (the month after the \`budgetDate\` of "current"): it holds what RiseUp already expects for it — fixed items, targets, the goal and the variable expenses plan, with every week still ahead — and few or no actuals. It is not available before RiseUp built it.

\`excluded\` contains transactions that are not in the scope of this budget month: they were excluded from the cashflow calculation, by the customer or automatically, and do not count toward the month's income/expense totals. Same shape as the transactions inside envelope actuals.

A cashflow month can start on a day other than the 1st; \`budgetDate\` names it.

All money fields are in Israeli shekels (ILS), except an actual's originalAmount (see above), and may carry long decimals; round to whole shekels when talking to the customer. On each actual, \`billingAmount\` is populated for expenses and \`incomeAmount\` for incomes — **exactly one is non-null per transaction** (use \`isIncome\` to pick which). On envelopes, \`originalAmount\` is positive for expenses and negative for incomes (e.g. salary). On actuals, \`billingAmount\` and \`incomeAmount\` are always positive; use \`isIncome\` to tell them apart.`,
      inputSchema: {
        date: BUDGET_DATE.describe(
          'The month to fetch. Accepts "YYYY-MM" (e.g. "2026-05"), "current" (the current cashflow month), or "previous" (the previous cashflow month).',
        ),
      },
    },
    async ({ date }) => {
      return jsonToolResult(await fetchBudget(date, loadConfigFromEnv()));
    },
  );
}
