# Future balances endpoint

Requires **both** the `balances:read` and `budget:read` scopes — the prediction is built from your bank balances and the transactions to be billed until the future date. Send your PAT in the `Authorization` header:

```
Authorization: Bearer riseup_pat_...
```

Every response carries `X-Riseup-Token-Ref` for correlation.

Every request needs an `X-Riseup-Conversation-Id` header: an id you create once per conversation and send with every call of it. With the MCP tool it is the required `conversation_id` parameter. See [conversation id](../conversation-id.md).

This endpoint backs the `get_future_bank_balances_prediction_for_private_customers` MCP tool, which is for private customers. For the current balances, see [current balances](./current-balances.md).

## `GET /api/external/future-balances`

Predicts the balance of each of your bank accounts at the end of a future date, if no other transactions happen until then. For each account it starts from the current balance and subtracts expenses / adds incomes of:

- transactions already known with a billing date from the balance's last update until the future date (inclusive) — e.g. credit card charges that will be billed to the account;
- fixed (recurring) expenses and incomes predicted to be billed until the future date that haven't arrived yet.

Variable expenses that haven't happened yet (e.g. future grocery shopping) are not included.

| Parameter | Type | Required | Notes |
|---|---|---|---|
| `futureDateForPrediction` | string | yes | `YYYY-MM-DD`. From today until the end of your next cashflow month. |

```bash
curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  "https://input.riseup.co.il/api/external/future-balances?futureDateForPrediction=2026-11-15"
```

Limitations:

- Only bank accounts whose balance was updated in the last 2 days are included.
- Customers with rolling credit (אשראי מתגלגל) on a credit card aren't supported yet and get an empty `accounts` list.
- An empty `accounts` list means there is no future balance prediction for you.

## Response shape

```json
{
  "accounts": [
    {
      "bankName": "דיסקונט",
      "accountNickname": "Joint account",
      "accountNumberHash": "e792e1",
      "currentBalance": 15200,
      "currentBalanceUpdatedAt": "2026-11-01 13:45",
      "futureDateForPrediction": "2026-11-15",
      "futurePredictedBalance": 13100,
      "amountToBeBilledUntilFuturePredictionDate": 4800,
      "transactionsBilledUntilFuturePredictionDate": [
        { "businessName": "שופרסל", "amount": 3100, "isIncome": false, "billingDate": "2026-11-14" },
        { "businessName": "חצי חינם", "amount": 1700, "isIncome": false, "billingDate": "2026-11-15" }
      ],
      "amountFixedPredictedToBeBilledUntilFuturePredictionDate": -2700,
      "fixedTransactionsPredictedToBeBilledUntilFuturePredictionDate": [
        { "businessName": "חברת החשמל", "amount": 300, "isIncome": false, "predictedBillingDate": "2026-11-14" },
        { "businessName": "משכורת", "amount": 3000, "isIncome": true, "predictedBillingDate": "2026-11-09" }
      ],
      "creditCardsInfo": [
        { "transactionsAmountToBill": 3100, "maxAmountPossiblePerMonth": null },
        { "transactionsAmountToBill": 1700, "maxAmountPossiblePerMonth": null }
      ]
    }
  ],
  "_meta": { "source": "riseup-external-api", "tokenRef": "9a8b7c6d5e4f3a2b" }
}
```

One entry per bank account:

| Key | Type | Notes |
|---|---|---|
| `bankName` | string | The bank's name |
| `accountNickname` | string \| null | The label you gave the account in the RiseUp app; `null` if not set |
| `accountNumberHash` | string \| null | Stable 6-character opaque account identifier — the same as in [current balances](./current-balances.md). Not the account number. |
| `currentBalance` | number | Current balance (ILS) |
| `currentBalanceUpdatedAt` | string | When the current balance was last updated from the bank, `YYYY-MM-DD HH:MM` |
| `futureDateForPrediction` | string | The requested date, `YYYY-MM-DD` |
| `futurePredictedBalance` | number | Predicted balance at the end of `futureDateForPrediction` (ILS); negative means overdraft |
| `amountToBeBilledUntilFuturePredictionDate` | number | Net total of `transactionsBilledUntilFuturePredictionDate`: expenses minus incomes (ILS). `0` when there are none. |
| `transactionsBilledUntilFuturePredictionDate` | array | Known transactions to be billed to this account until the future date: `businessName`, `amount` (positive), `isIncome`, `billingDate` |
| `amountFixedPredictedToBeBilledUntilFuturePredictionDate` | number | Net total of `fixedTransactionsPredictedToBeBilledUntilFuturePredictionDate`: expenses minus incomes (ILS); negative when predicted incomes are larger. `0` when there are none. |
| `fixedTransactionsPredictedToBeBilledUntilFuturePredictionDate` | array | Fixed transactions predicted (not yet arrived) until the future date: `businessName`, `amount` (positive), `isIncome`, `predictedBillingDate`. A prediction — it might change. |
| `creditCardsInfo` | array | One entry per credit card billed to this account with transactions until the future date: `transactionsAmountToBill` (including predicted fixed transactions, ILS) and `maxAmountPossiblePerMonth` (monthly billing cap if the card has rolling credit, else `null`) |

`futurePredictedBalance` = `currentBalance` − `amountToBeBilledUntilFuturePredictionDate` − `amountFixedPredictedToBeBilledUntilFuturePredictionDate`.

## Which of the two prediction tools is for which customer

A RiseUp customer is a private customer or a business customer, and each of the two prediction tools is only for one type: `get_future_bank_balances_prediction_for_private_customers` for a private customer, and `get_future_bank_balances_prediction_for_business_customers` for a business customer. The MCP server lists both tools for every customer. RiseUp decides the customer's type: an AI app calls `get_customer_type` at the start of a conversation (it returns `{ "customer_type": "private_customer" }` or `"business_customer"`) and calls the prediction tool of that type. A call to the tool of the other type fails: the API refuses it with a `409` whose message says which type of customer can't call the tool and names the tool to call instead. The server's instructions and both tools' descriptions say this.

`get_customer_type` asks `GET /api/external/connection` (any valid token) when it is called. When it gets no answer within 5 seconds, or the API fails, it answers `private_customer`: the `409` of a prediction tool then says the customer's real type. Only an authenticated customer is answered: without a valid token (a missing one, or a `401` / `403` of the API) the tool fails with that error, like any other tool.

The API enforces the same rule on a direct call: `GET /api/external/future-balances` refuses a business customer, and `POST /api/external/future-balances-for-business-customers` refuses a private customer, with a `409` whose `error` is `business_customer` or `not_a_business_customer` and whose `message` names the tool to call instead.

## `POST /api/external/future-balances-for-business-customers`

For business customers. It backs the `get_future_bank_balances_prediction_for_business_customers` MCP tool. Same scopes and same prediction, with the incomes, expenses and VAT payments you expect until the future date that RiseUp doesn't predict (for example from your invoicing or accounting system). RiseUp counts them in this answer only and saves none of them, so send them in every call. A private customer can't call it: the call is refused with a `409` (see above).

JSON body:

| Field | Type | Required | Notes |
|---|---|---|---|
| `futureDateForPrediction` | string | yes | `YYYY-MM-DD`. From today until the end of your next cashflow month. |
| `expectedIncomes` | array | no | Incomes expected until the future date that RiseUp doesn't already predict |
| `expectedExpenses` | array | no | Expenses expected until the future date that RiseUp doesn't already predict and are not VAT payments |
| `expectedVatPayments` | array | no | VAT payments expected until the future date. The amount is the VAT to pay, calculated outside RiseUp. |

Each item of the three lists (up to 100 items in a list), all fields required:

| Field | Type | Notes |
|---|---|---|
| `expectedDate` | string | `YYYY-MM-DD`, from today until `futureDateForPrediction`: when it is expected to happen. For a bank account: when the money enters or leaves it. For a credit card: when the card is charged, not its billing date. |
| `expectedAmount` | number | Positive, ILS |
| `label` | string | Who or what it is from or for, up to 100 characters. The characters `< > { } [ ] \ /` in it are replaced with spaces, and a label with nothing else is refused. |
| `accountNumber` | string | A string of exactly 3 digits (e.g. `"045"`, with its leading zeros): the last 3 digits of the number of the bank account or the credit card it goes through. A number, or any other length, is refused with a `400`. |
| `sourceType` | string | `checkingAccount` (a bank account) or `creditCard`: whether `accountNumber` is of a bank account or of a credit card |

RiseUp matches `accountNumber` to your bank accounts or credit cards and adds the transaction to the prediction of its bank account; a credit card's goes to the bank account the card is billed in, and is counted in that card's `creditCardsInfo`. A credit card's transaction is billed in the bank on the card's next billing day from its `expectedDate`, by the day of the month the card's past transactions were billed. When that day is after `futureDateForPrediction` the transaction is not in the balance by then, so it is not counted and is listed apart (see below). A list that is not sent is not the same as an empty one.

```bash
curl -X POST -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" -H "Content-Type: application/json" \
  -d '{"futureDateForPrediction":"2026-11-15","expectedIncomes":[{"expectedDate":"2026-11-10","expectedAmount":5000,"label":"Customer A","accountNumber":"621","sourceType":"checkingAccount"}],"expectedVatPayments":[{"expectedDate":"2026-11-15","expectedAmount":1500,"label":"VAT","accountNumber":"580","sourceType":"creditCard"}]}' \
  "https://input.riseup.co.il/api/external/future-balances-for-business-customers"
```

The response is the one above (it never has an account or card number), with these additions when a list was sent:

- Each expected transaction is among `fixedTransactionsPredictedToBeBilledUntilFuturePredictionDate` of its bank account (`businessName` is its `label`; `predictedBillingDate` is its `expectedDate`, or for a credit card the card's next billing day from it), and every item of that list has a `type`: `prediction` for RiseUp's own, or `expected_incomes`, `expected_expenses`, `expected_vat_payments`. `amountFixedPredictedToBeBilledUntilFuturePredictionDate` and `futurePredictedBalance` include them.
- Each account has the total of each type that goes through it, left out when it is `0`: `amountAddedExpectedIncomesUntilFuturePredictionDate`, `amountAddedExpectedExpensesUntilFuturePredictionDate`, `amountAddedExpectedVatPaymentsUntilFuturePredictionDate` (ILS).
- `expectedTransactionsBilledAfterFuturePredictionDate`: the credit card expected transactions that the card bills after `futureDateForPrediction`, with the same fields. They are not counted in any amount or balance. Left out when there are none.

With or without a list, the response has:

- `expectedTransactionsUsed`: `true` when the expected transactions were used. Should it be `false`, RiseUp ignored them and the balances don't include them.
- `totalFuturePredictedBalance`: the sum of `futurePredictedBalance` of all the accounts (ILS), `null` when `accounts` is empty.

A `400` also answers:

- an expected transaction whose `expectedDate` is not from today until `futureDateForPrediction`;
- an `accountNumber` that matches none of your bank accounts with an up-to-date balance (or none of your credit cards), or more than one;
- a credit card that RiseUp doesn't know in which bank account it is billed, or that has no billed transactions (its billing day is not known).

The body's `message` names the item, and nothing is predicted.

A `409` answers a request with a list (also an empty one) when there is no prediction to add it to: you have rolling credit on a credit card, or no bank account with an up-to-date balance. The body's `message` says which. The expected transactions were not used.

## Errors

See [the errors page](../errors.md) for the full catalog. The endpoint-specific ones:

- **`400`** if `futureDateForPrediction` is missing, isn't a valid `YYYY-MM-DD` date, is before today, or is after the end of your next cashflow month. The body's `message` explains which (the same text is also in `detail`).
- **`409`** when the endpoint is not the one for your type of customer: `error: "business_customer"` on `GET /api/external/future-balances` for a business customer, `error: "not_a_business_customer"` on the `POST` for a private customer. The `message` names the tool to call instead.
- **`401`** / **`403`** / **`429`** as documented in the auth and rate-limit pages — a `403` here usually means your token is missing `balances:read` or `budget:read`; the body's `required` names the missing one.
