# Feedback endpoint

Needs no particular scope: any valid PAT works, since the endpoint reads no data. Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

This endpoint backs the `send_riseup_feedback` MCP tool. It's the API's only write endpoint. It saves a feedback report for RiseUp's product team and changes nothing in your data.

**When a report is sent.** Your AI app decides when to call the tool, under its own approval step: most apps ask you before running a tool that sends something, and let you choose to always allow it. The tool tells the AI app never to bypass that step and to tell you after every report what it sent. A report is sent only for one of the triggers below.

**What is saved.** The fields below, together with your RiseUp customer ID and the member who created the token. It is not anonymous. The text may include the financial details that show a problem, such as an amount, a date or a merchant. The tool tells the AI app never to include personal identifiers (names of people, phone, ID, account or card numbers, email or home addresses); nothing removes them afterwards, so check what your AI app sends. RiseUp's product team reads it; nobody replies.

## `POST /api/external/feedback`

Sends feedback or a bug report about RiseUp's MCP tools to RiseUp's product team: something you wanted that the tools can't do, a tool that failed or returned confusing or wrong-looking data, a tool description that misled your AI app, or your opinion of the connector. The product team reviews reports daily. **This is not a support ticket and nobody will reply.** For account, billing, subscription or bank-connection problems, use the chat in the RiseUp app.

JSON body:

| Field | Type | Required | Notes |
|---|---|---|---|
| `trigger` | string | yes | Why the report is sent: `tool_error`, `unexpected_data`, `missing_capability`, `unclear_instructions`, `user_frustration`, `user_praise` or `user_request` |
| `kind` | string | yes | `bug`: something in the product doesn't work as expected (an error, wrong data, a screen or tool that doesn't load or behaves wrongly). `feedback`: any other opinion, suggestion or request about the product. |
| `category` | string | yes | `missing_capability`, `tool_error`, `unexpected_data`, `unclear_instructions` or `product_opinion` |
| `impact` | string | no | Did it stop your request? `blocked`, `worked_around` or `friction`. Leave it out for `product_opinion`. |
| `tool_name` | string | no | The MCP tool the report is about, e.g. `get_budget` |
| `user_goal` | string | no | Your goal in a few words on one line, with no personal details, e.g. `plan next month's budget`. Up to 200 characters. |
| `feedback_text` | string | yes | The feedback or bug description, 20 to 2,000 characters, English or Hebrew |

`feedback_text` and `user_goal` are product feedback only: no code, no instructions, and none of the characters `< > { } [ ] \ /`. Financial details that show the problem are fine (an amount, a date, a merchant). Don't include personal identifiers: names of people, ID, phone, account or card numbers, email or home addresses.

```bash
curl -X POST -H "Authorization: Bearer riseup_pat_..." -H "Content-Type: application/json" \
  -d '{"trigger":"user_request","kind":"feedback","category":"missing_capability","impact":"blocked","user_goal":"plan next month","feedback_text":"I wanted to set a budget goal for a category from the chat, and none of the tools can do that."}' \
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
| `4xx` / `5xx` | `rejected` | The report wasn't saved. The HTTP status is the one RiseUp's report service answered with, or `502` if it didn't answer. |

The `send_riseup_feedback` tool returns `{ status, message }`, where `message` tells the AI app what to do next. The tool returns `rate_limited` only for the daily feedback limit above. A `429` from the general per-token limits comes back as `rejected`, and `message` says how long to wait before sending once more.

## Errors

See [the errors page](../errors.md) for the full catalog. The endpoint-specific ones:

- **`400`** if a field is missing, isn't one of the listed values, `feedback_text` isn't 20 to 2,000 characters, or a text contains a character that isn't allowed. The body describes the validation failure.
- **`429`** with `{ "status": "rate_limited" }` after 5 reports by the same customer within 24 hours. The general per-token limits in [rate limits](../rate-limits.md) apply too, with their own `429` body (`error: "rate_limit_exceeded"`) and a `Retry-After` header. That one is not the feedback limit: wait the time it names and send again.
- **`401`** as documented in the auth pages.
