---
title: 'Kafka Consumer Groups and Offsets'
publishedDate: '2026-09-18'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Create a local Kafka topic, consume records as a group, inspect committed offsets and lag, and preview a safe offset reset.'
thumbnail: '/images/kafka-consumer-groups-offsets-thumbnail.webp'
topics:
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
  - id: 'messaging'
    name: 'Messaging'
    color: 'brown'
---

Kafka stores records in partitioned logs; a consumer group shares the work of reading those partitions. To operate a group confidently, you need to understand which member owns each partition and what an offset says about completed work. This tutorial follows a few records through a local topic and checks the group's progress.

## 🌟 What You Will Learn

You will create a three-partition topic, consume its records with one group, inspect the group's offsets and lag, and preview a reset before executing it. The examples use Kafka's command-line tools against a local broker at `localhost:9092`.

## 📋 Prerequisites

- A local Kafka broker reachable at `localhost:9092`.
- Kafka command-line tools available on `PATH`.
- Basic familiarity with topics, partitions, and shell commands.

## 🛠️ Step 1: Create a Topic and Produce Records

A partition is an ordered log, and records in different partitions do not share a single global order. This local example uses three partitions and replication factor one, which is suitable for a single-broker exercise, not a production cluster.

```bash
kafka-topics.sh --bootstrap-server localhost:9092 \
  --create --topic orders --partitions 3 --replication-factor 1

printf '%s\n' \
  '{"orderId":"o-101"}' \
  '{"orderId":"o-102"}' \
  '{"orderId":"o-103"}' \
  | kafka-console-producer.sh \
      --bootstrap-server localhost:9092 \
      --topic orders
```

The topic command should report that `orders` was created, and the producer should exit without an error. The producer chooses a partition when no key is provided; do not infer business ordering across these records from their input order.

## ▶️ Step 2: Consume the Records as a Group

A group ID tells Kafka that these consumers share progress. The first run uses a new group and `--from-beginning`, so it can read records already in the topic when the group has no committed position.

```bash
kafka-console-consumer.sh \
  --bootstrap-server localhost:9092 \
  --topic orders \
  --group billing-v1 \
  --from-beginning \
  --max-messages 3
```

Expect three JSON lines, one for each produced record. Run another consumer with the same group ID and Kafka assigns partitions across the active members. A partition is assigned to at most one member in a group at a time; extra members can be idle when the group has fewer partitions than consumers. A different group ID gets its own progress and can read the same records independently.

## 🛠️ Step 3: Read Offsets and Lag

After the consumer exits, describe the group to see its position by topic and partition. The command is also useful while consumers are active because it reports member and partition information.

```bash
kafka-consumer-groups.sh \
  --bootstrap-server localhost:9092 \
  --describe \
  --group billing-v1
```

For each partition, the output includes a committed current offset and the log-end offset. Their difference is offset lag, not necessarily the number of records left to process: compaction and transactional records can leave gaps in the offsets visible to a consumer. Offsets identify positions, not business record IDs; a committed offset generally points to the next position the group will read. If the group is empty or no offset has been committed yet, inspect its state before drawing conclusions from a missing row.

## 🛠️ Step 4: Preview an Offset Reset

Resetting a group's offset changes where it will resume; it does not delete records. Stop all consumers in the group first. Kafka's reset command previews the change by default, and `--execute` applies it.

```bash
kafka-consumer-groups.sh \
  --bootstrap-server localhost:9092 \
  --group billing-v1 \
  --topic orders \
  --reset-offsets \
  --to-earliest

# Apply only after reviewing the preview and confirming the group is inactive.
kafka-consumer-groups.sh \
  --bootstrap-server localhost:9092 \
  --group billing-v1 \
  --topic orders \
  --reset-offsets \
  --to-earliest \
  --execute
```

:::warning
The preview should list the new position for each affected partition. Resetting to the earliest retained offset can replay business effects, so confirm that downstream writes are idempotent and that the intended retention window still contains the records. The [Kafka documentation](https://kafka.apache.org/documentation/) describes consumer-group inspection and offset management.
:::

## 🛠️ Step 5: Choose Processing and Commit Boundaries

An offset records consumer progress; it does not atomically commit a database write or an external API call. If a consumer writes to a database and stops before committing its offset, Kafka can deliver the record again. If it commits first and then stops before the write, the effect can be lost.

For a database-backed consumer, commit the business change and a deduplication record in one database transaction, then acknowledge the Kafka record. For external side effects, use the receiver's idempotency mechanism or an outbox workflow. Treat group rebalances as normal: finish or safely abort in-flight work before releasing ownership, and monitor lag per partition rather than only as one total.

---

## 🏁 Conclusion

A consumer group divides partition ownership and stores progress as offsets, while lag helps show how far each partition is behind. Before production, test restarts and rebalances with realistic records, make downstream effects idempotent, and require a reviewed dry-run before any operational offset reset.
