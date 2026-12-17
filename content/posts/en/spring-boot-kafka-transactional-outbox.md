---
title: 'Spring Boot and Kafka Transactional Outbox: Reliable Event Publishing'
publishedDate: '2026-08-08'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a Spring Boot outbox relay that commits business data and events together, publishes to Kafka with retries, and handles duplicate delivery safely.'
thumbnail: '/images/spring-boot-kafka-transactional-outbox-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
  - id: 'messaging'
    name: 'Messaging'
    color: 'brown'
---

Writing an order to a database and publishing its event to Kafka are two separate operations. If the database commits but Kafka is unavailable, downstream services never hear about the order; reversing the order can publish an event for a transaction that later rolls back. The transactional outbox stores the event in the same database transaction as the business change, then a relay publishes it asynchronously.

## 🌟 What You’ll Build

The example uses Spring Boot, PostgreSQL, and Kafka. A transaction inserts an order and an outbox row together. A relay claims pending rows, publishes each event with its aggregate ID as the Kafka key, and marks it only after the broker acknowledges it. A consumer records event IDs in an inbox table alongside its own database effect, making redelivery harmless. This is an at-least-once design: it avoids losing committed events, but it does not promise end-to-end exactly-once processing.

```mermaid
flowchart LR
  accTitle: Transactional outbox and inbox flow
  accDescr: An order and outbox row are written in one database transaction. A relay publishes to Kafka; the consumer records an inbox entry and its business effect in another transaction.
  A[Order request] --> B[Order and outbox row in one database transaction]
  B --> C[Relay claims and publishes event]
  C --> D[Kafka]
  D --> E[Consumer]
  E --> F[Inbox entry and business effect in one database transaction]
```

## 📋 Prerequisites

- Java 17 or later and a Spring Boot application with Spring JDBC, Spring Kafka, and PostgreSQL driver dependencies managed by the Spring Boot parent or BOM.
- PostgreSQL and Kafka available locally, plus a topic named `orders.events`.
- A database user allowed to create and update the application and outbox tables.
- Familiarity with `@Transactional` and Kafka consumer groups.

Spring’s transaction documentation describes the proxy-based `@Transactional` boundary; keep the method on a Spring-managed service and call it through that bean, rather than using self-invocation. See [Spring transaction management](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative.html).

## 🛠️ Step 1: Configure the Database and Producer

Let Spring Boot manage compatible dependency versions. Configure the connection and a durable producer acknowledgement; producer idempotence can reduce duplicates caused by producer retries, but it does not replace the outbox or consumer deduplication.

```properties filename="application.properties"
spring.datasource.url=jdbc:postgresql://localhost:5432/orders
spring.datasource.username=app
spring.datasource.password=change-me
spring.kafka.bootstrap-servers=localhost:9092
spring.kafka.producer.acks=all
spring.kafka.producer.properties.enable.idempotence=true
spring.kafka.producer.key-serializer=org.apache.kafka.common.serialization.StringSerializer
spring.kafka.producer.value-serializer=org.apache.kafka.common.serialization.StringSerializer
spring.kafka.consumer.group-id=billing
spring.kafka.consumer.enable-auto-commit=false
spring.kafka.consumer.key-deserializer=org.apache.kafka.common.serialization.StringDeserializer
spring.kafka.consumer.value-deserializer=org.apache.kafka.common.serialization.StringDeserializer
spring.kafka.listener.ack-mode=record
```

`KafkaTemplate.send` is asynchronous and returns a future; the relay below waits for that result before updating the outbox. See the [Spring Kafka sending messages reference](https://docs.spring.io/spring-kafka/reference/kafka/sending-messages.html).

## 🛠️ Step 2: Store the Business Change and Event Together

Create an outbox row in the same database transaction as the order. Keep a stable event ID and an aggregate sequence so consumers can deduplicate and detect gaps.

```sql
CREATE TABLE orders (
  id UUID PRIMARY KEY,
  customer_id UUID NOT NULL,
  sku TEXT NOT NULL
);

CREATE TABLE outbox_event (
  event_id UUID PRIMARY KEY,
  aggregate_id UUID NOT NULL,
  aggregate_sequence BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ,
  lease_id UUID,
  UNIQUE (aggregate_id, aggregate_sequence)
);
```

In the service, serialize the event including `eventId`, `aggregateId`, `sequence`, `type`, and `data`; then insert both records with `JdbcTemplate`. This is an excerpt: define `EventEnvelope`, `toJson`, and the injected `jdbc` field for your application.

```java
@Transactional
public UUID placeOrder(UUID customerId, String sku) {
    UUID orderId = UUID.randomUUID();
    jdbc.update("INSERT INTO orders(id, customer_id, sku) VALUES (?, ?, ?)",
            orderId, customerId, sku);

    UUID eventId = UUID.randomUUID();
    String payload = toJson(new EventEnvelope(
            eventId, orderId, 1, "OrderPlaced", Map.of("sku", sku)));
    jdbc.update("""
        INSERT INTO outbox_event(event_id, aggregate_id, aggregate_sequence,
                                 event_type, payload)
        VALUES (?, ?, 1, 'OrderPlaced', CAST(? AS jsonb))
        """, eventId, orderId, payload);
    return orderId;
}
```

Use your domain’s persisted version for later events instead of hard-coding sequence `1`. If either insert fails, the transaction rolls both back. There is no Kafka call inside this transaction.

## 🛠️ Step 3: Relay Events with Leases and Retries

Poll in a scheduled worker. Generate a fresh UUID for each claim. In a short database transaction, claim one eligible row, set its lease and token, and commit before contacting Kafka. Bind the UUID to the query parameter. This PostgreSQL query atomically claims the earliest eligible row while preventing later unpublished events for the same aggregate from overtaking it:

```sql
WITH candidate AS (
  SELECT o.event_id
  FROM outbox_event o
  WHERE o.published_at IS NULL
    AND o.next_attempt_at <= now()
    AND (o.locked_until IS NULL OR o.locked_until < now())
    AND NOT EXISTS (
      SELECT 1 FROM outbox_event earlier
      WHERE earlier.aggregate_id = o.aggregate_id
        AND earlier.published_at IS NULL
        AND earlier.aggregate_sequence < o.aggregate_sequence
    )
  ORDER BY o.created_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED
)
UPDATE outbox_event o
SET locked_until = now() + interval '30 seconds', lease_id = ?
FROM candidate c
WHERE o.event_id = c.event_id
RETURNING o.*;
```

Run it inside a short transaction and commit the lease before contacting Kafka. The lease should exceed the bounded send timeout and be renewed for longer work, with renewal conditional on the current token. PostgreSQL documents row-locking clauses in [`SELECT`](https://www.postgresql.org/docs/current/sql-select.html).

Publish the claimed payload with the aggregate ID as key, then mark the row published in a new database transaction:

```java
kafkaTemplate.send("orders.events", event.aggregateId().toString(), event.payload())
        .get(10, TimeUnit.SECONDS);
int updated = outboxRepository.markPublished(event.eventId(), event.leaseId());
if (updated == 0) {
    throw new IllegalStateException("outbox lease lost after send");
}
```

Implement `markPublished` with a conditional update and check its affected-row count. Bind the event ID and the claim's UUID, respectively:

```sql
UPDATE outbox_event
SET published_at = now(), locked_until = NULL, lease_id = NULL
WHERE event_id = ? AND lease_id = ? AND published_at IS NULL;
```

On timeout or send failure, leave the row unpublished and update `attempts`, `next_attempt_at`, and the lease using the same event ID and lease-token condition; use capped exponential backoff. A zero row count means another worker owns the claim or has already completed it; the stale worker must not overwrite that state. The relay must not mark a failed send as published. If Kafka accepted a record but the relay crashed before its database update, it will send the same event again; that duplicate is expected. A poison event blocks later events for its aggregate, so alert and repair or explicitly replay it rather than silently skipping it. Configure retry/error behavior deliberately; Spring Kafka documents listener error handlers and backoff in its [error-handling reference](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html).

## 🧪 Step 4: Make the Consumer Idempotent and Preserve Order

Create an inbox table with a unique event ID. In one consumer-side database transaction, insert the ID first; apply the local business effect only when the insert succeeds. A duplicate conflicts and becomes a no-op.

```sql
CREATE TABLE processed_event (
  event_id UUID PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

```java
@KafkaListener(topics = "orders.events", groupId = "billing")
public void onEvent(String json) throws JsonProcessingException {
    EventEnvelope event = objectMapper.readValue(json, EventEnvelope.class);
    transactionTemplate.executeWithoutResult(status -> {
        int inserted = jdbc.update("""
            INSERT INTO processed_event(event_id) VALUES (?)
            ON CONFLICT DO NOTHING
            """, event.eventId());
        if (inserted == 1) billingService.apply(event);
    });
}
```

The inbox insert and effect must use the same database transaction. With record acknowledgement configured, let the listener return only after the transaction commits; a handler or commit failure must not acknowledge the offset. A duplicate event ID skips the effect. Use the aggregate ID as the Kafka record key: records with the same key go to the same partition and Kafka preserves append order within it. Keep one in-flight relay event per aggregate and validate sequence at consumers; defer a later event if a gap appears. A lease alone cannot fence a stale publisher whose send outlives its lease, so strict order across relay failover also requires ownership fencing or stable single-publisher sharding. Changing a topic’s partition count can remap keys. Kafka’s [delivery-semantics documentation](https://kafka.apache.org/documentation/#semantics) distinguishes broker guarantees from application-level processing.

## 🧪 Step 5: Verify Failure Cases and Operate the Outbox

These snippets are not a complete application: first implement the envelope, repository, scheduled relay, retry updates, and consumer business effect in your project. Then run that application's tests with `./mvnw test` (or `./gradlew test`). Check that a failed order transaction leaves neither row; with Kafka stopped, committed orders retain unpublished outbox rows; after Kafka returns, the relay publishes them; and stopping the relay after broker acknowledgement can produce a duplicate while the inbox applies the effect once. Also let one lease expire, claim the row with a new token, and verify that an update with the old token affects zero rows while the new owner can mark it published. Check test output and database rows for each result.

Monitor the age of the oldest unpublished row, retry counts, lease expirations, and consumer lag. Delete published rows only after your replay and audit retention window; use bounded batches to avoid long locks. For example, select up to 1,000 rows older than the retention cutoff in a CTE and delete those IDs, repeating the statement until no rows remain. Keep event payloads versioned and ensure schema changes remain readable by deployed consumers.

---

## 🏁 Conclusion

The outbox closes the database-to-Kafka dual-write gap by committing business state and the event record together; a leased relay, stable aggregate key, and transactional inbox make retries and duplicates manageable without claiming end-to-end exactly-once delivery. Before production, add metrics and alerts, test relay failover and poison-event recovery, and document the event-retention and replay policy.
