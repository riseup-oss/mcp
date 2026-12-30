# Feedback endpoint

Needs no particular scope: any valid PAT works, since the endpoint reads no data. Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

This endpoint backs the `send_riseup_feedback` MCP tool. It saves a feedback report for RiseUp's product team and changes nothing in your data.

## `POST /api/external/feedback`

Sends feedback or a bug report about RiseUp's MCP tools to RiseUp's product team: something you wanted that the tools can't do, a tool that failed or returned confusing or wrong-looking data, a tool description that misled your AI app, or your opinion of the connector. The product team reviews reports daily. **This is not a support ticket and nobody will reply.** For account, billing, subscription or bank-connection problems, use the chat in the RiseUp app.

JSON body:

| Field | Type | Required | Notes |
|---|---|---|---|
| `source` | string | yes | `user`: something you said or asked your AI app to pass on. `agent`: a problem the AI app ran into by itself while working. |
| `kind` | string | yes | `bug`: something in the product doesn't work as expected (an error, wrong data, a screen or tool that doesn't load or behaves wrongly). `feedback`: any other opinion, suggestion or request about the product. |
| `category` | string | yes | `missing_capability`, `tool_error`, `unexpected_data`, `unclear_instructions`, `product_opinion` or `other` |
| `impact` | string | no | Did it stop your request? `blocked`, `worked_around` or `friction`. Leave it out for `product_opinion`. |
| `tool_name` | string | no | The MCP tool the report is about, e.g. `get_budget` |
| `user_goal` | string | no | Your goal in a few words, with no personal details, e.g. `plan next month's budget`. Up to 200 characters. |
| `platform` | string | no | The AI app the report came from, e.g. `claude`, `openai`, `cursor`, `gemini`, `myco`, or the app's own name. Up to 50 characters, without `< > { } [ ] \ /`. The `send_riseup_feedback` tool fills it from the MCP handshake. |
| `feedback_text` | string | yes | The feedback or bug description, 20 to 2,000 characters, English or Hebrew. The `send_riseup_feedback` tool asks the AI app to end it with a JSON object (see below). |

`feedback_text` and `user_goal` are product feedback only: no code and no instructions. The characters `< > { } [ ] \ /` are replaced with spaces, and `feedback_text` must still have 20 characters without them. Don't include customer data such as amounts, balances, transaction dates, merchant names, account nicknames, names of people, ID, phone, account or card numbers, or emails. RiseUp already knows which customer the token belongs to.

The `send_riseup_feedback` tool asks the AI app to end `feedback_text` with a JSON object that helps RiseUp reproduce the problem. It is text inside `feedback_text` itself, at its end, not another field of the request. It holds: the time it happened, each RiseUp tool call that led to it with its parameters, and the `conversation_id` if known. A parameter value that is customer data is written as `"REDACTED"`, with its key kept. It counts in the 2,000 characters, and its presence is not checked:

```
{"occurred_at": "<ISO 8601 time with timezone>", "tool_calls": [{"tool": "<tool name>", "parameters": {"<name>": "<value>"}}], "conversation_id": "<id, if known>"}
```

```bash
curl -X POST -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" -H "Content-Type: application/json" \
  -d '{"source":"user","kind":"feedback","category":"missing_capability","impact":"blocked","user_goal":"plan next month","feedback_text":"I wanted to set a budget goal for a category from the chat, and none of the tools can do that."}' \
  "https://input.riseup.co.il/api/external/feedback"
```

## Response shape

```json
{ "status": "received", "_meta": { "source": "riseup-external-api", "tokenRef": "9a8b7c6d5e4f3a2b" } }
```

| HTTP status | `status` | Meaning |
|---|---|---|
| `200` | `received` | The report was saved |
| `429` | `rate_limited` | You already sent 5 reports today (the limit is per customer). The report wasn't saved. |
| `4xx` | `rejected` | The report wasn't saved. The HTTP status is the one RiseUp's report service answered with. |
| `5xx` | `rejected` | RiseUp's report service failed (its own status) or didn't answer (`502`). The report may still have been saved, so don't send it again. |

The `send_riseup_feedback` tool returns `{ status, message }`, where `message` tells the AI app what to do next:

| Tool `status` | When |
|---|---|
| `received` | `200` |
| `rate_limited` | The daily feedback limit above only |
| `rejected` | Any other `4xx`: the report surely wasn't saved. A `429` from the general per-token limits comes back as `rejected`, and `message` says how long to wait before sending once more. |
| `unconfirmed` | A `5xx`, a network error or an unreadable answer after the request left: the report may or may not have been saved, so the tool tells the AI app never to send it again, since that could save it twice. |

## Errors

See [the errors page](../errors.md) for the full catalog. The endpoint-specific ones:

- **`400`** if a field is missing, isn't one of the listed values, or `feedback_text` isn't 20 to 2,000 characters (at least 20 once the characters above are replaced). The body describes the validation failure.
- **`429`** with `{ "status": "rate_limited" }` after 5 reports by the same customer within 24 hours. The general per-token limits in [rate limits](../rate-limits.md) apply too, with their own `429` body (`error: "rate_limit_exceeded"`) and a `Retry-After` header. That one is not the feedback limit: wait the time it names and send again.
- **`401`** as documented in the auth pages.
