---
title: 'REST API Idempotency Keys: Safely Handle Retries'
publishedDate: '2026-09-16'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Make a payment-style POST safe to retry with a scoped key, request fingerprint, atomic database transaction, and replayable response.'
thumbnail: '/images/rest-api-idempotency-key-thumbnail.webp'
topics:
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
  - id: 'reliability'
    name: 'Reliability'
    color: 'green'
---

A client can lose a response after the server has already completed a request. Retrying a payment or order creation without protection may create the same effect twice. This tutorial adds an idempotency key to a POST operation and stores the business result in the same database transaction as the key.

## 🌟 What You Will Build

The API will accept a client-generated key, scope it to the authenticated caller and operation, compare a fingerprint of the validated request, and replay a completed response for a matching retry. Reusing a key with a different payload will be rejected instead of silently returning an unrelated result.

## 📋 Prerequisites

- A REST endpoint that creates a durable business record.
- A relational database with transactions and unique constraints.
- An authenticated caller identity that can scope keys to a tenant or user.

## 🛠️ Step 1: Send a Stable Key with the Request

Create one random key for one user action and reuse it only when retrying that same action. The example follows the syntax in the current IETF Internet-Draft for the `Idempotency-Key` field, where the value is a Structured Field string.

```bash
curl -i https://api.example.test/v1/payments \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: "c7a9a9b8-2f8b-4ff1-939f-2a9035f67c1d"' \
  -d '{"orderId":"order-482","amount":1250,"currency":"USD"}'
```

The first accepted request might return `201 Created` with a payment ID. If the response is lost, send the same operation, key, and payload again. The server should return the stored result rather than create a second payment. A new intentional payment needs a new key.

## 🛠️ Step 2: Persist the Request Identity and Result

A key must be unique within a defined scope, not necessarily across every API caller. Include the authenticated principal and operation in the database key so one tenant cannot collide with another tenant's request.

```sql filename="idempotency.sql"
CREATE TABLE api_idempotency (
    principal_id UUID NOT NULL,
    operation TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    request_hash BYTEA NOT NULL,
    response_status INTEGER,
    response_body JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (principal_id, operation, idempotency_key)
);
```

Compute the fingerprint from a canonical, validated representation of the operation input, not raw JSON bytes whose whitespace or property order may differ. Store the response fields needed to replay the endpoint contract, such as status and body. Do not store credentials or log raw keys unnecessarily.

## 🛠️ Step 3: Claim the Key and Apply the Business Change Atomically

The uniqueness constraint arbitrates simultaneous requests for the same scoped key. In PostgreSQL's usual read-committed transaction flow, an insert that conflicts with an uncommitted key waits for that transaction to finish; the retry can then read the completed result.

```mermaid
flowchart TD
  accTitle: Idempotency key request handling
  accDescr: A request claims a scoped key. A new claim creates a payment and commits its response; an existing key replays the stored response for a matching hash or returns 422 for a mismatch.
    A[Request with scoped key and payload] --> B[Attempt to claim key]
    B --> C{Key claimed?}
    C -->|Yes| D[Create payment and store response]
    D --> E[Commit transaction]
    C -->|No| F[Read stored request hash and response]
    F --> G{Hash matches?}
    G -->|Yes| H[Replay stored response]
    G -->|No| I[Return 422]
```

```sql filename="idempotency.sql"
BEGIN;

INSERT INTO api_idempotency (
    principal_id, operation, idempotency_key, request_hash, expires_at
)
VALUES ($1, 'create-payment', $2, $3, $4)
ON CONFLICT DO NOTHING
RETURNING idempotency_key;

SELECT request_hash, response_status, response_body
FROM api_idempotency
WHERE principal_id = $1
  AND operation = 'create-payment'
  AND idempotency_key = $2
FOR UPDATE;

-- For a newly inserted key, create the payment in this transaction.
-- Store its response on this same row before COMMIT.
COMMIT;
```

The application must record whether `INSERT ... RETURNING` returned a row: one row means this transaction claimed the key; no row means it encountered a conflict. The subsequent `SELECT` is a separate statement so, under read committed, it can see the other transaction's newly committed row. If cleanup deletes that row before the select acquires its lock, roll back and retry the transaction instead of treating the missing row as a completed result.

If this transaction inserted the row, create the payment and update response_status and response_body before committing. If the row already existed, compare its request hash: return the stored response when it matches, or return `422 Unprocessable Content` when the same key is reused with a different payload. On any failure before commit, roll back both the key reservation and the business write. The [IETF Idempotency-Key Internet-Draft](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header) describes key uniqueness, expiry, and error scenarios; as of this article's publication date, it is an Internet-Draft rather than a published RFC.

## 🧪 Step 4: Verify Retries and Failure Windows

Test the contract at the HTTP boundary and inspect the database after each case. Use the same authenticated principal and operation in each retry so the test exercises the intended key scope.

- Send the same key and payload twice. Expect the same status and payment ID, with exactly one payment row.
- Reuse that key with a changed amount. Expect `422` and no second payment.
- Force a database error after the payment insert but before the idempotency response update. Expect the transaction to roll back both writes.
- Simulate a lost response after commit, then retry. Expect the stored response and no duplicate effect.

For two requests arriving at once, define whether the second waits and replays the result or receives `409 Conflict` while the first is still running. If an external provider call is part of the operation, a database transaction cannot make that network effect atomic; write an outbox event in the transaction and use the provider's idempotency support when dispatching it.

## 🛠️ Step 5: Document Key Lifetime and Cleanup

Publish which operations require a key, how clients generate and reuse it, what happens for concurrent duplicates, and how long the server retains a result. The retention period must exceed the supported client retry window. After expiry, the same key may be treated as new, so keep a separate business uniqueness constraint when duplicate creation would remain harmful.

Cleanup should not delete active or recently committed records prematurely. Measure storage growth, remove expired rows in bounded batches, and make the expiry policy consistent across application instances.

---

## 🏁 Conclusion

An idempotency key makes a retry recognizable; a scoped unique constraint and one transaction tie that recognition to the business result. Before production, test concurrent requests and crash windows, document the key contract and retention period, and use an outbox plus downstream idempotency for external side effects.
