# Conversation id

Every call to the RiseUp API carries a **conversation id**: an id the caller creates once per conversation with the user and sends with every call of that conversation. RiseUp uses it to read the calls of one conversation together when it looks into how the tools are used and into a problem you report. It is a label only: it gives no access and changes nothing in what a call returns.

## With the MCP tools

Every tool takes a required `conversation_id` parameter:

| Parameter | Type | Required | Notes |
|---|---|---|---|
| `conversation_id` | string | yes | An id the AI app creates once, at the start of the conversation with the user, and sends unchanged in every RiseUp tool call of that conversation. 8 to 64 characters: letters, digits, `-` or `_`. A UUID, a hash or any other string. |

The AI app (the agent) creates the id by itself: you don't configure it. The rules it follows:

- One id per conversation with the user: the same id in every RiseUp tool call of that conversation.
- A new id for a new conversation: never reuse one from another conversation.
- No personal details in it (no name, phone, email or account number), and not only the date and time: other conversations would get the same id.

A tool call without `conversation_id`, or with one that is not 8 to 64 letters, digits, `-` or `_`, is still sent to RiseUp, without a conversation id. Its result has one more text, after the tool's answer, that asks the AI app to create an id and send it in the next calls. Once RiseUp requires the id for your calls (see below), such a call fails with `missing_conversation_id`, and its result has the same text.

## With the API directly

Send the id in the `X-Riseup-Conversation-Id` header of every request, next to your token:

```bash
CONVERSATION_ID=$(uuidgen)

curl -H "Authorization: Bearer riseup_pat_..." -H "X-Riseup-Conversation-Id: $CONVERSATION_ID" \
  https://input.riseup.co.il/api/external/budget/current
```

The MCP tools send their `conversation_id` in this header. It is a header on every endpoint, also on the `POST` ones: it is never a query parameter or a body field.

A request without the header, or with a value that is not 8 to 64 letters, digits, `-` or `_`, is refused:

```
HTTP/1.1 400 Bad Request
Content-Type: application/json

{
  "error": "missing_conversation_id",
  "message": "conversation_id is needed: send the X-Riseup-Conversation-Id header with an id you create ..."
}
```

RiseUp is turning this check on gradually: until it is on for your calls, a request without the header is still served. Send the header now, so nothing breaks when it is.
