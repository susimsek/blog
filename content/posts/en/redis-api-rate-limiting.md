---
title: 'Redis API Rate Limiting with Atomic Counters'
publishedDate: '2026-11-10'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Build a shared per-client API rate limiter with Redis and Node.js, return HTTP 429 with Retry-After, and examine failure and security boundaries.'
thumbnail: '/images/redis-api-rate-limiting-thumbnail.webp'
topics:
  - id: 'redis'
    name: 'Redis'
    color: 'orange'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

An in-memory API limit is local to one process. When requests reach several instances, each can grant its own allowance. A shared Redis counter lets those instances consult the same policy state.

This tutorial builds a Node.js HTTP API that allows five requests per client in a ten-second window. It also explains the policy's failure and trust boundaries.

## 🌟 How the Window Works

The first request creates a counter and starts its ten-second expiry. Every request increments the counter, including rejected requests. Requests one through five pass; later requests receive HTTP 429 until the key expires. This is a first-request-anchored fixed window, not a sliding window or token bucket: five requests just before expiry and five immediately after can pass in a short burst.

The Lua script runs the increment, expiry setup, and TTL read atomically on the Redis primary. Separate `INCR` and `PEXPIRE` calls could leave a permanent counter if the process fails between them. Scripts block other commands while running, so keep them short. See the official [scripting guide](https://redis.io/docs/latest/develop/programmability/eval-intro/) and [INCR example](https://redis.io/docs/latest/commands/incr/).

## 📋 Prerequisites

- Node.js 20 or later, npm, Redis 6 or later, `redis-cli`, and `curl`.
- Free loopback ports `16379` for Redis and `3000` for the API. Run the example in a new disposable directory.
- Basic JavaScript and HTTP knowledge. The example pins [node-redis](https://github.com/redis/node-redis) to `6.4.0` and uses one standalone Redis primary.

:::warning
The local Redis instance has no authentication or TLS. Bind it to loopback and never expose it to a network. Its data is disposable.
:::

## 🛠️ Step 1: Prepare Redis and the Project

In one terminal, start a disposable Redis instance:

```bash
redis-server --bind 127.0.0.1 --port 16379 --save '' --appendonly no
```

In another terminal, check the connection and install the client:

```bash
redis-cli -h 127.0.0.1 -p 16379 ping
mkdir redis-rate-limit-demo
cd redis-rate-limit-demo
npm init -y
npm install --save-exact redis@6.4.0
```

The ping should return `PONG`. The following commands assume the second terminal remains in `redis-rate-limit-demo`.

## 🛠️ Step 2: Implement the Limiter

Create `limiter.mjs` in the project directory. The identifier is restricted before it becomes part of a Redis key. A missing expiry is repaired to prevent a permanently blocked client, starting a new expiry interval for that counter.

```javascript filename="limiter.mjs"
const SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl == -1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = redis.call('PTTL', KEYS[1])
end
return {count, ttl}
`;

export async function checkLimit(client, id, limit = 5, windowMs = 10000) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    throw new Error('Invalid client ID');
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new Error('Invalid rate limit configuration');
  }
  const [count, ttl] = await client.eval(SCRIPT, {
    keys: [`rate-limit:demo:${id}`],
    arguments: [String(windowMs)],
  });
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(ttl) || ttl < 0) {
    throw new Error('Unexpected Redis response');
  }
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    retryAfter: Math.max(1, Math.ceil(ttl / 1000)),
  };
}
```

The script uses one key, so concurrent requests on the same primary cannot both observe the same counter value. `retryAfter` rounds the remaining TTL up to whole seconds, with a minimum of one second. It is an estimate, not a reservation.

## ▶️ Step 3: Run the API

Create `server.mjs`. For demonstration only, callers choose `X-Demo-Client`; this is not authentication. Only `GET /api/demo` is limited. A Redis error returns 503 instead of silently allowing traffic.

```javascript filename="server.mjs"
import http from 'node:http';
import { createClient } from 'redis';
import { checkLimit } from './limiter.mjs';

const redis = createClient({
  url: 'redis://127.0.0.1:16379',
  disableOfflineQueue: true,
});
redis.on('error', error => console.error('Redis error:', error.message));
await redis.connect();

const server = http.createServer(async (req, res) => {
  function send(status, body, headers = {}) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...headers,
    });
    res.end(JSON.stringify(body));
  }
  if (req.method !== 'GET' || req.url !== '/api/demo') {
    send(404, { error: 'Not found' });
    return;
  }
  const id = req.headers['x-demo-client'];
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    send(400, { error: 'Provide a valid X-Demo-Client header' });
    return;
  }
  try {
    const result = await checkLimit(redis, id);
    if (!result.allowed) {
      send(
        429,
        { error: 'Rate limit exceeded' },
        {
          'Retry-After': String(result.retryAfter),
        },
      );
      return;
    }
    send(200, { message: 'Allowed', remaining: result.remaining });
  } catch (error) {
    console.error('Rate limit check failed:', error.message);
    send(503, { error: 'Rate limiter unavailable' });
  }
});

server.listen(3000, '127.0.0.1', () => console.log('Listening on 127.0.0.1:3000'));
```

Start it in the project terminal:

```bash
node server.mjs
```

Use another terminal for the checks. The API and Redis both remain bound to loopback.

## 🧪 Step 4: Verify and Clean Up

Send six requests quickly with the same ID:

```bash
for i in 1 2 3 4 5 6; do
  curl -sS -i -H 'X-Demo-Client: alice' http://127.0.0.1:3000/api/demo
done
```

The first five responses should be 200 with `remaining` decreasing to zero. The sixth should be 429 with a positive `Retry-After` header. Use a fresh ID if a prior attempt consumed the window; allow for a new window if the loop takes more than ten seconds.

Check isolation and expiry:

```bash
curl -sS -i -H 'X-Demo-Client: bob' http://127.0.0.1:3000/api/demo
sleep 11
curl -sS -i -H 'X-Demo-Client: alice' http://127.0.0.1:3000/api/demo
```

Both should return 200. Omit the header to check for 400. Stop Redis while the API is running and request again: after disconnection is detected, the API should return 503. Restart Redis and allow the client to reconnect before trying again; a request whose Redis reply was lost may already have consumed quota.

Stop the API and Redis with Ctrl+C in their terminals. The disposable Redis data disappears; on a shared test instance, demo keys expire automatically. Remove the disposable project directory when finished.

## 🛠️ Step 5: Apply the Policy Safely

Replace the demo header with an identity established by authentication, and scope keys by tenant and route or policy as appropriate. Never trust arbitrary `X-Forwarded-For`: only use an address derived through a configured trusted proxy chain. IP limits also group users behind NAT and are not a substitute for authentication or authorization.

Use Redis authentication, TLS, least-privilege ACLs, network isolation, and secrets management in deployment. Bound identifier cardinality and monitor key count, memory, 429s, 503s, and Redis latency; attackers who can create unlimited identities can exhaust memory. Decide explicitly whether an outage should fail closed as here, fail open, or use an emergency policy. Configure bounded connection and command deadlines, backpressure, and recovery; disabling the offline queue alone does not bound an in-flight command. Do not blindly retry uncertain writes: a timed-out increment may already have executed.

All API instances must use the same policy and authoritative Redis primary. Eviction, restart, replication lag, or failover can lose counters and temporarily permit extra requests; this is not a strict quota across those events. Test concurrent traffic, expiry boundaries, and failures in your topology before deployment. No throughput or latency claims are implied.

---

## 🏁 Conclusion

You built a shared fixed-window limiter with an atomic Redis counter, a 429 response, and an explicit 503 failure policy. For smoother traffic or stronger quotas, evaluate another algorithm and storage topology against your requirements.
