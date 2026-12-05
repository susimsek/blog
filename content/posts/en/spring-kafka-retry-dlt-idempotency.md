---
title: 'Reliable Spring Kafka Consumers: Retries, Dead-Letter Topics, and Idempotency'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Build a Spring Kafka consumer with bounded retries, a monitored dead-letter topic, and a database inbox that makes redelivery safe.'
thumbnail: '/images/spring-kafka-retry-dlt-idempotency-thumbnail.webp'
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

A consumer can fail after it has received a record, and Kafka may deliver that record again when the consumer restarts or its offset has not been committed. A reliable design decides which failures deserve another attempt, where exhausted records go, and how repeated delivery avoids repeating business effects. This tutorial builds those parts around a Spring Kafka record listener.

## 🌟 Overview

We will consume JSON order events, retry transient failures twice, and publish records that still fail to an `orders.events-dlt` topic. A PostgreSQL inbox table will record each event ID in the same database transaction as the billing write. This makes a redelivery harmless even if the database commits but the consumer stops before its Kafka offset is committed.

The example uses blocking retries: the consumer thread waits during backoff, so later records in the failed partition cannot pass the record. Other partitions assigned to that thread can also be delayed. For long delays, Spring Kafka supports non-blocking retry topics with `@RetryableTopic`; those topics can change per-key processing order. See the [Spring Kafka retry-topic reference](https://docs.spring.io/spring-kafka/reference/retrytopic.html).

## 📋 Prerequisites

- A Spring Boot application with `spring-kafka`, Spring JDBC, a PostgreSQL driver, and Jackson. Let the Spring Boot dependency management supply compatible library versions rather than pinning Spring Kafka separately.
- Kafka reachable at `localhost:9092`, and PostgreSQL with a database and application credentials.
- The `orders.events` topic and an `orders.events-dlt` topic. With the default dead-letter destination, provision the DLT with at least as many partitions as the source topic because Spring preserves the source partition.
- Java records, SQL transactions, Kafka consumer groups, and the project's usual test command.

Spring Boot binds Kafka settings under `spring.kafka.*`; a `CommonErrorHandler` bean is connected to its auto-configured listener factory. The [Spring Boot Kafka reference](https://docs.spring.io/spring-boot/reference/messaging/kafka.html) describes both behaviors.

## 🛠️ Step 1: Set Consumer and Producer Basics

Use strings for both the JSON payload and key in this small example. Disable Kafka's client-side auto-commit so the listener container, not a timer in the client, controls offset commits. The database transaction in the listener must finish before the listener returns.

```properties filename="application.properties"
spring.kafka.bootstrap-servers=localhost:9092
spring.kafka.consumer.group-id=billing-v1
spring.kafka.consumer.enable-auto-commit=false
spring.kafka.consumer.key-deserializer=org.apache.kafka.common.serialization.StringDeserializer
spring.kafka.consumer.value-deserializer=org.apache.kafka.common.serialization.StringDeserializer
spring.kafka.producer.key-serializer=org.apache.kafka.common.serialization.StringSerializer
spring.kafka.producer.value-serializer=org.apache.kafka.common.serialization.StringSerializer
```

Supply production broker addresses and credentials through deployment configuration or a secret manager. Use the order or aggregate ID as the key for consistent routing; a key alone does not make processing idempotent.

## 🛠️ Step 2: Bound Retries and Configure Recovery

Attach a `DefaultErrorHandler` bean to the Boot-managed listener container. `FixedBackOff(1_000L, 2L)` means two retries after the first delivery, for three listener attempts total. Invalid payloads represented here by `IllegalArgumentException` are not retried because another attempt cannot repair the same bytes.

```java filename="KafkaErrorConfiguration.java"
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.FixedBackOff;

@Configuration
public class KafkaErrorConfiguration {
    @Bean
    DefaultErrorHandler kafkaErrorHandler(KafkaTemplate<Object, Object> template) {
        DeadLetterPublishingRecoverer recoverer =
                new DeadLetterPublishingRecoverer(template);
        recoverer.setFailIfSendResultIsError(true);

        DefaultErrorHandler handler =
                new DefaultErrorHandler(recoverer, new FixedBackOff(1_000L, 2L));
        handler.addNotRetryableExceptions(IllegalArgumentException.class);
        return handler;
    }
}
```

The recoverer publishes to `<source-topic>-dlt` and, by default, uses the original partition. Requiring the send result to succeed matters: if publishing to the DLT fails, recovery must fail too, leaving the source record eligible for another delivery instead of silently advancing past it. Spring Kafka adds the original record's headers and exception details to the dead-letter record. Review those headers and avoid exposing sensitive payloads in unrestricted logs. The [error-handling reference](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html) documents retry classification and DLT publishing. The send-result check used here is available since Spring Kafka 2.7; verify the equivalent behavior before using an older managed version.

Reserve retries for transient failures such as brief database outages. Classify permanent business rejections and malformed input as non-retryable; another attempt cannot fix their cause. Blocking delays hold up later records in the partition.

## 🛠️ Step 3: Make the Listener Commit an Inbox and Its Effect Together

Give every event a stable `eventId` generated by the producer and retained when it republishes or replays an event. The inbox row and business write need one PostgreSQL transaction. If either write fails, both roll back and Kafka can safely redeliver the record.

```sql filename="schema.sql"
CREATE TABLE processed_event (
  event_id UUID PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE billing_entry (
  event_id UUID PRIMARY KEY REFERENCES processed_event(event_id),
  order_id UUID NOT NULL,
  amount_cents BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

The listener below inserts the event ID first. PostgreSQL's `ON CONFLICT DO NOTHING` returns an update count of zero for a duplicate; in that case, skip the billing write. `TransactionTemplate` makes the transaction boundary visible in this focused example.

```java filename="OrderEventListener.java"
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
public class OrderEventListener {
    private final ObjectMapper objectMapper;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactionTemplate;

    public OrderEventListener(ObjectMapper objectMapper, JdbcTemplate jdbc,
                              TransactionTemplate transactionTemplate) {
        this.objectMapper = objectMapper;
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
    }

    @KafkaListener(topics = "orders.events")
    public void onMessage(String payload) {
        OrderCreated event;
        try {
            event = objectMapper.readValue(payload, OrderCreated.class);
        } catch (JsonProcessingException exception) {
            throw new IllegalArgumentException("Invalid OrderCreated payload", exception);
        }

        transactionTemplate.executeWithoutResult(status -> {
            int inserted = jdbc.update("""
                INSERT INTO processed_event(event_id) VALUES (?)
                ON CONFLICT DO NOTHING
                """, event.eventId());
            if (inserted == 1) {
                jdbc.update("""
                    INSERT INTO billing_entry(event_id, order_id, amount_cents)
                    VALUES (?, ?, ?)
                    """, event.eventId(), event.orderId(), event.amountCents());
            }
        });
    }

    public record OrderCreated(UUID eventId, UUID orderId, long amountCents) {}
}
```

Keep the SQL, JSON fields, and record aligned with the producer's event contract; add schema validation and a versioned envelope before other services depend on it. This transaction protects only PostgreSQL writes. For an external payment or HTTP call, use the stable event ID as the downstream idempotency key or write an outbox row in this transaction.

## 🧪 Step 4: Verify the Failure Paths

Test a listener through the container or with an integration test using a real Kafka broker. A direct unit test of `onMessage` is useful for inbox behavior, but it does not prove container retry counts, DLT routing, or offset handling.

- Make a transient database operation fail twice and then succeed. Expect three deliveries, one `processed_event` row, one `billing_entry` row, and no DLT record.
- Throw a retryable runtime exception on every attempt. Expect three deliveries and then one record on `orders.events-dlt`, with its original event ID, key, payload, and diagnostic headers.
- Send malformed JSON. Expect it to bypass the retry delay because it becomes an `IllegalArgumentException`, then appear on the DLT.
- Commit the database transaction and stop the consumer before its offset is committed. On restart, expect redelivery but no second billing entry.
- Make the DLT publish fail. Expect the recovery not to be treated as successful; check that the source record is not silently acknowledged.

Inspect the database and DLT, not just logs. A duplicate must leave the business row count unchanged. Also make the second SQL statement fail and confirm the inbox insert rolls back; otherwise a later delivery could be discarded incorrectly.

## 🧪 Step 5: Operate and Replay the DLT Deliberately

Alert on DLT arrival and track the oldest DLT record, retry counts, consumer lag, and failed recovery sends. A DLT is a quarantine and investigation queue, not proof that the business event was handled. Decide who owns each DLT, how long records are retained, and what data may be replayed.

For replay, first inspect the original topic, partition, offset, key, event ID, payload, and exception headers. Fix the underlying cause, then republish through an audited operator or replay job. Preserve the event ID if the operation is meant to be the same business event; the inbox will then suppress effects that already committed. If the payload itself must be corrected, create a new event with a new ID and an explicit link to the failed event. Avoid repeatedly moving a bad record between source and DLT without a retry limit.

Blocking retries hold up the partition and reduce throughput. For human recovery or long waits, use retry topics with documented ordering behavior, or a separate workflow with sequence checks. Kafka settings cannot atomically commit a database and remote service; use an outbox or another durable handoff. Apache Kafka's [delivery-semantics guide](https://kafka.apache.org/documentation/#semantics) explains broker-level guarantees and their boundaries.

---

## 🏁 Conclusion

Bounded retries give transient faults a chance to clear, a DLT preserves records that need attention, and a transactional inbox makes Kafka redelivery safe for local database effects. Before production, exercise DLT-send failure and crash-after-database-commit scenarios, then document ownership, alerts, retention, and a reviewed replay procedure.
