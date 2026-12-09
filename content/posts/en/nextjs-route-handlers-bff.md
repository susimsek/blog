---
title: 'Build a Backend for Frontend with Next.js Route Handlers'
publishedDate: '2026-11-12'
category:
  id: programming
  name: Programming
summary: 'Build a Next.js Route Handler that validates requests, calls an upstream API, and returns a small frontend-specific response.'
thumbnail: '/images/nextjs-route-handlers-bff-thumbnail.webp'
topics:
  - id: 'nextjs'
    name: 'Next.js'
    color: 'red'
  - id: 'typescript'
    name: 'TypeScript'
    color: 'yellow'
---

A browser often needs a smaller, more stable response than an upstream service provides. A backend for frontend (BFF) can validate the browser's input, call the upstream service on the server, and return a contract tailored to the UI.

This tutorial builds a read-only BFF endpoint with a Next.js Route Handler. It uses a public demo API, so there are no credentials to configure, and makes upstream failures visible without returning internal error details.

## 🌟 Where the Route Handler Runs

The request flows from the browser to `GET /api/todo`, then from the Next.js server to JSONPlaceholder. The handler returns only `id`, `title`, and `completed`. It validates both the query parameter and the upstream response; TypeScript types alone do not validate network data.

:::warning
This repository uses `output: 'export'`. Static export has no request-time Next.js server, so the dynamic handler below cannot be deployed in this blog as-is. Static exports can generate static `GET` responses at build time, but cannot inspect an incoming request or proxy it at runtime. Run this example in a separate Next.js app with a server-capable deployment, or implement the BFF in a separately deployed backend. The blog's development rewrites do not provide a production BFF.
:::

## 📋 Prerequisites

- Node.js 20.9 or later and npm; the example targets Next.js 16 and TypeScript.
- A terminal with network access to npm and `https://jsonplaceholder.typicode.com`.
- Basic familiarity with HTTP, TypeScript, and the Next.js App Router.

## 🛠️ Step 1: Create a Separate Application

Run these commands outside this blog repository. The scaffolder installs Next.js, React, and the TypeScript dependencies; the handler needs no additional packages. The explicit options put `app` at the project root and disable Cache Components for this example.

```bash
npx create-next-app@16 next-bff-demo --ts --eslint --app --no-src-dir --no-cache-components --use-npm --yes
cd next-bff-demo
mkdir -p app/api/todo
```

Keep the generated `next.config.ts` without `output: 'export'`. The example uses the default Node.js runtime and explicitly disables caching for both the upstream fetch and outgoing responses.

## 🛠️ Step 2: Implement the BFF Endpoint

Create `app/api/todo/route.ts`:

```typescript filename="route.ts"
const upstreamOrigin = 'https://jsonplaceholder.typicode.com';

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function isTodo(value: unknown): value is {
  id: number;
  title: string;
  completed: boolean;
} {
  if (typeof value !== 'object' || value === null) return false;
  const todo = value as Record<string, unknown>;
  return Number.isSafeInteger(todo.id) && typeof todo.title === 'string' && typeof todo.completed === 'boolean';
}

export async function GET(request: Request): Promise<Response> {
  const ids = new URL(request.url).searchParams.getAll('id');
  if (ids.length !== 1 || !/^[1-9]\d{0,2}$/.test(ids[0])) {
    return json({ error: 'id must be an integer from 1 to 200' }, 400);
  }

  const id = Number(ids[0]);
  if (id > 200) {
    return json({ error: 'id must be an integer from 1 to 200' }, 400);
  }

  try {
    const response = await fetch(`${upstreamOrigin}/todos/${id}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 404) return json({ error: 'Todo not found' }, 404);
    if (!response.ok) return json({ error: 'Upstream unavailable' }, 502);

    const todo: unknown = await response.json();
    if (!isTodo(todo) || todo.id !== id) {
      return json({ error: 'Invalid upstream response' }, 502);
    }

    return json({ id: todo.id, title: todo.title, completed: todo.completed });
  } catch {
    return json({ error: 'Upstream unavailable' }, 502);
  }
}
```

The origin is fixed and the accepted ID is an integer in the demo dataset's range, so callers cannot supply an arbitrary upstream URL. Repeated or malformed `id` parameters return `400`; an upstream `404` stays `404`, while other upstream failures, malformed JSON, and timeouts return `502`. The five-second timeout covers the fetch and response body read. The `no-store` fetch option and response header address different caches: the server's fetch behavior and downstream HTTP caches, respectively.

## ▶️ Step 3: Run and Verify

Start the separate application:

```bash
npm run dev
```

In another terminal, run:

```bash
curl -i 'http://localhost:3000/api/todo?id=1'
curl -i 'http://localhost:3000/api/todo?id=201'
curl -i 'http://localhost:3000/api/todo?id=1&id=2'
```

The first request returns `200`, `Cache-Control: no-store`, and JSON containing `id`, `title`, and `completed`, but not the upstream `userId`. The other requests return `400` with an error object. Opening `/api/todo?id=1` on the same origin in a browser exercises the same endpoint. If the upstream cannot be reached or returns invalid data, the handler returns `502` instead of leaking its response.

## 🧪 Step 4: Consider the Production Boundary

This endpoint is deliberately public and read-only: it has no user authentication, authorization, private data, or mutation. For protected data, authenticate and authorize each request on the server, keep upstream credentials in server-only environment variables, and use HTTPS. Do not expose secrets through `NEXT_PUBLIC_` variables or return them to the browser. Define a CSRF defense for cookie-authenticated mutations, restrict accepted methods and origins as appropriate, validate request bodies and their size, and enforce rate limits at a trusted layer.

The example assumes a trusted upstream with small responses; production code should also bound upstream response sizes, configure observability without logging secrets, and choose timeout, retry, and cache policies for the actual service. A BFF is an additional network hop, so measure latency and availability in your own environment rather than assuming an improvement.

## 🛠️ Step 5: Clean Up

Stop the development server with `Ctrl+C`. From the parent directory, remove the demo only after confirming its path:

```bash
cd ..
rm -rf ./next-bff-demo
```

## 📋 References

- [Next.js backend-for-frontend guide](https://nextjs.org/docs/app/guides/backend-for-frontend)
- [Next.js Route Handlers](https://nextjs.org/docs/app/api-reference/file-conventions/route)
- [Next.js static exports](https://nextjs.org/docs/app/guides/static-exports)
- [JSONPlaceholder guide](https://jsonplaceholder.typicode.com/guide/)

---

## 🏁 Conclusion

You built a read-only BFF that validates a query, fetches and checks an upstream response, and returns a smaller contract with explicit failure handling. Deploy it with a Next.js runtime or move the handler to a separate backend; the static-exported blog cannot execute it at request time.
