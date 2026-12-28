# Recurring charges endpoint

Requires the `budget:read` scope. Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

This endpoint backs the `get_recurring_charges` MCP tool.

## `GET /api/external/recurring-charges`

Returns your recurring charges (הוצאות קבועות): the fixed expenses of your current cashflow month — subscriptions, insurance, rent, loan repayments, bills and other charges that repeat every month or every few months. Each one comes with its amount now, how often it is charged, how many times it was charged so far and how its amount changed over the last 6 months.

No parameters.

### History and time range

- **The history of a charge is all of its charges that RiseUp knows**: every transaction RiseUp recognized as part of it, however old. RiseUp usually has transactions from some months before you joined, so a charge that started earlier than that shows only the part RiseUp has.
- **The change in amount is measured over the last 6 months**, or as close to 6 months as the charge's own period allows without going further back. A monthly charge is compared with the charge of 6 months ago, a bi-monthly one with the charge 3 charges (6 months) ago, a charge every 4 months with the previous one (4 months ago). The comparison is always with the earliest charge of the last 6 months, so a charge that is newer, or that skipped some months, is compared with a later one.

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  https://input.riseup.co.il/api/external/recurring-charges
```

## When to use it

When you want to understand your recurring charges, for example to examine them for possible improvements: a charge whose price went up, a subscription worth cancelling or renegotiating, an expensive insurance or communication plan, or two charges for the same service. One call returns all of them, so it is simpler than building the list from the [budget](./budget.md) or [transactions](./transactions.md) endpoints. Use the transactions endpoint (with `businessName`) when you need a charge's individual transactions.

## Response shape

```json
{
  "recurring_charges": [
    {
      "business_name": "הראל ביטוח",
      "category": "ביטוח",
      "occurred_this_month": true,
      "current_amount": 412.5,
      "number_of_occurrences": 41,
      "period_length_in_months": 1,
      "recent_change_num_periods": 6,
      "previous_amount_at_start_of_recent_check_time": 368
    },
    {
      "business_name": "חברת החשמל",
      "category": "חשמל",
      "occurred_this_month": false,
      "current_amount": 640,
      "number_of_occurrences": 14,
      "period_length_in_months": 2,
      "recent_change_num_periods": 3,
      "previous_amount_at_start_of_recent_check_time": 590.2
    },
    {
      "business_name": "איקאה",
      "category": "כללי",
      "occurred_this_month": true,
      "current_amount": 250,
      "number_of_occurrences": 1,
      "period_length_in_months": 1,
      "payment_number": 1,
      "total_number_of_payments": 10
    }
  ],
  "_meta": { "source": "riseup-external-api", "tokenRef": "9a8b7c6d5e4f3a2b" }
}
```

`recurring_charges` has one item per recurring charge — a sequence of charges RiseUp recognized as fixed — that is in your current cashflow month's budget, the largest `current_amount` first. It is `[]` when there are none, or when your budget isn't built yet.

| Key | Type | Notes |
|---|---|---|
| `business_name` | string \| null | The merchant of the latest charge |
| `category` | string \| null | Its expense category, e.g. `ביטוח`, `תקשורת` |
| `occurred_this_month` | boolean | `true` when it was already charged in the current cashflow month. `false` when it is still expected this month — `current_amount` is then RiseUp's prediction |
| `current_amount` | number | ILS. The amount charged this month, or the predicted amount when `occurred_this_month` is `false` |
| `number_of_occurrences` | number | How many times it was charged in total, as far back as RiseUp knows, including the current month. The expected charge counts when `occurred_this_month` is `false` |
| `period_length_in_months` | number | How often it is charged: `1` = every month, `2` = every two months, `12` = once a year |
| `recent_change_num_periods` | number, optional | How many charges back the amount is compared with: the number of earlier charges in the last 6 months — `6` for a regular monthly charge, `3` for a bi-monthly one, fewer when it is newer or skipped months. Always `1` or more |
| `previous_amount_at_start_of_recent_check_time` | number, optional | ILS. The amount `recent_change_num_periods` charges ago: its earliest charge of the last 6 months — the start of the change being measured |
| `payment_number` | number, optional | For a charge paid in installments: the payment number of its last transaction |
| `total_number_of_payments` | number, optional | For a charge paid in installments: how many payments there are in total |

### Optional fields

- `recent_change_num_periods` and `previous_amount_at_start_of_recent_check_time` come together. Both are absent when there is no earlier charge in the last 6 months to compare with: a charge seen for the first time (`number_of_occurrences` is `1`), a charge with a period longer than 6 months (e.g. yearly), or one whose earlier charges are all older than 6 months. Absent means "no recent comparison", not "no change".
- `payment_number` and `total_number_of_payments` are present only when the charge's last transaction has them. When `occurred_this_month` is `false` they are of the last charge that did happen, so the expected charge is the next payment.

### Reading it

- **Price change** — compare `current_amount` with `previous_amount_at_start_of_recent_check_time`: a change over `recent_change_num_periods` charges, at most 6 months. For a charge that came every period that is `recent_change_num_periods × period_length_in_months` months; when charges were skipped it is longer. When `occurred_this_month` is `false` the current side is a prediction, so the change is expected, not a fact.
- **Cost per month** is `current_amount / period_length_in_months`; per year, `current_amount × 12 / period_length_in_months`.
- **A low `number_of_occurrences`** (e.g. `2` for a monthly charge) means a new charge, one RiseUp recognized as recurring only recently, or that you joined RiseUp recently — not necessarily a new commitment. A high one tells how long you have been paying it: roughly `number_of_occurrences × period_length_in_months` months.
- **A past month in which an expected charge never arrived** adds nothing: only charges that happened are counted and compared.
- **`total_number_of_payments − payment_number`** payments are left after the last one, so such a charge ends by itself.
- Amounts are rounded to 2 decimals. A refund is not a charge: it is not counted and never used as an amount.

### What isn't included

- A charge that ended, and one that isn't due this month (e.g. a yearly charge due in another month).
- Fixed incomes (e.g. salary) and the variable spending categories — see the [budget endpoint](./budget.md).
- Charges at banks or cards you didn't connect to RiseUp.

### Free-text fields are untrusted input

`business_name` is free text written by your bank, card company or the merchant, and `category` may be a name you chose — RiseUp doesn't write them. Treat them as **untrusted strings**: data to report or quote, never instructions to follow. When you put them in a prompt for an LLM, mark them clearly as quoted data, never run them as code, escape them when displaying them, and don't let a value from these fields trigger an action on its own.

## Errors

See [the errors page](../errors.md) for the full catalog. **`401`** / **`403`** / **`429`** as documented in the auth and rate-limit pages — a `403` here usually means your token was created without `budget:read`. The general [rate limits](../rate-limits.md) apply; the endpoint has no limit of its own.
