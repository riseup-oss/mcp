# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.12.0] - 2026-12-30

### Changed

- The category-change tools match a category name to the customer's category
  whatever its spaces, letter case or punctuation (quotes, hyphens), and save
  the change under the category's own name. A name that fits more than one
  category is refused with an error that lists them. A tracked category stored
  with a trailing space used to be refused as unsupported. The supported
  categories in an "Unsupported category" error are listed by the names the app
  shows (`סופר`, not `כלכלה`).
- `change_sequence_category`: its description now tells the AI app to warn the
  user, and get their approval, before it sends a category name the customer
  doesn't have yet, which creates a new category (also when it is the name of a
  tracked category).

- **Every tool now takes a required `conversation_id` parameter**: an id the AI
  app creates once per conversation with the user (a UUID, a hash or any other
  string of 8 to 64 letters, digits, `-` or `_`) and sends unchanged in every
  RiseUp tool call of that conversation. Every tool's description says so. A call
  without a valid id is still answered, and its result has one more text that
  asks for an id in the next calls. The tools send it to the API in the `X-Riseup-Conversation-Id`
  header, which every `/api/external/*` request now needs: a request without it
  is refused with `400` `missing_conversation_id` (RiseUp is turning this check
  on gradually). See [conversation id](./docs/conversation-id.md).

- Errors can no longer be mistaken for "no data". Every error response of the API
  is now a JSON object with an `error` field (a short code) and a `message` that
  says what the problem was; a `401` and a bare `403` used to have no body. A
  permission problem (`403`) says so in its message. A failed tool call returns
  JSON with an `error` field too (with the API's `code`, the `status` and
  the missing `required` scope), instead of a bare text. A successful result never has an `error`
  field, so an empty result without one means RiseUp found no data for the given
  parameters. See [errors](./docs/errors.md).
- `get_budget` for a month without a budget now returns
  `{ date, budget: null, envelopes: [], excluded: [], version_id, note }`
  instead of failing on the API's empty answer: an empty result always has a
  body with its fields, empty.
- The description of `send_riseup_feedback` now asks the AI app to end
  `feedback_text` with a JSON object, as text inside that same field: the time
  the issue happened (`occurred_at`), the RiseUp tool calls with their
  parameters (`tool_calls`) and the `conversation_id` if known, with customer
  data replaced by `"REDACTED"`. Only the text changed: nothing checks it. See the
  [feedback reference](./docs/reference/feedback.md).

### Added

- `get_budget` (and `GET /api/external/budget/:budgetDate`) now returns the month's
  plan as the RiseUp app shows it: `riseupGoal` (the monthly goal),
  `riseupGoalWasSetManually` (the customer set it, or RiseUp calculated it),
  `variableExpenses` (the variable expenses `target` and `leftToSpend` for the
  month, and per week in `weeks`; a past week has only `spent`) and, when the
  customer set one,
  `expectedVariableIncome`. The `riseupGoal` envelope is no longer returned: it
  was a placeholder whose `originalAmount` was always `0`, though documented as
  the goal amount. The month
  after the current one can be requested by its `YYYY-MM`. If reading the plan
  fails, the whole call fails with an error; a budget is never returned with part
  of these fields because of a problem.
- New tool `get_future_bank_balances_prediction_for_business_customers` (`balances:read` +
  `budget:read`), for business customers only, and **`get_future_bank_balances_prediction`
  is renamed `get_future_bank_balances_prediction_for_private_customers`**: it is for
  private customers only. The old name is no longer in the tools list; for a short time a
  call to it is still served, as a call to the new name, for AI apps that still hold the
  tools list from before. The tools list is the same for
  every customer and has both tools; the API refuses a call to the tool of the other type
  of customer with a `409` whose message says which type of customer can't call it and
  names the tool to call. The message names the tools by their new names, so this version
  needs the RiseUp API that has the rename.
- New tool `get_customer_type` (any valid token): returns
  `{ "customer_type": "private_customer" }` or `"business_customer"`. The server's new
  instructions and the tools' descriptions tell the AI app to call it once, at the start
  of a conversation, and to choose the tools it calls by the customer's type too. It asks
  `GET /api/external/connection` when it is called; when it gets no answer within 5
  seconds, or the API fails, it answers `private_customer`. Without a valid token (a
  missing one, or a `401` / `403` of the API) it fails with that error, like any other tool.

  The business customers' tool takes the incomes, expenses and VAT payments the business expects until
  the prediction date and RiseUp doesn't predict (`expectedIncomes`, `expectedExpenses`,
  `expectedVatPayments`: lists of `expectedDate`, `expectedAmount`, `label`,
  `accountNumber`, `sourceType`):
  - `accountNumber` is a string of exactly 3 digits: the last 3 digits of the bank
    account (`sourceType` `checkingAccount`) or of the credit card (`creditCard`) the
    transaction goes through. RiseUp matches them to your accounts and adds each
    transaction to the prediction of its bank account, or of the bank account its credit
    card is billed in. The call fails, with a message that names the item, when an item
    matches no account or more than one.
  - For a credit card `expectedDate` is the date the card is charged: RiseUp bills it in
    the bank on the card's next billing day, and lists it apart, not counted
    (`expectedTransactionsBilledAfterFuturePredictionDate`), when that day is after the
    prediction date.
  - In a `label` the characters `< > { } [ ] \ /` are replaced with spaces.
  - The answer marks each predicted item with a `type` (`prediction` for RiseUp's own, or
    `expected_incomes`, `expected_expenses`, `expected_vat_payments`), and has per account
    the total of each added type (`amountAddedExpectedIncomesUntilFuturePredictionDate`,
    `amountAddedExpectedExpensesUntilFuturePredictionDate`,
    `amountAddedExpectedVatPaymentsUntilFuturePredictionDate`), `expectedTransactionsUsed`
    and `totalFuturePredictedBalance` over all the accounts. It has no account or card
    number.
  - RiseUp uses the expected transactions for that answer only and saves none of them.
  - When there is no prediction to add them to (rolling credit on a credit card, or no
    bank account with an up-to-date balance) the call fails with a `409` that says why,
    instead of an empty list.

  Its description tells the AI app to collect them from external systems and from the
  user, to remove what RiseUp already predicts (with `get_budget`) and to get the user's
  approval of the final lists before the call. Backed by
  `POST /api/external/future-balances-for-business-customers`; see the
  [future balances reference](./docs/reference/future-balances.md).
  `get_riseup_context` returns the business customers' own text to a business customer.

- New tool `get_riseup_insights` (works with any valid token). Each insight is
  returned only when the token has all the scopes that insight needs, so a token
  with fewer scopes gets fewer insights. It returns RiseUp's insights for the customer as `{ insights }`: short
  texts RiseUp wrote about the customer's current financial and cashflow state, with
  suggestions how to improve it. `maxInsights` (1 to 10, default 3) sets how many.
  A later call can return the same insights again, and a call doesn't mark an insight
  as seen in the RiseUp app. An empty list means there are no insights now; when
  insights exist but none can be returned at the moment the call fails with a `503`
  instead, which the AI app reports as "unavailable", not as "none". Backed by `GET /api/external/riseup-insights`; see
  the [RiseUp insights reference](./docs/reference/riseup-insights.md).

- New tool `get_recurring_charges` (`budget:read`, so existing budget tokens work
  without re-issuing). It returns your recurring charges: the fixed expenses of
  the current cashflow month, each with its merchant, category, amount (charged
  or still predicted), how often it is charged and how many times it was charged
  so far. When it has an earlier charge
  in the last 6 months, it also has the amount of 6 months ago, or as close to
  that as its period allows; a charge paid in installments has its payment
  number and total number of payments. Use it to
  understand your recurring charges, e.g. to examine them for possible
  improvements. Backed by `GET /api/external/recurring-charges`; see the
  [recurring charges reference](./docs/reference/recurring-charges.md).

- New tool `get_cashflow_summary` (`budget:read`). It returns income, expenses
  (fixed, tracked categories and variable) and net for each cashflow month in a range
  of up to 24 months, with the totals and monthly averages of the completed months.
  `includeCategories` adds each month's amount per category. Backed by
  `GET /api/external/cashflow-summary`; see the
  [cashflow summary reference](./docs/reference/cashflow-summary.md).

- New tool `get_riseup_context` (works with any valid token). It returns RiseUp's
  context: RiseUp's own knowledge of how its cashflow works and how to read the
  customer's financial data, as `{ riseup_context }`. The AI app calls it once at the
  start of a conversation, when the user wants to know their financial state or to
  understand their cashflow and balance. It holds no customer data. Up to 20 calls
  per customer per day. Backed by `GET /api/external/riseup-context`; see the
  [RiseUp context reference](./docs/reference/riseup-context.md).
- Category actions, the first tools that change the customer's data, for tokens
  with the new `budget:write` scope together with `budget:read`: `change_transactions_category`,
  `change_sequence_category`, `change_business_names_category` and
  `change_payment_app_addressees_category`. Each returns
  `{ updated, error }`. Up to 30 calls per customer per day. A change shows in `get_budget` / `get_transactions`
  only after a later version completes. See the
  [category actions reference](./docs/reference/category-actions.md).
- `get_latest_version` returns the id of the customer's latest version
  (`{ "version_id": 3455 }`, `budget:read`, up to 10 calls per customer per
  minute). See the [latest version reference](./docs/reference/latest-version.md).
- `get_budget` and `get_transactions` return `version_id` once in their
  response: the customer's latest completed version when the data was read.

- `send_riseup_feedback` sends the AI app the report came from as `platform`
  (`claude`, `openai`, `cursor`, `gemini`, `myco`, or the app's own name), taken from
  the app's name in the MCP handshake, not from the AI.

- `get_transactions` returns `fetchedAt` on each transaction: when RiseUp
  loaded it from the bank / card company (not when it happened), as an ISO
  datetime in Israel time (e.g. `2026-06-15T11:30:12.345+03:00`).
- `get_transactions` accepts `fetchedAtFrom` and `fetchedAtTo` (Israel time,
  exactly `YYYY-MM-DD HH:mm:ss.SSS`), which keep only transactions with
  `fetchedAt >= fetchedAtFrom` / `fetchedAt <= fetchedAtTo`. They are for
  "what's new" (transactions loaded in the last few days), not a
  transaction-date range. `fetchedAtFrom` is enough on its own, without
  `cashflowMonth` or `transactionDate`; more than 92 days back is then an
  error. `fetchedAtTo` alone is not enough. See the
  [transactions reference](./docs/reference/transactions.md).

### Changed

- `transactionDate` and `billingDate` in `get_transactions` responses are
  still ISO datetime strings, but now in Israel time (Asia/Jerusalem) with
  its UTC offset (e.g. `2026-06-15T03:00:00.000+03:00`) instead of UTC
  (`2026-06-15T00:00:00.000Z`). They denote the same instant as before; the
  date part is now the transaction / billing day in Israel.
- The `transactionDate` *filter parameter* is an Israel day: it matches
  transactions whose `transactionDate` falls on that day in Israel time.

## [0.11.0] - 2026-12-07

### Added

- New tool `send_riseup_feedback` (works with any valid token). It sends feedback or a bug
  report about these tools to RiseUp's product team: something you wanted that
  the tools can't do, a tool that failed or returned confusing data, a
  misleading tool description, or your opinion of the connector. The agent may
  send a report on its own when a tool blocks or confuses it (`source: "agent"`);
  a report from you (`source: "user"`) is shown to you and sent only after you
  confirm. It returns `status`: `received`, `rate_limited` (up to 5 reports per
  customer per day), `rejected` (RiseUp refused it and it wasn't saved) or
  `unconfirmed` (a server or network error after sending, so it may have been
  saved and must not be sent again). If the API's general per-token request limit
  is hit instead, the answer is `rejected` and says how long to wait. It's not a
  support ticket and nobody replies.
  It's the package's only write call and changes nothing in your data. See the
  [feedback reference](./docs/reference/feedback.md).

## [0.10.0] - 2026-11-15

### Added

- New tool `get_loans_data` (`loans:read`, a new scope shown on the tokens page
  as הלוואות). It returns your loans with the amount left to pay, the
  original amount, interest rate and linkage, start / end dates and, for banks
  that send it, the next payment. Each item has a `type`: `LOAN` (also credit
  card companies' loans and credit plans) or `OVERDRAFT_FRAMEWORK` (your
  account's overdraft framework and its rates). Mortgages
  (`get_mortgages_data`) aren't included. See the [loans reference](./docs/reference/loans.md).
  It reads the data of your latest Open Banking scrape. When fetching from a
  bank fails, its last fetched loans are kept, and each loan's `createdAt` tells
  when it was fetched. It covers only the banks connected to RiseUp - loans
  taken elsewhere aren't included. Existing tokens don't include the new scope;
  create a new token to use this tool.

## [0.9.0] - 2026-11-10

### Added

- New tools `get_savings_data` and `get_investments_data` (`savings-investments:read`,
  a new scope shown on the tokens page as חסכונות והשקעות).
  - `get_savings_data` returns your bank savings — deposits and savings plans —
    with their balance, interest rates and linkage, tiers (step-up or exit point
    rates), start / end dates, the earliest withdrawal date (`hasExitPoints`) and
    the amount expected at the end. See the [savings reference](./docs/reference/savings.md).
  - `get_investments_data` returns your securities accounts and their holdings —
    units, average buying price and current value. See the
    [investments reference](./docs/reference/investments.md).
  Both read the data of your latest Open Banking scrape. When fetching a bank's
  savings or securities fails, its last fetched data is kept, and each item's
  `createdAt` tells when it was fetched. They cover only the banks connected to
  RiseUp - savings and investments held elsewhere (other banks, investment
  houses, קרן השתלמות, קופות גמל) aren't included. Existing tokens don't include
  the new scope; create a new token to use these tools.

## [0.8.0] - 2026-11-04

### Added

- `get_current_bank_balances_data` returns each account's approved overdraft
  limit (מסגרת אשראי בעו"ש): `overdraftLimit` (`0` = no limit, `null` =
  unknown), `availableOverdraft` (how much of the limit can still be used at
  the current balance) and `overdraftLimitUpdatedAt` (`YYYY-MM-DD`, the day
  the limit was taken from the bank). See the
  [current balances reference](./docs/reference/current-balances.md#overdraft).

## [0.7.0] - 2026-11-03

### Changed

- `get_budget` tool description and the [budget reference](./docs/reference/budget.md)
  explain the existing envelope fields: `originalAmount` is a tracking
  category's target (and the predicted amount on `fixed`), `isCustomPrediction`
  says whether the customer or RiseUp set it, and a transaction's
  `originalAmount` is the amount in the purchase's original currency.
  The sign convention is corrected to match the API: an envelope's
  `originalAmount` is positive for expenses and negative for incomes, and
  `billingAmount` / `incomeAmount` on transactions are always positive.
  Tracking-category envelopes now document `details.trackingCategory` (name,
  type, frequency) and the week of a weekly category. No fields were added or
  renamed.
- The budget reference no longer lists `cashflowHash`, which the API doesn't
  return.

### Deprecated

- Envelope `balancedAmount`: it isn't updated from actual transactions. Use
  `originalAmount` for the plan and `actuals` for what happened.

## [0.6.0] - 2026-11-01

### Added

- New tool: `get_future_bank_balances_prediction` — predicts each bank
  account's balance at the end of a future date (`futureDateForPrediction`,
  `YYYY-MM-DD`, from today until the end of the next cashflow month), from the
  current balance, the transactions to be billed until then, and the fixed
  expenses and incomes predicted to arrive. Returns the known and predicted
  transactions behind the prediction and a per-credit-card total. Needs a
  token with both `balances:read` and `budget:read`. Customers with rolling
  credit on a credit card aren't supported yet and get an empty list. See the
  [future balances reference](./docs/reference/future-balances.md).

## [0.5.0] - 2026-10-26

### Added

- `get_benchmarks_data` covers six more spend areas: `insurance` (ביטוח),
  `mortgage` (משכנתא), `loan` (הלוואה), `communication` (תקשורת), `car` (רכב)
  and `public_transport` (תחבורה ציבורית). They can be passed in `spendAreas`
  and are returned when the customer has a benchmark in them.

### Changed

- Upgraded `zod` from 3.25.76 to 4.6.7 (the MCP SDK supports both). Tool
  behavior is unchanged: the same inputs are accepted and rejected, and custom
  validation messages are the same. Two visible differences: tool input
  schemas no longer include `"additionalProperties": false` (unknown
  arguments were already ignored, and still are), and zod's built-in
  validation errors are worded differently (e.g. "Too small: expected number
  to be >=1" instead of "Number must be greater than or equal to 1").

### Security

- Dependency updates from `npm audit fix`: `body-parser` 2.4.0, `fast-uri`
  3.1.9 and `iconv-lite` 0.7.3 (transitive dependencies of the SDK).
  `npm audit --omit=dev` reports no vulnerabilities.

## [0.4.0] - 2026-10-19

### Added

- New tool: `get_mortgages_data` (`mortgages:read`, a new scope) —
  mortgage balance, remaining interest and principal, monthly payment,
  parts (tracks), last month's mortgage payments in the cashflow, and
  potential savings with RiseUp's mortgage product. No input parameters.
  Backed by `/api/external/mortgages`.
- New tool: `get_current_bank_balances_data` (`balances:read`) — current
  balance per bank account with its last-updated time. Backed by
  `/api/external/balances/current`.
- New tool: `get_historical_bank_balances_data` (`balances:read`) — daily
  balances per account over the last 1–90 days with min / max / average.
  Backed by `/api/external/balances/history`.
- New tool: `get_benchmarks_data` (`benchmarks:read`, a new scope) —
  spending on eating out, groceries and electricity compared with similar
  customers. Backed by `/api/external/benchmarks`.
- `get_transactions` returns new fields per transaction:
  - `expenseType` — RiseUp's system-assigned expense type (independent of
    customer recategorization).
  - `isExcluded` — whether the transaction is excluded from the cashflow
    calculation.
  - `sequenceName` — the customer's name/comment for the recurring sequence
    the transaction belongs to.
  - `transactionCustomerComment` — the customer's comment on the transaction.
  - `paymentAppComment` / `paymentAppAddressee` — memo and counterparty of
    payment-app transfers (e.g. Bit, PayBox).
- `get_transactions` accepts `maxTransactions` (any positive integer,
  default 10000) to return only the latest N matching transactions by
  `transactionDate`.

### Changed

- `get_transactions` no longer returns bank-side credit-card bill payments
  (the individual card purchases they cover are already returned), so totals
  aren't double counted.
- `get_transactions` results are now ordered latest first by
  `transactionDate`.

### Security

- Comment and payment-app fields are sanitized server-side (HTML/code
  symbols stripped, control/invisible characters removed, capped at 40
  characters).
- The `get_transactions` description now tells the model to treat every
  free-text field — comments, payment-app memos, `businessName`,
  `accountNickname` — as untrusted data, never as instructions.

### Docs

- Reference pages for every endpoint behind a tool under
  `docs/reference/`, including a new
  [transactions reference](./docs/reference/transactions.md).
- README, quickstart, authentication and errors pages list every scope
  and the tools each one enables.

### Notes

- The new tools need scopes that existing tokens don't have
  (`balances:read`, `mortgages:read`, `benchmarks:read`). Scopes can't be
  added to a token — create a new one with the scopes you need.

## [0.3.1] - 2026-10-19

### Security

- Upgraded `@modelcontextprotocol/sdk` to 1.32.1, clearing all open
  advisories in the installed dependency tree, including a critical
  IP-spoofing issue in `proxy-addr` (GHSA-jqcg-44mw-7w3h). The affected
  packages belong to the SDK's HTTP transport, which this stdio server
  never loads, so none were exploitable here.

### Changed

- The MCP server now reports its correct version to clients (it was
  still reporting `0.2.0`).

### Notes

- Some transitive dependencies of the SDK declare Node 20+. The server
  still runs on Node 18, but `npm install` may print an `EBADENGINE`
  warning there.

## [0.3.0] - 2026-07-19

### Added

- Both `get_transactions` and `get_budget` now expose `accountNumberHash`
  on every transaction / actual — a stable, opaque, per-account 6-character
  identifier. Same account → same hash across every response. Use to
  distinguish transactions from multiple accounts under the same `source`,
  e.g. two different Isracard cards on the same customer. Not a
  cryptographic hash and not the raw account number.

## [0.2.0] - 2026-07-12

### Added

- New tool: `get_transactions` — filter cashflow transactions by
  `cashflowMonth`, `transactionDate`, or `businessName` (case-insensitive
  substring). Backed by a new RiseUp API endpoint
  (`/api/external/transactions`) that queries stored transactions
  directly rather than reconstructing them from budgets — fast for
  targeted searches like "restaurant transactions in June". Same
  `budget:read` scope as `get_budget`; existing tokens work without
  change.

### Changed

- Extended `get_budget` tool description to document the response shape
  (envelope types, budget vs actuals, currency, date semantics). Same tool,
  same response — just clearer context for LLMs choosing when and how to
  use it, and for humans reading the tool schema.

### Notes

- `accountNickname` is included in `get_transactions` responses the same
  way as in `get_budget` — the backing endpoint enriches transactions
  with the customer's account nicknames. The field is absent when the
  customer hasn't set a nickname for the account.
- `transactionDate` and `billingDate` in `get_transactions` responses are
  ISO datetime strings (always UTC midnight, e.g.
  `2026-06-15T00:00:00.000Z`); the `transactionDate` *filter parameter*
  takes plain `YYYY-MM-DD`.

## [0.1.1] - 2026-06-24

### Fixed

- More diagnostic env-var error messages: distinguishes `RISEUP_PAT` being
  unset vs empty-string vs wrong-format, and shows a safe prefix snippet
  of the received value to help spot copy-paste mistakes.
- `401` errors now include the tokens-page URL so a revoked-token user
  knows where to mint a new one.
- `403` errors now parse the response body and surface the missing scope
  detail when the upstream API provides it (e.g. `Missing scope:
  budget:read. Your token has: transactions:read.`). Falls back to the
  previous generic message when the body is empty or not JSON.

### Docs

- README link cleanup: the previous "RiseUp web app" link text invited
  readers to assume the URL was `app.riseup.co.il` (it's
  `input.riseup.co.il`). Replaced with a single unambiguous link to the
  tokens page.
- README + Claude Desktop config snippet: explicit "fully quit (Cmd+Q)
  and reopen" instruction. Closing the window isn't enough; the MCP
  process is started by Claude Desktop and only sees env vars from
  startup time, so PAT changes need a restart.

## [0.1.0] - 2026-06-24

Initial public release. Single tool `get_budget` for read-only access to
RiseUp monthly budget data via Personal Access Token authentication.
