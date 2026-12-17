---
title: 'Caching with Next.js 16 Cache Components'
publishedDate: '2026-09-08'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-05'
summary: 'Build a Next.js 16 article page that caches shared data with use cache, controls freshness with cacheLife, keeps search request-specific, and revalidates by tag.'
thumbnail: '/images/nextjs-16-cache-components-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: caching
    name: Caching
    color: brown
  - id: react
    name: React
    color: cyan
---

Caching is useful when a page repeatedly reads the same public data, but a cache policy should make freshness and invalidation explicit. This tutorial builds a small article feed with Next.js 16 Cache Components, then adds a search query that stays outside the shared cache.

## 🌟 Overview

The example reads the public Next.js sample blog endpoint and renders its first eight titles. A cached function owns the network request and snapshot timestamp; `cacheLife` selects its freshness profile, and `cacheTag` gives the entry a stable invalidation label. Search runs after the shared result is read, so each visitor's query is not mixed into the cached response.

These APIs have separate jobs. `use cache` marks a function or component as cacheable. `cacheLife` defines how long its output can be reused. `cacheTag` labels the output so a server action or route handler can mark it stale later. A tag is not a cache key or an authorization check. The [Cache Components configuration](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents), [`use cache`](https://nextjs.org/docs/app/api-reference/directives/use-cache), [`cacheLife`](https://nextjs.org/docs/app/api-reference/functions/cacheLife), and [`cacheTag`](https://nextjs.org/docs/app/api-reference/functions/cacheTag) references describe these boundaries in more detail.

## 📋 Prerequisites

- Node.js and pnpm installed, with a Next.js 16.4.5 App Router project.
- A project that can make an outbound request to `https://api.vercel.app/blog` during its build or server render.
- A Node.js server deployment. This example uses a Server Action and runtime cache invalidation, so it is not a static-export tutorial.
- Basic familiarity with TypeScript, Server Components, and HTML forms.

The examples target Next.js 16.4.5. They do not require a database, API key, or client-side state library. The sample endpoint is also used in the official [Next.js `fetch` reference](https://nextjs.org/docs/app/api-reference/functions/fetch).

## 🛠️ Step 1: Enable Cache Components

In an existing App Router project, add the top-level `cacheComponents` option in `next.config.ts`. The explicit `partialPrefetching` value avoids leaving that related behavior implicit in this Next.js 16.4.5 setup. Preserve any other settings your application already needs; do not replace its config wholesale.

```typescript filename="next.config.ts"
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
```

Restart the development server after changing configuration. Cache Components is an opt-in model: the `use cache` directive below will not work as intended if the option is absent. If your project uses `output: 'export'`, use a server deployment for this example instead; the static export cannot execute its Server Action or on-demand revalidation. See the official [static export guide](https://nextjs.org/docs/app/guides/static-exports).

## 🛠️ Step 2: Cache a Shared Data Snapshot

Create `lib/posts.ts`. The cached scope fetches public data, checks the shape at runtime, and returns only the fields this page needs. The generation timestamp is part of the cached output, so a cache hit keeps the same timestamp; it is a useful observation point, not a claim about when the visitor loaded the page.

```typescript filename="posts.ts" {27,29-30}
import { cacheLife, cacheTag } from 'next/cache';

export type BlogPost = {
  id: string | number;
  title: string;
};

export type PostSnapshot = {
  posts: BlogPost[];
  generatedAt: string;
};

function isBlogPost(value: unknown): value is BlogPost {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  return (
    'id' in value &&
    (typeof value.id === 'string' || typeof value.id === 'number') &&
    'title' in value &&
    typeof value.title === 'string'
  );
}

export async function getPostSnapshot(): Promise<PostSnapshot> {
  'use cache';

  cacheLife('minutes');
  cacheTag('sample-blog-posts');

  const response = await fetch('https://api.vercel.app/blog');
  if (!response.ok) {
    throw new Error(`Blog API returned ${response.status}`);
  }

  const body: unknown = await response.json();
  if (!Array.isArray(body) || !body.every(isBlogPost)) {
    throw new Error('Blog API returned an unexpected response');
  }

  return {
    posts: body.filter(isBlogPost).slice(0, 8),
    generatedAt: new Date().toISOString(),
  };
}
```

`cacheLife('minutes')` is a built-in profile for frequently updated content. Its profile defines client staleness, server revalidation, and expiration behavior; it is not a promise that every request checks the origin after exactly one minute. A project can also redefine profiles, so choose a policy that reflects the source's update rate. `cacheLife` belongs inside the same function as `use cache`, not at module scope.

The endpoint contains public, shared data, and this function has no user-specific input. That makes a shared cache appropriate. If the returned value depends on a tenant, locale, or other safe partition, pass that value into the cached function so it contributes to the cache key. Never rely on a tag to separate private users.

## 🛠️ Step 3: Keep Search Outside the Cache

Create `app/page.tsx`. The page passes the `searchParams` promise to a child rendered under React `Suspense`. The child awaits the request-time query outside the cached function, reads the shared snapshot, then filters the small list for this response. Next.js 16 models `searchParams` as a promise; cached scopes cannot read request-time APIs directly. The [`use cache` constraints](https://nextjs.org/docs/app/api-reference/directives/use-cache) explain why request data should be read outside and passed as deliberate inputs when it truly belongs in the cache key.

```tsx filename="page.tsx"
import { Suspense } from 'react';
import { refreshPosts } from './actions';
import { getPostSnapshot } from '@/lib/posts';

type PageProps = {
  searchParams: Promise<{ q?: string | string[] }>;
};

export default function HomePage({ searchParams }: PageProps) {
  return (
    <main>
      <h1>Cached article feed</h1>
      <p>The list is shared; the title filter is evaluated for this request.</p>
      <form action={refreshPosts}>
        <button type="submit">Refresh cached data</button>
      </form>
      <Suspense fallback={<p>Loading articles...</p>}>
        <FilteredPosts searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function FilteredPosts({ searchParams }: PageProps) {
  const rawQuery = (await searchParams).q;
  const queryValue = Array.isArray(rawQuery) ? (rawQuery[0] ?? '') : (rawQuery ?? '');
  const query = queryValue.trim().toLowerCase();
  const snapshot = await getPostSnapshot();
  const posts = snapshot.posts.filter(post => post.title.toLowerCase().includes(query));

  return (
    <section>
      <form method="get">
        <label htmlFor="q">Filter titles</label>
        <input id="q" name="q" defaultValue={Array.isArray(rawQuery) ? rawQuery[0] : rawQuery} />
        <button type="submit">Search</button>
      </form>
      <p>
        Cached snapshot generated at <time dateTime={snapshot.generatedAt}>{snapshot.generatedAt}</time>
      </p>
      {posts.length === 0 ? (
        <p>No titles match this search.</p>
      ) : (
        <ul>
          {posts.map(post => (
            <li key={post.id}>{post.title}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

This split keeps arbitrary search text out of the cache key because filtering is cheap and uses the same eight cached records. If a search term changes an expensive database query or remote request, make that value an explicit argument to a separately cached function instead; otherwise distinct inputs could incorrectly share one result. The `Suspense` fallback lets Next.js prerender the surrounding shell while request-time search data resolves.

## 🛠️ Step 4: Invalidate by Tag

Create `app/actions.ts`. A Server Action is a useful place to mark the shared entry stale after an editorial update or when an operator requests a refresh. This demo does not mutate the public sample API; it shows the invalidation signal only. In a real app, call it after the source write succeeds, not before.

:::warning
This action is deliberately unauthenticated for a local demonstration: anyone who can invoke it can repeatedly invalidate the shared cache. Before deployment, authenticate and authorize the operator inside the action, and apply an appropriate rate limit. Hiding the button alone does not protect the action.
:::

```typescript filename="actions.ts"
'use server';

import { revalidateTag } from 'next/cache';

export async function refreshPosts() {
  revalidateTag('sample-blog-posts', 'max');
}
```

The tag string must match the value passed to `cacheTag`. The recommended `'max'` profile uses stale-while-revalidate: the next request can receive the old snapshot while Next.js refreshes it, and a later request can see the new one. This avoids making every reader wait for the upstream source. The second argument is required in current Next.js guidance; the old one-argument call is deprecated. Use [`revalidateTag`](https://nextjs.org/docs/app/api-reference/functions/revalidateTag) for this behavior. For a Server Action that must show a user's own write immediately, Next.js documents `updateTag` as the read-your-own-writes option.

Tags group cache entries for invalidation; they do not change the cache key. A tag may intentionally cover several cached functions, such as a feed and its category pages. Keep tag names stable and specific enough that an update does not refresh unrelated data. Since this feed is public and has one shared result, a single collection tag is sufficient.

## 🧪 Step 5: Verify the Cache and Search Behavior

Run the production path so you can inspect the same server behavior that handles a Server Action:

```bash
pnpm build
pnpm start
```

Expected: the build completes, the server prints its local URL, and `/` shows up to eight article titles plus a snapshot timestamp. Search for a word from one of those titles; the list should narrow while the snapshot timestamp stays the same, provided the entry has not revalidated in the meantime. A timestamp alone does not prove the upstream request count; use the server-side log described below to observe cache execution.

Select “Refresh cached data”. The action marks `sample-blog-posts` stale. With `'max'`, the first render can still show the existing timestamp because refresh runs on demand in the background. Visit the page again after that refresh completes; the timestamp should advance. The article titles may remain unchanged because the public source may not have changed. A successful invalidation means the cached function becomes eligible to run again, not that it edits upstream data.

For more confidence, temporarily log inside `getPostSnapshot` while testing and inspect the server output: the function should run for the initial fill and after revalidation, not for each search query or ordinary cache hit. Remove diagnostic logging before deploying. If the build cannot reach the sample endpoint, check outbound network access; the example deliberately makes the source dependency visible rather than hiding it behind a mock.

---

## 🏁 Conclusion

This page keeps its policy readable: `use cache` defines the reusable boundary, `cacheLife` chooses freshness, and `cacheTag` gives server code a precise invalidation handle. Search remains request-specific under `Suspense`, outside the shared data snapshot. Before production, replace the sample endpoint, choose cache profiles from real freshness requirements, and verify invalidation on the same Node.js runtime and cache topology you will deploy.
