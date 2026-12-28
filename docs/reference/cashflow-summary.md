# Cashflow summary endpoint

Requires the `budget:read` scope — the same token you use for the [budget endpoints](./budget.md). Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

This endpoint backs the `get_cashflow_summary` MCP tool.

## `GET /api/external/cashflow-summary`

Returns your income, expenses and net for each cashflow month in a range, with the totals and monthly averages of the months that already ended.

| Query parameter | Type | Required | Notes |
|---|---|---|---|
| `fromMonth` | `YYYY-MM` | yes | The first cashflow month |
| `toMonth` | `YYYY-MM` | yes | The last cashflow month, included. At most 24 months from `fromMonth` |
| `includeCategories` | boolean | no | `true` adds each month's amount per category. Default `false` |

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  "https://input.riseup.co.il/api/external/cashflow-summary?fromMonth=2026-04&toMonth=2026-06&includeCategories=true"
```

## Response shape

```json
{
  "currentCashflowMonth": "2026-06",
  "months": [
    {
      "cashflowMonth": "2026-05",
      "isInProgress": false,
      "income": 15000,
      "fixedIncome": 14000,
      "variableIncome": 1000,
      "expenses": 12500,
      "fixedExpenses": 7000,
      "trackedCategoryExpenses": 3500,
      "variableExpenses": 2000,
      "net": 2500,
      "categories": [
        { "group": "fixedIncome", "name": "משכורת", "amount": 14000 }
      ]
    }
  ],
  "completedMonths": {
    "monthsCount": 1,
    "totals": { "income": 15000, "expenses": 12500, "net": 2500 },
    "monthlyAverages": { "income": 15000, "expenses": 12500, "net": 2500 }
  },
  "monthsWithoutData": ["2026-04"],
  "_meta": { "source": "riseup-external-api", "tokenRef": "9a8b7c6d5e4f3a2b" }
}
```

The example is shortened: `totals` and `monthlyAverages` have the same amount fields as a month, and `categories` lists every category.

| Key | Type | Notes |
|---|---|---|
| `currentCashflowMonth` | `YYYY-MM` | Your current cashflow month. It may differ from the calendar month when your cashflow starts on a day other than the 1st |
| `months` | array | Oldest first, only months with data |
| `months[].isInProgress` | boolean | `true` for the current month, whose amounts are only what happened so far |
| `months[].income` | number | `fixedIncome` + `variableIncome` |
| `months[].expenses` | number | `fixedExpenses` + `trackedCategoryExpenses` + `variableExpenses` |
| `months[].net` | number | `income` − `expenses` |
| `months[].categories` | array | Only with `includeCategories=true`. `{ group, name, amount }`, largest first |
| `completedMonths` | object \| null | `monthsCount`, `totals` and `monthlyAverages` of the months that already ended; `null` when there are none |
| `monthsWithoutData` | array | Requested months with no transactions: before your cashflow data starts, or in the future |

Amounts are in ILS and are what actually happened: planned amounts, expected income and transactions excluded from your cashflow are not included. A refund in a tracked category lowers that category's expense and isn't counted as income. The `השקעה וחיסכון` category is money you put aside; it is part of `expenses` and `net`, and in one month it can appear in both the `fixedExpenses` and `trackedCategoryExpenses` groups.

## An empty result

When none of the requested months has data, the response is `200` with `"months": []`, `"completedMonths": null` and the months listed in `monthsWithoutData`. A response without an `error` field is a successful one: empty data means RiseUp found no data for you in these months. It is never how a failure is reported; a failure has an `error` field (see [errors](../errors.md)).

## Errors

See [the errors page](../errors.md) for the full catalog. The endpoint-specific one:

- **`400`** when a month is missing or isn't `YYYY-MM`, `fromMonth` is after `toMonth`, or the range is longer than 24 months.
