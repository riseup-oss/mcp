# Latest version endpoint

Requires the `budget:read` scope. Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

This endpoint backs the `get_latest_version` MCP tool.

## What a version is

A **version** is a completed run of RiseUp's logic for a customer. A run can load new transactions from the banks and card companies, and it recalculates the cashflow, so the data the API returns may change from one version to the next: new transactions, a different category, updated totals.

Each version has a **version id**: an integer that only grows over time for a customer (e.g. `3455`, later `3456`). Two reads with the same version id came from the same completed run. A higher id means RiseUp ran again in between and the data may have changed.

RiseUp runs a new version when new bank data arrives (usually daily) and after a change to the customer's data, such as a [category action](./category-actions.md).

## `GET /api/external/latest-version`

Returns the id of the customer's latest completed version. It's a quick lookup and returns no financial data.

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  "https://input.riseup.co.il/api/external/latest-version"
```

## Response shape

```json
{ "version_id": 3455, "_meta": { "source": "riseup-external-api", "tokenRef": "9a8b7c6d5e4f3a2b" } }
```

| Key | Type | Notes |
|---|---|---|
| `version_id` | number \| null | The id of the customer's latest completed version. `null` when the customer has no completed version yet |

## `version_id` in the budget and transactions responses

[`GET /api/external/budget/:budgetDate`](./budget.md) and [`GET /api/external/transactions`](./transactions.md) return the same `version_id`, once at the top level of the response: the latest completed version when that data was read. The two budget endpoints that return an array of budgets carry it on each budget in the array. You don't need to call this endpoint right before or after them.

The version id never holds up the data: if it can't be read within a few seconds, the data is returned with `version_id: null`, and you can get the id from this endpoint.

The id is read right before the data, so it is never newer than the data it came with. In the rare case that a run completes between the two reads, the data is already from the next version: when you later see a higher id and read again, you get the same data.

## When to use it

- **Has anything changed?** Keep the `version_id` of your last read. If the latest id is the same, your data is still current and you can skip the heavier calls.
- **Is my change in the data yet?** A category action is saved right away, but the budget and transactions show it only after a later version completes. Note the version id before the action; once the latest id is higher, a newer version has completed and you can read the data again. It is usually the next version, but not always: a version that was already running when the change was saved doesn't include it. So a higher id is not a confirmation: check that the change is in the data you read, and if it isn't, don't send it again.

To wait for a new version, check a few times with several seconds between the checks, not in a tight loop.

## Rate limit

10 calls per customer per minute, on top of the general limits in [rate limits](../rate-limits.md). Over it you get `429` with `{ "error": "rate_limit_exceeded", "window": "minute", "retryAfterSeconds": 60 }` and a `Retry-After: 60` header: the longest the wait can be.

## Errors

See [the errors page](../errors.md) for the full catalog: `401` for a rejected token, `403` when the token lacks `budget:read`, `429` as above.
