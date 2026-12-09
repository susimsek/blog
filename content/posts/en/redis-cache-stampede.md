---
title: 'Preventing Redis Cache Stampedes'
publishedDate: '2026-10-19'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Use a Redis lease, bounded retries, and ownership-checked writes to reduce concurrent cache misses, then test the races against a real server.'
thumbnail: '/images/redis-cache-stampede-thumbnail.webp'
topics:
  - id: 'redis'
    name: 'Redis'
    color: 'orange'
  - id: 'caching'
    name: 'Caching'
    color: 'brown'
---

A popular cache entry expires, and suddenly many requests ask the database for the same record. That burst is a cache stampede. A cache alone does not coordinate the requests that miss it.

This tutorial builds a small cache-aside reader in Node.js. A Redis lease lets one caller load a key while the others wait briefly; an ownership check stops an expired lease holder from overwriting a newer cache value.

## 🌟 What the Lease Does

The reader checks Redis, then tries `SET lock token NX PX leaseMs` on a miss. The winner checks the cache again before calling the source: another caller might have populated it between the first read and lock acquisition. The winner publishes only if its token still owns the lock. Other callers poll with jitter and retry acquisition until their wait budget expires.

:::warning
The lease is a load-reduction mechanism, not an exactly-once guarantee. If loading takes longer than the lease, another caller can start the same work. Token-checked publishing prevents the old holder from writing after losing ownership on the same Redis primary, but cannot undo side effects in the source. Use a read-only loader and make writes independently safe.
:::

## 📋 Prerequisites

- Node.js 20 or later and npm; this example pins `redis` 6.4.0.
- Redis 6 or later and `redis-cli`. The example uses one standalone Redis primary and no database server; the source is simulated in the tests.
- A terminal and basic JavaScript promises. Run the commands in a new, disposable directory.

The local server below has no authentication or TLS and must stay bound to loopback. Do not expose it to a network. For an existing server, use an isolated instance: the tests create and delete keys beginning with `stampede-test:`.

## 🛠️ Step 1: Start Redis and Install the Client

Start a separate disposable server in one terminal. Port `16379` must be free; stop the process with Ctrl+C during cleanup.

```bash
redis-server --bind 127.0.0.1 --port 16379 --save '' --appendonly no
```

In another terminal, check the connection and create a project:

```bash
redis-cli -h 127.0.0.1 -p 16379 ping
mkdir redis-stampede-demo
cd redis-stampede-demo
npm init -y
npm install --save-exact redis@6.4.0
```

`PING` should return `PONG`. The server is intentionally ephemeral; its data is discarded when it stops.

## 🛠️ Step 2: Implement the Cache-Aside Reader

Create `cache.mjs` in the project directory. Keys contain a restricted identifier inside a Redis Cluster hash tag, so a future cluster-aware client can route the two keys used by the script to the same slot. The client in this tutorial connects to a standalone server.

```javascript filename="cache.mjs"
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

const PUBLISH = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[2], ARGV[2], 'PX', ARGV[3])
redis.call('DEL', KEYS[1])
return 1
`;

const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export function keysFor(id, prefix = 'stampede') {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    throw new Error('Invalid cache identifier');
  }
  return {
    value: `${prefix}:{${id}}:value`,
    lock: `${prefix}:{${id}}:lock`,
  };
}

export async function getOrLoad(client, id, load, options = {}) {
  const { prefix = 'stampede', leaseMs = 2000, waitMs = 3000, ttlMs = 60000 } = options;
  const keys = keysFor(id, prefix);
  const deadline = performance.now() + waitMs;

  while (true) {
    const cached = await client.get(keys.value);
    if (cached !== null) return cached;
    if (performance.now() >= deadline) throw new Error('Cache wait timeout');

    const token = randomUUID();
    const acquired = await client.set(keys.lock, token, { NX: true, PX: leaseMs });
    if (acquired) {
      try {
        const rechecked = await client.get(keys.value);
        if (rechecked !== null) return rechecked;

        const value = await load(id);
        if (typeof value !== 'string') throw new Error('Loader must return a string');
        const published = await client.eval(PUBLISH, {
          keys: [keys.lock, keys.value],
          arguments: [token, value, String(ttlMs)],
        });
        if (published === 1) return value;
      } finally {
        await client.eval(RELEASE, { keys: [keys.lock], arguments: [token] });
      }
    }

    const remaining = deadline - performance.now();
    if (remaining <= 0) throw new Error('Cache wait timeout');
    await sleep(Math.min(remaining, 20 + Math.random() * 30));
  }
}
```

The publication script checks the token, writes the value with its TTL and deletes the lock in one atomic Redis execution. The `finally` script deletes only the caller's own token, including when the loader throws. Empty strings are valid cached values; `null` means a miss. The loader must return a string; missing records need an explicit negative-cache representation and a suitably short TTL if you choose to cache them.

The wait budget limits retrying, not the duration of an in-flight Redis command or loader. Set independent source and connection deadlines in a real service. A loader that has lost its lease discards its result and retries; it never returns that potentially older result as the cached answer. Redis errors and loader errors propagate; this demo does not silently fall back to an unbounded database call.

## 🧪 Step 3: Exercise Concurrent Misses and Failure Cases

Create `cache.test.mjs`. These integration tests use a random namespace and delete only their own keys. The first test overlaps 20 readers; the others check a lost lease, timeout and cleanup after a source error.

```javascript filename="cache.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from 'redis';
import { getOrLoad, keysFor } from './cache.mjs';

test('cache stampede integration', async t => {
  const client = createClient({
    url: process.env.REDIS_URL ?? 'redis://127.0.0.1:16379',
    socket: { connectTimeout: 1000, reconnectStrategy: false },
    disableOfflineQueue: true,
  });
  client.on('error', error => console.error('Redis:', error.message));
  await client.connect();
  t.after(() => client.destroy());

  async function withKey(run) {
    const prefix = `stampede-test:${randomUUID()}`;
    const id = 'product-1';
    const keys = keysFor(id, prefix);
    try {
      await run({ prefix, id, keys });
    } finally {
      await client.del([keys.value, keys.lock]);
    }
  }

  await t.test('one load for overlapping misses and a later hit', () =>
    withKey(async ({ prefix, id }) => {
      let calls = 0;
      const load = async () => {
        calls++;
        await sleep(150);
        return 'product';
      };
      const values = await Promise.all(Array.from({ length: 20 }, () => getOrLoad(client, id, load, { prefix })));
      assert.deepEqual(values, Array(20).fill('product'));
      assert.equal(await getOrLoad(client, id, load, { prefix }), 'product');
      assert.equal(calls, 1);
    }),
  );

  await t.test('old owner cannot publish or delete a new lease', () =>
    withKey(async ({ prefix, id, keys }) => {
      const result = await getOrLoad(
        client,
        id,
        async () => {
          await client.del(keys.lock);
          await client.set(keys.lock, 'new-owner', { PX: 5000 });
          await client.set(keys.value, 'new-value', { PX: 5000 });
          return 'old-value';
        },
        { prefix },
      );
      assert.equal(result, 'new-value');
      assert.equal(await client.get(keys.value), 'new-value');
      assert.equal(await client.get(keys.lock), 'new-owner');
    }),
  );

  await t.test('waiters time out without calling the source', () =>
    withKey(async ({ prefix, id, keys }) => {
      await client.set(keys.lock, 'busy', { PX: 5000 });
      let calls = 0;
      await assert.rejects(
        getOrLoad(
          client,
          id,
          async () => {
            calls++;
            return 'x';
          },
          { prefix, waitMs: 100 },
        ),
        /Cache wait timeout/,
      );
      assert.equal(calls, 0);
    }),
  );

  await t.test('source error releases the lease', () =>
    withKey(async ({ prefix, id, keys }) => {
      await assert.rejects(
        getOrLoad(
          client,
          id,
          async () => {
            throw new Error('source failed');
          },
          { prefix },
        ),
        /source failed/,
      );
      assert.equal(await client.get(keys.lock), null);
    }),
  );
});
```

Run the test suite:

```bash
node --test cache.test.mjs
```

Expect four passing subtests. The exact timing and test-runner summary vary by machine. The stale-owner test explicitly replaces the token to exercise the race; it does not prove behavior during network partitions or Redis failover.

## 🛠️ Step 4: Choose Production Policies

- Size the lease above the observed source latency plus scheduling and network margin. A longer lease reduces duplicate work but delays recovery after a crash. Renewals add complexity and still need ownership checks.
- Bound source concurrency across different keys as well. Jitter cache TTLs to spread expiration of many keys; jitter alone does not prevent a stampede on one hot key. Consider stale-while-revalidate only where stale data is acceptable and define a maximum stale age.
- Track cache hit/miss rates, source calls and latency, lease acquisition failures, expired-owner publications, wait timeouts and Redis errors. Alert on source saturation and tune from measurements.
- Redis replication and failover can lose a recent lock write; multiple clients may then believe they own a lease. The example is not suitable for protecting irreversible writes or strict mutual exclusion. If stronger correctness is required, use a coordination system and a resource that enforces fencing or transactional version checks.
- Cache-aside alone does not solve invalidation races: a database update can happen while a loader reads an older value. Use versioned records or another coordinated invalidation strategy when stale writes are unacceptable. Include tenant and authorization context in keys where necessary, and never cache sensitive data without an appropriate retention and access policy.
- In production, use a private network, Redis ACLs with least privilege, TLS and managed secrets; configure client and source timeouts, circuit breaking and an explicit overload response. Limit key and payload sizes. Do not log credentials or cached sensitive values.

The Redis documentation covers [`SET`](https://redis.io/docs/latest/commands/set/), [distributed lock limitations](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/) and [server-side scripting](https://redis.io/docs/latest/develop/programmability/eval-intro/). The [node-redis client](https://github.com/redis/node-redis) documents connection and command options.

## 🛠️ Step 5: Clean Up

Stop the disposable Redis process with Ctrl+C in its terminal. Remove the `redis-stampede-demo` directory when it is no longer needed. Do not run `FLUSHALL` against a shared server.

---

## 🏁 Conclusion

The reader coordinates concurrent misses with a short Redis lease, rechecks the cache and publishes only while it still owns the token. It reduces duplicate reads under normal conditions, but failover, long loads and invalidation races require separate policies before using this pattern in a service.
