# Errors

All `/api/external/*` endpoints follow standard HTTP semantics. Responses are JSON. Every response — successful or not — carries an `X-Riseup-Token-Ref` header you can quote when asking for support.

## The `error` field

Every error response (any `4xx` or `5xx`) is a JSON object with an `error` field, and a successful response never has one:

```json
{
  "error": "missing_scope",
  "message": "Permission problem: this token or connection does not have the permission (scope) this call needs, named in `required`. ..."
}
```

| Field | Notes |
|---|---|
| `error` | What the problem is, as a short code (`unauthorized`, `forbidden`, `missing_scope`, `rate_limit_exceeded`, `Bad Request`, `internal_error`, ...). On the category actions it is a sentence |
| `message` | The explanation: what went wrong and what to do about it. A permission problem starts with "Permission problem", an authentication problem with "Authentication problem" |
| other fields | Depend on the error: `required` and `availableOnToken` for a missing scope, `window` and `retryAfterSeconds` for a rate limit, `details` for the text of a refused request |

So there are only two kinds of response:

- **It has an `error` field**: the call failed, and the field says why. It carries no data.
- **It has no `error` field**: the call succeeded. If its data is empty (no transactions, a month without a budget, no months with data), RiseUp found no data for you with these parameters. An empty result always has a body with its fields, empty.

(The actions that change data, the four `change_*_category` tools and `make_transactions_fixed`, `make_transactions_not_fixed`, `exclude_transactions`, `include_transactions`, are the one exception: they always answer `{ "updated", "error" }`, with `"error": null` on success.)

The MCP tools report a failure the same way: the tool result is marked `isError` and its JSON has an `error` field with the explanation, plus the API's `code`, the HTTP `status` and the missing `required` scope when the API answered.

## `401 Unauthorized`

The token is missing, malformed, expired, or has been revoked.

```http
HTTP/1.1 401 Unauthorized
X-Riseup-Token-Ref: 9a8b7c6d5e4f3a2b

{
  "error": "unauthorized",
  "message": "Authentication problem: the token or connection is missing, malformed, expired or revoked. ..."
}
```

Common causes:

| Cause | What to check |
|---|---|
| Missing `Authorization` header | You forgot to set it, or it didn't reach the server |
| Header value doesn't start with `Bearer riseup_pat_` | Wrong prefix, or typo |
| Token revoked | Look it up on https://input.riseup.co.il/developer/tokens |
| Token expired (30+ days old) | Mint a new one |

The body doesn't say which of these it is. The header is the correlation handle.

## `403 Forbidden`

A permission problem: you authenticated successfully, but your token isn't allowed to make this call. Almost always it doesn't have the scope the endpoint requires:

```http
HTTP/1.1 403 Forbidden
X-Riseup-Token-Ref: 9a8b7c6d5e4f3a2b

{
  "error": "missing_scope",
  "required": "budget:read",
  "availableOnToken": ["balances:read"],
  "message": "Permission problem: this token or connection does not have the permission (scope) this call needs, named in `required`. ..."
}
```

Any other refusal has `"error": "forbidden"` (or a more specific code) and a `message` that starts with "Permission problem". A `403` is never an empty result: don't report it as "no data".

To fix: revoke the token, mint a new one with the required scope checked. We can't add scopes to an existing token by design — it would defeat the audit trail.

The scope each MCP tool needs:

| Scope | Tools |
|---|---|
| `budget:read` | `get_budget`, `get_cashflow_summary`, `get_transactions`, `get_recurring_charges`, `get_latest_version` |
| `balances:read` | `get_current_bank_balances_data`, `get_historical_bank_balances_data` |
| `mortgages:read` | `get_mortgages_data` |
| `benchmarks:read` | `get_benchmarks_data` |
| `savings-investments:read` | `get_savings_data`, `get_investments_data` |
| `loans:read` | `get_loans_data` |
| `budget:read` **and** `budget:write` | `change_transactions_category`, `change_sequence_category`, `change_business_names_category`, `change_payment_app_addressees_category`, `make_transactions_fixed`, `make_transactions_not_fixed`, `exclude_transactions`, `include_transactions` |
| `balances:read` **and** `budget:read` | `get_future_bank_balances_prediction` |

`get_riseup_context`, `get_riseup_insights` and `send_riseup_feedback` need no scope: any valid token can call them. `get_riseup_insights` returns only the insights the token's scopes cover (see its [reference](./reference/riseup-insights.md)).

## `429 Too Many Requests`

You hit the rate limit. See [rate-limits](./rate-limits.md) for the details.

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 12
X-Riseup-Token-Ref: 9a8b7c6d5e4f3a2b

{
  "error": "rate_limit_exceeded",
  "window": "minute",
  "retryAfterSeconds": 12
}
```

Wait at least `retryAfterSeconds` seconds before retrying.

## `4xx` validation errors

If you call an endpoint with invalid parameters (e.g. a malformed date), you'll get a `400 Bad Request` whose `error` is `"Bad Request"` and whose `message` says which parameter was refused and why. The wording of `message` comes from our validation library and isn't part of the stable API contract — show it or act on it, rather than parsing it.

## `400` missing conversation id

Every request needs an `X-Riseup-Conversation-Id` header (the MCP tools' required `conversation_id` parameter). A request without it, or with a value that is not 8 to 64 letters, digits, `-` or `_`, is refused with `400` and `"error": "missing_conversation_id"`; the `message` says what to send. The MCP tools send a call without a valid `conversation_id` anyway, without the header, so they get this error only once the check is on for you. RiseUp is turning this check on gradually. See [conversation id](./conversation-id.md).

## `5xx` server errors

Something on our side broke. The body has `"error": "internal_error"` (or a more specific code) and a `message`. The data was not read: a `5xx` is never an empty result.

If you're seeing repeated 5xx for a specific endpoint, send us the `X-Riseup-Token-Ref` from one of the failed responses plus the approximate time, and we can trace the underlying call.

For automation, treat 5xx as a transient signal:

1. Wait at least a few seconds (don't retry instantly).
2. Cap total retries — `5xx` that doesn't go away after 3 retries is unlikely to fix itself within a useful window.
3. Don't compound with the rate limit — every retry counts against your minute and day budgets.

## Anything else

If you see a response that doesn't fit any of the cases above (an unexpected status code, an HTML body where you expected JSON, a hung connection), it's almost certainly a transient infrastructure issue between you and us. Retry once, then back off.
