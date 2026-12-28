# RiseUp context endpoint

Needs no particular scope: any valid PAT works, since the endpoint reads none of your data. Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

This endpoint backs the `get_riseup_context` MCP tool.

## `GET /api/external/riseup-context`

Returns RiseUp's context: RiseUp's own knowledge of how its cashflow works and how to read your financial data, written for an AI app. It explains what the data of the other endpoints means and how to reason about your cashflow and bank balance.

No parameters. The context is general RiseUp knowledge, the same for every customer. It holds none of your data, so by itself it doesn't answer a question about your own numbers — the other endpoints do.

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  "https://input.riseup.co.il/api/external/riseup-context"
```

## When an AI app should use it

Once, at the start of a conversation, before the other tools, when you want to know your financial state, to understand your cashflow, or when RiseUp's knowledge would help the AI app understand your cashflow and balance better. The AI app then reads the other tools' data in light of it.

The context rarely changes (RiseUp refreshes it at most every 15 minutes), so one call per conversation is enough.

## Response shape

```json
{
  "riseup_context": "…",
  "_meta": { "source": "riseup-external-api", "tokenRef": "9a8b7c6d5e4f3a2b" }
}
```

| Key | Type | Notes |
|---|---|---|
| `riseup_context` | string | RiseUp's context, as text |

## Errors

See [the errors page](../errors.md) for the full catalog. The endpoint-specific ones:

- **`429`** with `{ "error": "riseup_context_daily_limit", "message": "…" }` and no `Retry-After` header, after 20 calls by the same customer within 24 hours, counted across all of the customer's tokens. The `get_riseup_context` tool then fails with an error telling the AI app not to retry today and to continue with the other tools. The general per-token limits in [rate limits](../rate-limits.md) apply too, with their own `429` body (`error: "rate_limit_exceeded"`) and a `Retry-After` header.
- **`502`** / **`503`** when the context is temporarily unavailable. Continue without it and try again later. A call that returned no context doesn't count toward the daily limit.
- **`401`** as documented in the auth pages.
