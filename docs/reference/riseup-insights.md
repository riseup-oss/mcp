# RiseUp insights endpoint

Needs no particular scope: any valid PAT can call it. What it returns depends on the token's scopes — see [Scopes](#scopes). Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

This endpoint backs the `get_riseup_insights` MCP tool.

## `GET /api/external/riseup-insights`

Returns RiseUp's insights for you: short texts RiseUp wrote about your current financial and cashflow state, with your own numbers in them, and suggestions how to improve it. The other endpoints return the data itself; this one returns what RiseUp already concluded from it.

| Parameter | Type | Required | Notes |
|---|---|---|---|
| `maxInsights` | integer | no | The most insights to return, 1 to 10. Default 3. |

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  "https://input.riseup.co.il/api/external/riseup-insights?maxInsights=3"
```

## When an AI app should use it

When you want insights from RiseUp on your current financial or cashflow state, ask what you should pay attention to, or ask for suggestions how to improve your finances.

## The same insights can come back

Each call returns the insights that are relevant now, the most relevant first.

- The endpoint doesn't remember what it returned before. A later call can return the same insights again, so an insight isn't new just because it was returned again.
- An insight you already saw in the RiseUp app might not be returned.
- A call doesn't mark an insight as seen in the app, and doesn't change which insights the app shows you.

## Response shape

```json
{
  "insights": [
    "החודש צפוי להסתיים עם עודף של 260 ₪. אפשר להעביר אותו לחיסכון.",
    "ההוצאה על סופר גבוהה החודש ב-400 ₪ מהממוצע שלך."
  ],
  "_meta": { "source": "riseup-external-api", "tokenRef": "9a8b7c6d5e4f3a2b" }
}
```

| Key | Type | Notes |
|---|---|---|
| `insights` | string[] | One text per insight, usually in Hebrew, the most relevant first. At most `maxInsights`. |

An empty `insights` list means RiseUp has no insights for you right now that your token's scopes cover. It is not an error. When insights exist but none of them can be returned at the moment, the answer is a `503` (see [Errors](#errors)), never an empty list.

## Scopes

Each insight names the scopes of the data it is about: an insight about your loans needs `loans:read`, one about your cashflow and bank balance needs `budget:read` and `balances:read`. An insight is returned only when your token has **all** of its scopes. An insight that names no scope is returned to any token.

So the same call returns fewer insights, or none, for a token with fewer scopes. Insights your token doesn't cover are left out silently: there is no `403` for them, and they don't count toward `maxInsights`.

## Errors

See [the errors page](../errors.md) for the full catalog. The endpoint-specific ones:

- **`400`** if `maxInsights` isn't a whole number from 1 to 10.
- **`503`** with `{ "error": "riseup_insights_unavailable" }` when RiseUp has insights for you but none of them could be completed right now. It doesn't mean there are none: try again later.
- **`401`** / **`429`** as documented in the auth and rate-limit pages. A token that lacks an insight's scopes gets no `403`: that insight is just not returned.
