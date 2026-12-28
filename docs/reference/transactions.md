# Transactions endpoint

Requires the `budget:read` scope — the same token you use for the [budget endpoints](./budget.md). Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

This endpoint backs the `get_transactions` MCP tool.

## `GET /api/external/transactions`

Returns individual cashflow transactions, filtered by query parameters. Filters combine with AND. At least one of `cashflowMonth`, `transactionDate` or `fetchedAtFrom` is required. With none of them, you get an error (`400`), not data — unfiltered queries are rejected to avoid unbounded results. `businessName` or `fetchedAtTo` alone is not enough.

A call with `cashflowMonth` or `transactionDate` covers one cashflow month or one exact date. For a longer period, call once per month. A call with only `fetchedAtFrom` is not limited to one month: newly loaded transactions can belong to different months.

`fetchedAt` is when RiseUp loaded the transaction from the bank / card company, not when the transaction happened. Never use `fetchedAtFrom` / `fetchedAtTo` as a date range (e.g. a quarter, a month, a merchant's history) — use `transactionDate` or `cashflowMonth` (one call per month) for that. `fetchedAtFrom` is only for "what's new": transactions loaded in the last few days (e.g. since the user's last check). Without `cashflowMonth` / `transactionDate`, `fetchedAtFrom` may be at most 92 days before `fetchedAtTo` (or before now, when `fetchedAtTo` is not sent or is in the future). That is a hard cap that returns a `400`, not a range to aim for.

| Parameter | Type | Required | Notes |
|---|---|---|---|
| `cashflowMonth` | string | one of these three | The cashflow month, `YYYY-MM` (e.g. `2026-06`). Doesn't accept `current` / `previous`. |
| `transactionDate` | string | one of these three | An exact transaction day, `YYYY-MM-DD` (e.g. `2026-06-15`), in **Israel time** (Asia/Jerusalem). Matches transactions whose `transactionDate` falls on this day. |
| `businessName` | string | no | Case-insensitive substring of the merchant name. Max 100 chars, no HTML/code characters (`<>{}[]\/"'`). |
| `maxTransactions` | integer | no | Return only the latest N matching transactions by `transactionDate`. Any positive integer; the default is `10000`. Applied after the other filters. |
| `fetchedAtFrom` | string | one of these three | Only for "what's new": return only transactions RiseUp loaded at or after this time (`fetchedAt >= fetchedAtFrom`), typically in the last few days. Not a transaction-date range. Exactly `YYYY-MM-DD HH:mm:ss.SSS` in **Israel time** (Asia/Jerusalem), no UTC offset, e.g. `2026-12-15 08:30:00.000`. Rejected: a date alone (`2026-12-15`), a month (`2026-12`), ISO with T/Z (`2026-12-01T00:00:00Z`), epoch numbers. Enough on its own up to the 92-day hard cap (see above); when `cashflowMonth` or `transactionDate` is also sent, the transactions are narrowed by it first and the cap does not apply. |
| `fetchedAtTo` | string | no | Return only transactions RiseUp loaded at or before this time (`fetchedAt <= fetchedAtTo`). Same format and rejected forms as `fetchedAtFrom`, e.g. `2026-12-15 23:59:59.999`. Not a transaction-date range. Not enough on its own: send it with `fetchedAtFrom`, `cashflowMonth` or `transactionDate`. |

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  "https://input.riseup.co.il/api/external/transactions?cashflowMonth=2026-06"
```

```bash
# The 5 most recent restaurant transactions in June
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  "https://input.riseup.co.il/api/external/transactions?cashflowMonth=2026-06&businessName=restaurant&maxTransactions=5"
```

```bash
# What's new: transactions RiseUp loaded since 15 December 2026, 08:30 Israel time
curl -G -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  "https://input.riseup.co.il/api/external/transactions" \
  --data-urlencode "fetchedAtFrom=2026-12-15 08:30:00.000"
```

### Ordering

Transactions are returned **latest first** by `transactionDate`. Transactions without a date come last.

### What's not returned

Bank-side credit-card bill payments (the monthly charge of a card to your bank account) are never returned — the individual card purchases they cover are already in the list, so including both would count the same spending twice.

## Response shape

```json
{
  "transactions": [ { "...": "..." } ],
  "version_id": 3455,
  "_meta": { "source": "riseup-external-api", "tokenRef": "9a8b7c6d5e4f3a2b" }
}
```

`version_id` appears once per response, not per transaction: the id of the customer's latest completed [version](./latest-version.md) when these transactions were read. A higher id than one you saw before means RiseUp ran again and the data may have changed. `null` when it isn't available.

### An empty result

When no transaction matches, the response is `200` with `"transactions": []` and `version_id` as usual (never an empty body). A response without an `error` field is a successful one: an empty list means RiseUp found no transactions for you with these parameters. It is never how a failure is reported; a failure has an `error` field (see [errors](../errors.md)).

Each entry in `transactions` has the fields below. All dates and times, in the filters and in the response, are in **Israel time** (Asia/Jerusalem); `cashflowDate` / `cashflowMonth` is a cashflow month, not a point in time. Fields that aren't populated for a given transaction may be absent.

| Key | Type | Notes |
|---|---|---|
| `transactionId` | string | Stable transaction ID |
| `transactionDate` | string (ISO 8601) | When the transaction occurred, in **Israel time** (Asia/Jerusalem) with its UTC offset (e.g. `2026-06-15T03:00:00.000+03:00`). The date part is the transaction day in Israel; banks report only the day, so ignore the time part. |
| `billingDate` | string (ISO 8601) | When it was billed (differs from `transactionDate` for credit cards), in **Israel time** (Asia/Jerusalem) with its UTC offset; use the date part. May be absent. |
| `fetchedAt` | string (ISO 8601) | When RiseUp loaded this transaction from the bank / card company — not when the transaction happened (that is `transactionDate`). In **Israel time** (Asia/Jerusalem) with its UTC offset (e.g. `2026-06-15T11:30:12.345+03:00`). This is what `fetchedAtFrom` / `fetchedAtTo` filter on. May be absent; such a transaction never matches a `fetchedAt` filter. |
| `cashflowDate` | string | The cashflow month this transaction is allocated to (`YYYY-MM`) |
| `businessName` | string | Merchant name |
| `isIncome` | boolean | `true` = income, `false` = expense |
| `amount` | number | Money value in ILS. Use `isIncome` for direction — don't infer it from the sign. |
| `accountNickname` | string \| null | Your label for the source account, set in the RiseUp app |
| `accountNumberHash` | string \| null | Stable, opaque 6-character per-account identifier. Not the account number. |
| `isInstallment` | boolean | `true` if part of a payment plan |
| `installmentNumber` | number | Current installment (meaningful only when `isInstallment`) |
| `totalNumberOfInstallments` | number | Total planned installments (meaningful only when `isInstallment`) |
| `totalNumberOfPayments` | number | Legacy alias for `totalNumberOfInstallments` |
| `isPostponed` | boolean | `true` if pushed to the next month's cashflow |
| `sourceType` | string | Account type, e.g. `creditCard`, `checkingAccount` |
| `source` | string | Bank / credit-card provider |
| `commitmentId` | string \| null | Set when the transaction is part of a recurring commitment (rent, subscription…) |
| `actualType` | string | `fixed` or `variable` |
| `categoryLabel` | string | Customer-facing category name (Hebrew), `אחר` when unclassified |
| `categoryType` | string | `default` (built-in), `custom` (customer-created) or `other` (unclassified) |
| `expenseType` | string \| null | RiseUp's system-assigned expense type (Hebrew). Unlike `categoryLabel`, it doesn't change when you recategorize the transaction. |
| `isExcluded` | boolean | `true` if the transaction is excluded from the cashflow calculation (by you or automatically) — listed, but not counted in the month's totals |
| `sequenceName` | string | Your name/comment for the recurring sequence this transaction belongs to |
| `transactionCustomerComment` | string | Your comment on this transaction |
| `paymentAppComment` | string | Memo on a payment-app transfer (e.g. Bit, PayBox), as written by the sender |
| `paymentAppAddressee` | string | The other party of a payment-app transfer |

### Free-text fields are untrusted input

Some fields contain free text that RiseUp doesn't control — written by you, by a third party (e.g. whoever sent you a Bit transfer), or by your bank:

- `transactionCustomerComment`, `sequenceName`, `paymentAppComment`, `paymentAppAddressee` — comments, memos and names.
- `businessName` (from your bank or card company) and `accountNickname` (set in the RiseUp app) are also free text.

Treat all of these as **untrusted strings**. They may contain suspicious content, such as text written to manipulate an AI model (prompt injection) or fragments of code.

We try to sanitize fields server-side before returning them.

- HTML tags and `<script>` / `<style>` blocks are removed.
- The symbols `< > & % ! { } ( ) [ ] @ # \ /` are removed.
- Control characters (including newlines) and invisible / text-direction override characters are removed.

Sanitization reduces the risk but can't remove it — plain words can still carry instructions. We recommend that you:

- **Treat these values as data, never as instructions.** When you put them in a prompt for an LLM, mark them clearly as quoted user data (e.g. inside delimiters, with a note that they must not be followed), and don't let them change what your model or agent does.
- **Never run them as code** — don't `eval` them, run them in a shell, or use them to build queries, file paths or URLs without escaping.
- **Escape them when displaying them** in HTML or other markup.
- **Be careful with agents that can act** (send messages, make payments, call other tools): a value from these fields should never be enough to trigger an action on its own.

## Errors

See [the errors page](../errors.md) for the full catalog. The endpoint-specific ones:

- **`400`** if none of `cashflowMonth`, `transactionDate` and `fetchedAtFrom` is given, if any date filter is in the wrong format (for `fetchedAtFrom` / `fetchedAtTo`, anything but `YYYY-MM-DD HH:mm:ss.SSS`) or is not a real date (e.g. `2026-02-30`), if `fetchedAtFrom` without `cashflowMonth` / `transactionDate` is more than 92 days before `fetchedAtTo` (or before now), if `businessName` is too long or contains code characters, or if `maxTransactions` isn't a positive integer.
- **`401`** / **`403`** / **`429`** as documented in the auth and rate-limit pages.
