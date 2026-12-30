# Quickstart

Get from zero to your first authenticated call against the RiseUp API in about five minutes.

## 1. Create a Personal Access Token

1. Visit https://input.riseup.co.il/developer/tokens.
2. Click **Create new token** and give it a label (e.g. `Claude Desktop on my laptop`).
3. Select the scopes the token should have: `budget:read` (budget and transactions — needed for the example below), `balances:read` (bank balances), `mortgages:read` (mortgage data), `benchmarks:read` (comparison with similar customers), `savings-investments:read` (savings and investments) and/or `loans:read` (bank loans). See [scopes](./authentication.md#creating-a-token) for what each one gives access to. Then confirm.
4. **Copy the token immediately.** It's shown only once. It looks like:

   ```
   riseup_pat_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   ```

If you lose it, revoke the token and create a new one from the same page.

## 2. Call the API with curl

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  https://input.riseup.co.il/api/external/budget/current
```

`$CONVERSATION_ID` is an id you create (e.g. `CONVERSATION_ID=$(uuidgen)`) and send with every call of one conversation: see [conversation id](./conversation-id.md).

That returns your current month's budget as JSON. The response also includes an `X-Riseup-Token-Ref` header — a short, non-reversible handle for the token you used. Useful for correlating your request with our server-side logs if you ever need support.

## 3. Use it from Claude Desktop

Install the MCP package:

```bash
npm install -g @riseup-oss/mcp
```

Add this to your Claude Desktop config (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "riseup": {
      "command": "npx",
      "args": ["-y", "@riseup-oss/mcp"],
      "env": {
        "RISEUP_PAT": "riseup_pat_..."
      }
    }
  }
}
```

Restart Claude Desktop. Then ask:

> What's my RiseUp budget for this month?

Claude will call the `get_budget` tool, which fetches your budget through the same API and returns the result.

With the matching scopes on your token, you can also ask things like "What's my bank balance?" (`balances:read`), "How much is left on my mortgage?" (`mortgages:read`), "Do I spend more on eating out than similar families?" (`benchmarks:read`), "When can I withdraw my deposits?" or "What's my stock portfolio worth?" (`savings-investments:read`), "How much do I still owe on my loans?" (`loans:read`), or "What will my balance be on the 15th?" (`balances:read` and `budget:read`).

## What's next

- [Authentication](./authentication.md) — token format, headers, revocation.
- [Rate limits](./rate-limits.md) — how often you can call, and what happens when you don't.
- [Errors](./errors.md) — what each error response means.
- [Budget reference](./reference/budget.md) — the three budget endpoints in detail.
- [Transactions reference](./reference/transactions.md) — the transactions endpoint behind `get_transactions`.
- [Recurring charges reference](./reference/recurring-charges.md) — the endpoint behind `get_recurring_charges`.
- [Latest version reference](./reference/latest-version.md) — what a version is, and how to tell that your data changed.
- [Category actions reference](./reference/category-actions.md) — changing categories with a `budget:write` token.
- [Transaction type actions reference](./reference/transaction-type-actions.md) — making a transaction fixed or not fixed, and excluding it from the cashflow or including it back, with a `budget:write` token.
- [Mortgages](./reference/mortgages.md), [current balances](./reference/current-balances.md), [historical balances](./reference/historical-balances.md) and [benchmarks](./reference/benchmarks.md) references — the endpoints behind the other tools.
