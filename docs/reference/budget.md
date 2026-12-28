# Budget endpoints

All endpoints require the `budget:read` scope. Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

## `GET /api/external/budget/:budgetDate`

Returns the budget for a specific month. This is the primary single-month endpoint.

`:budgetDate` accepts:

- A **`YYYY-MM`** date — `2026-05`
- The literal **`current`** — the month in progress right now
- The literal **`previous`** — last month

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  https://input.riseup.co.il/api/external/budget/2026-05
```

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  https://input.riseup.co.il/api/external/budget/current
```

## `GET /api/external/budget`

With no path segment, returns **all** the customer's budgets as a JSON array, one item per cashflow month, from the first month RiseUp keeps for the customer (a few months before they joined). It is not a shortcut for the current month: for one month use `GET /api/external/budget/current` or a `YYYY-MM` date.

The array is not ordered by month; read each item's `budgetDate`. This is the largest response of the API, so prefer the single-month endpoint, or the months-back endpoint below, when you don't need every month.

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  https://input.riseup.co.il/api/external/budget
```

## `GET /api/external/budget/:budgetDate/:numMonthsBack`

Returns the budget for a month **plus** the budgets for the N preceding months as a single response.

- `:budgetDate` — `YYYY-MM`
- `:numMonthsBack` — integer between `0` and `12` inclusive

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  https://input.riseup.co.il/api/external/budget/2026-05/3
```

`:numMonthsBack` of `13` or more is rejected with `400`. If you need a longer history, call multiple times — but watch the [rate limits](../rate-limits.md).

## Response shape

The exact JSON shape may evolve as we tighten the public surface. As of today the top-level keys you can rely on are:

| Key | Type | Notes |
|---|---|---|
| `customerId` | number | Your RiseUp account ID |
| `budgetDate` | string | The month this budget covers (`YYYY-MM`) |
| `lastUpdatedAt` | string (ISO 8601) | When this budget last changed |
| `envelopes` | array | One entry per budget envelope (category) — see below |
| `riseupGoal` | number | One month only (see below). The monthly goal as the RiseUp app shows it: how much to put aside this month. When variable expenses go over their target, the overspend is taken off the goal, down to `0` |
| `riseupGoalWasSetManually` | boolean | One month only. `true` if the customer entered the goal, `false` if RiseUp calculated it from the customer's history |
| `variableExpenses` | object | One month only. The plan for variable expenses as the app shows it: `target` (how much can go on variable expenses this month while still meeting the goal, never below `0`), `leftToSpend` (`target` minus what was spent; negative when over the target) and `weeks`, one item per week of the cashflow month with `weekIndex`, `startDate`, `endDate` (exclusive), `spent`, and, only on the current week and the coming ones, `target` and `leftToSpend` (never negative). A past week, one that ended before today, has no `target` and no `leftToSpend` field |
| `expectedVariableIncome` | number | One month only, and only when the customer told RiseUp how much variable income they expect this month: that total, positive, including what already arrived |
| `version_id` | number \| null | The id of the customer's latest completed [version](./latest-version.md) when this budget was read. It appears on every budget object: once at the top level of `GET /api/external/budget/:budgetDate`, and on each budget of the two endpoints that return an array of budgets (the same id on all of them). A higher id than one you saw before means RiseUp ran again and the data may have changed. `null` when it isn't available |

`riseupGoal`, `riseupGoalWasSetManually`, `variableExpenses` and `expectedVariableIncome` are returned by `GET /api/external/budget/:budgetDate` only, not by the two endpoints that return an array of budgets. Their amounts are calculated when RiseUp runs, so they are as of `lastUpdatedAt`; which weeks are past is decided by today's date in Israel, as in the RiseUp app. A budget is never returned with part of them because of a problem: if reading the plan fails, the whole call fails with an error (see [errors](../errors.md)). A successful response lacks them only when they don't exist: the goal fields when the budget has no goal, `expectedVariableIncome` when the customer set none, and all of them for a month RiseUp keeps no plan for (e.g. an old month).

The month after the current one can be requested by its `YYYY-MM` once RiseUp built it. It holds what RiseUp already expects for that month (fixed items, targets, the goal and the variable expenses plan) and few or no `actuals`.

Each entry in `envelopes` has:

| Key | Type | Notes |
|---|---|---|
| `id` | string | Stable envelope ID |
| `type` | string | One of `fixed`, `trackingCategory`, `variable`, `variableIncome`. The monthly goal is not an envelope: see the top-level `riseupGoal` |
| `originalAmount` | number \| null | Planned amount for the month (positive = expense, negative = income). On `trackingCategory`, the category's target; on `fixed`, the predicted amount; `null` on `variable` and `variableIncome`, which have no plan (`null` means no plan, not a target of `0`) |
| `isCustomPrediction` | boolean | `trackingCategory` only: `true` if the customer set the target in `originalAmount`, `false` if RiseUp estimated it from the customer's history |
| `balancedAmount` | number \| null | Deprecated, kept for compatibility. Use `originalAmount` for the plan and `actuals` for what happened. It isn't updated from transactions: it equals `originalAmount` on `fixed` and is `0` on `trackingCategory` |
| `balanceDate` | string (`YYYY-MM-DD` on `fixed`, ISO 8601 datetime on `trackingCategory`) | When RiseUp stops waiting for transactions in this envelope. On `fixed`, the date by which the payment is expected (with no `actuals` and this date before `lastUpdatedAt`, the item didn't arrive this month); on `trackingCategory`, shortly after the week or month ends |
| `details` | object | `trackingCategory` only: `trackingCategory.name`, `trackingCategory.trackingCategoryType` (`saving` for the savings category) and `trackingCategory.frequency` (`monthly` or `weekly`); weekly categories come as one envelope per week, with `startDate`, `endDate` (exclusive) and `weeklyIndex`. The stored name `כלכלה` is shown in the app as `סופר`, and `__saving-hidden-category__` as `השקעה וחיסכון` |

Don't assume any specific ordering of envelopes. Sort or filter by `type` on your side if you need a particular slice.

## An empty result

When RiseUp has no budget for the month (it isn't built yet, or the month is outside your data), `GET /api/external/budget/:budgetDate` answers `200` with a body that has the budget's lists, empty, and no `budgetDate` (never an empty body):

```json
{ "envelopes": [], "excluded": [], "version_id": 3455, "_meta": { "...": "..." } }
```

The `get_budget` tool adds `"budget": null`, the `date` you asked for and a `note` to it. A response without an `error` field is a successful one: empty data means RiseUp found no data for you with these parameters. It is never how a failure is reported; a failure has an `error` field (see [errors](../errors.md)).

## Errors

See [the errors page](../errors.md) for the full catalog. The endpoint-specific ones:

- **`400`** if `:budgetDate` isn't in one of the accepted formats, or `:numMonthsBack` is outside `0..12`.
- **`404`** if the requested month is before your earliest cashflow record.
- **`401`** / **`403`** / **`429`** as documented in the auth and rate-limit pages.
