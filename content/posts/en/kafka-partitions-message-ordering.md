---
title: 'Kafka Partitions and Message Ordering'
publishedDate: '2026-11-17'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Route keyed events to Kafka partitions, inspect their offsets, and understand where ordering guarantees end.'
thumbnail: '/images/kafka-partitions-message-ordering-thumbnail.webp'
topics:
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
---

An order can move from created to paid to shipped, but reading those events in a different order can produce the wrong state. Kafka gives you an ordered log within each partition, not a global order across a topic. Choosing a stable key lets you put related events in the same log.

## 🌟 What You Will Learn

You will create a three-partition topic, publish events keyed by order ID, and inspect each record's partition and offset. Then you will examine the producer, consumer, and scaling decisions that can break an application's expected order even when Kafka preserves its partition log.

## 📋 Prerequisites

- Docker with an active daemon, network access to pull `apache/kafka:4.4.0`, and a shell with `printf`.
- A free local port `9092` and no existing container named `kafka-ordering-demo`.
- Basic familiarity with topics, producers, and consumers. All Kafka tools in this exercise run inside the container; no local Java installation or application dependencies are required.

:::warning
This is an isolated, disposable, single-broker lab. Its plaintext listener has no authentication or encryption; the port is bound to loopback. Do not expose it to a network or use real customer data. The single replica provides no broker-failure tolerance.
:::

## ▶️ Step 1: Start a Broker and Create a Topic

Start the [official Kafka image](https://kafka.apache.org/quickstart/) and wait until the topic command succeeds. Initial startup may take a little time; inspect `docker logs kafka-ordering-demo` if it does not become ready.

```bash
docker run -d --name kafka-ordering-demo \
  -p 127.0.0.1:9092:9092 apache/kafka:4.4.0

docker exec kafka-ordering-demo /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 --list
```

Create and inspect a topic after the broker is ready:

```bash
docker exec kafka-ordering-demo /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 --create \
  --topic ordering-orders --partitions 3 --replication-factor 1

docker exec kafka-ordering-demo /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 --describe --topic ordering-orders
```

Check that the description reports `PartitionCount: 3` and `ReplicationFactor: 1`. A partition is an append-only ordered log; an offset identifies a position within one partition, so offset `2` in partition `0` cannot be compared chronologically with offset `2` in partition `1`.

## 🛠️ Step 2: Publish Keyed Events

Send all six lines through one producer process. The console producer splits each line at the first `:` into a key and value. The version's default partitioner uses the serialized non-null key to select a partition; do not set an explicit partition or a custom partitioner for this example.

```bash
printf '%s\n' \
  'order-101:created' \
  'order-202:created' \
  'order-101:paid' \
  'order-202:paid' \
  'order-101:shipped' \
  'order-202:shipped' \
  | docker exec -i kafka-ordering-demo /opt/kafka/bin/kafka-console-producer.sh \
      --bootstrap-server localhost:9092 --topic ordering-orders \
      --property parse.key=true --property key.separator=: \
      --producer-property enable.idempotence=true \
      --producer-property acks=all
```

With a fixed partition count and consistent key serialization and partitioning, all events for each order go to the same partition. Different keys can hash to the same partition; they are not guaranteed to land on different ones. A null key does not provide this per-key routing. Check the producer's exit status and errors before continuing. If you repeat the command, the topic contains additional records, so the six-record validation below no longer represents a fresh run.

## 🧪 Step 3: Inspect Partition Order

Read the six records from the beginning and print their partition, offset, key, and value:

```bash
docker exec kafka-ordering-demo /opt/kafka/bin/kafka-console-consumer.sh \
  --bootstrap-server localhost:9092 --topic ordering-orders \
  --from-beginning --max-messages 6 \
  --property print.partition=true --property print.offset=true \
  --property print.key=true
```

The output contains six lines. For each key, verify that all three lines have the same partition and that increasing offsets for that partition show `created`, `paid`, then `shipped`. Partition numbers and the interleaving of different partitions are not fixed; the two keys may even share a partition. The command stops after six records. If it waits, stop it with Ctrl+C and check the producer and broker logs.

The log orders records as appended to a partition. It does not know the business order of concurrent producers: if two services race to write the same key, Kafka records their arrival order, which may not be the intended order. Coordinate writers or include an entity version and reject or reconcile out-of-order events in your application.

## 🛠️ Step 4: Preserve Order Beyond the Demo

- Producer retries: with idempotence enabled, compatible retry settings preserve ordering and prevent duplicates caused by the producer's own retries within its session. Kafka requires `acks=all`, retries greater than zero, and `max.in.flight.requests.per.connection` at most five. The [producer configuration](https://kafka.apache.org/44/configuration/producer-configs/) explains the constraints. A new application-level resend or a new producer session is not deduplicated by this guarantee.
- Consumers: within one consumer group, each partition is assigned to at most one member at a time. Process a partition's records sequentially when side-effect order matters; dispatching records to concurrent workers can reorder completion. Commit offsets only after successful processing and design side effects to tolerate replay after failures or rebalances. Kafka ordering alone is not exactly-once processing in an external database.
- Scaling: adding partitions can change the key-to-partition mapping, so older and newer events for a key can exist in different partitions and be processed out of order. Plan a migration with a writer cutover and a drain or another explicit sequencing strategy before increasing the count. More partitions allow more group members to work in parallel, but a hot key remains limited to one partition.
- Durability and security: `acks=all` on this one-replica lab only waits for its in-sync replica; it is not equivalent to replicated production durability. For a real cluster, choose replication and `min.insync.replicas` for your failure requirements, enable TLS and authentication, and restrict access with authorization. Measure throughput and latency for your own workload rather than assuming a partition count guarantees performance.

For more on group ownership and offsets, see [Kafka Consumer Groups and Offsets](/posts/kafka-consumer-groups-offsets) and the [Kafka design documentation](https://kafka.apache.org/44/design/design/).

## 🧪 Step 5: Clean Up

Remove only the disposable container created for this exercise. This also removes its container-local topic data; it does not remove the downloaded image.

```bash
docker rm -f kafka-ordering-demo
```

---

## 🏁 Conclusion

You routed each order's events to one partition and checked their order using offsets. For a real system, preserve a stable key and partition mapping, coordinate concurrent writers, and make processing and recovery respect the same business sequence.
