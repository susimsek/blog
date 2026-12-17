---
title: 'Build a Simple Work Queue with Redis Streams and Consumer Groups'
publishedDate: '2026-09-17'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Publish jobs to a Redis Stream, consume them with a group, acknowledge completed work, and reclaim entries left pending by a crashed worker.'
thumbnail: '/images/redis-streams-consumer-groups-thumbnail.webp'
topics:
  - id: 'redis'
    name: 'Redis'
    color: 'orange'
  - id: 'messaging'
    name: 'Messaging'
    color: 'brown'
---

Redis Streams can hold an append-only sequence of entries, while a consumer group tracks which workers received each entry. That makes Streams useful for small job queues when you also plan for retries, acknowledgements, and retention. This tutorial builds a queue for email jobs using `redis-cli`.

## 🌟 What You Will Build

You will create a stream and consumer group, add jobs, read new entries as a worker, acknowledge completed work, and inspect pending entries. Then you will reclaim an entry left behind by a worker that stopped before acknowledging it.

```mermaid
flowchart LR
  accTitle: Redis Stream pending entry recovery
  accDescr: A worker reads a stream entry and acknowledges success. If the worker stops, the idle pending entry can be claimed by another worker and acknowledged after processing.
  A[Stream entry] -->|XREADGROUP| B[Pending for worker 1]
  B -->|XACK after success| C[Removed from pending list]
  B -->|Worker stops| D[Pending entry becomes idle]
  D -->|XAUTOCLAIM| E[Pending for worker 2]
  E -->|XACK after success| C
```

## 📋 Prerequisites

- A Redis server reachable through `redis-cli`.
- Basic familiarity with key-value stores and command-line tools.
- A job handler that can safely detect a repeated job ID before applying the business effect.

## 🛠️ Step 1: Create a Stream and Consumer Group

Create the group at `0-0` so it can read entries already in the stream as well as future entries. `MKSTREAM` creates an empty stream if the key does not exist yet.

```bash
redis-cli XGROUP CREATE email:jobs email-workers 0-0 MKSTREAM
```

Redis should reply `OK`. Use `$` instead of `0-0` only when the group should start after the entries that already exist. Each consumer group has its own delivery position, so another group can process the same stream independently.

## 🛠️ Step 2: Add Jobs and Read New Entries

`XADD` assigns each entry an ID and stores named fields. The `>` ID in `XREADGROUP` asks the group for entries that have not previously been delivered to any consumer in that group.

```bash
redis-cli XADD email:jobs '*' \
  jobId job-101 recipient alex@example.com template welcome
redis-cli XADD email:jobs '*' \
  jobId job-102 recipient sam@example.com template receipt

redis-cli XREADGROUP GROUP email-workers worker-1 \
  COUNT 2 BLOCK 5000 STREAMS email:jobs '>'
```

The read should return up to two entries with their generated stream IDs and fields. A worker may acknowledge an entry only after the job's effect has completed. If it crashes after sending the email but before acknowledging, the entry can be delivered again. Use the durable job ID as an idempotency key with an email provider that supports it. A local deduplication record alone cannot atomically cover an external email send: a crash between the send and recording its result can still cause a duplicate. If the provider cannot deduplicate, choose and document the tradeoff between possible duplicate emails and possible lost emails.

## 🛠️ Step 3: Acknowledge Work and Inspect the Pending List

`XACK` removes an entry from the group's Pending Entries List (PEL); it does not delete the entry from the stream. Copy a returned ID into `ENTRY_ID`, then acknowledge after successful processing.

```bash {2}
ENTRY_ID='copy-the-stream-id-from-the-read'
redis-cli XACK email:jobs email-workers "$ENTRY_ID"
redis-cli XPENDING email:jobs email-workers
```

The acknowledgement count should be `1` when that entry was pending for the group. The summary form of `XPENDING` shows how many entries remain pending and which consumers own them. A zero pending count means the group has no outstanding acknowledgement for those entries; it does not mean the stream itself is empty.

## 🛠️ Step 4: Recover an Entry from a Stopped Worker

If a worker dies after reading but before `XACK`, its entry remains pending under that consumer. After a threshold longer than normal processing time, another worker can claim sufficiently idle entries with `XAUTOCLAIM`.

```bash
redis-cli XAUTOCLAIM email:jobs email-workers worker-2 \
  60000 0-0 COUNT 10
redis-cli XPENDING email:jobs email-workers
```

The first command scans pending IDs from `0-0` and transfers eligible entries to `worker-2`; its response includes a continuation ID and any claimed entries. Process those entries using the same deduplication rule, then acknowledge each completed ID with `XACK`. Do not choose an idle threshold shorter than ordinary processing or a healthy slow worker may have its job claimed concurrently. The [Redis Streams guide](https://redis.io/docs/latest/develop/data-types/streams/) and the [XREADGROUP](https://redis.io/docs/latest/commands/xreadgroup/) and [XAUTOCLAIM](https://redis.io/docs/latest/commands/xautoclaim/) references describe the group and recovery commands.

## 🛠️ Step 5: Plan Retention and Failure Handling

Acknowledging removes a delivery from the PEL but leaves the stream entry. Decide how long entries must remain available for auditing or replay, and trim only with a policy that accounts for lagging groups and pending work. Monitor stream length, group lag, pending count, oldest pending idle time, and failed-job rate.

For repeated failures, add bounded retries and route exhausted jobs to a dead-letter stream with the original entry ID, failure reason, and attempt count. Keep that route observable and provide an audited replay procedure. Redis Streams provide delivery tracking, not exactly-once business effects; a handler must still make its side effects idempotent.

---

## 🏁 Conclusion

Consumer groups let Redis Streams distribute entries and track acknowledgements, while the PEL exposes unfinished work for inspection and recovery. Before production, make job effects idempotent, test worker crashes and reclaim races, and define retention and dead-letter policies that preserve the evidence needed to recover safely.
