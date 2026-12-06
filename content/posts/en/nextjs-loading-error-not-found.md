---
title: 'Loading, Error, and Not Found UI in Next.js App Router'
publishedDate: '2026-09-11'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-05'
summary: 'Build a small Next.js 16 product route with loading, error, and not-found states, then verify navigation, retry, reset, and missing slugs.'
thumbnail: '/images/nextjs-loading-error-not-found-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: react
    name: React
    color: cyan
  - id: beginner-guide
    name: Beginner Guide
    color: pink
---

When a product route opens, its data may still be loading, the requested product may not exist, or rendering may fail. The App Router gives each state a dedicated file convention, so the fallback stays near the route it belongs to.

## 🌟 What You Will Build

This tutorial adds a small product route at `/products/[slug]`. It will show a loading fallback while its data is delayed, render a route-level not-found page for an unknown slug, and display an error boundary for a deliberately failing demo route.

| File            | Responsibility                                                       |
| --------------- | -------------------------------------------------------------------- |
| `loading.tsx`   | Suspense fallback while the segment's page or children are loading   |
| `not-found.tsx` | UI selected when `notFound()` is called in the segment               |
| `error.tsx`     | Client-side error boundary with retry and reset actions              |
| `page.tsx`      | Reads the route parameter, loads the product, and chooses the result |

The examples target Next.js 16.4.5 and use the App Router. They run with a Next.js server; the streaming behavior of `loading.tsx` is not available on a static export.

## 📋 Prerequisites

- Node.js and pnpm installed, with a Node version supported by Next.js 16.
- Basic familiarity with React components, TypeScript, and terminal commands.
- A local development environment that can run a Next.js server. A static-only web host cannot stream the route fallback shown here.

You do not need a database or external API. A short delay in the example makes the loading state easier to see.

## 🛠️ Step 1: Create an App Router Project

Create a project with TypeScript, the App Router, a `src/` directory, and the `@/*` import alias used below. The command may prompt for other starter options; their styling choices do not affect the route files. Then install the framework version used by this tutorial.

```bash
pnpm create next-app@16.4.5 nextjs-route-states --ts --app --src-dir --import-alias '@/*'
cd nextjs-route-states
pnpm add next@16.4.5
pnpm list next
```

Expected: the project is created and `pnpm list next` reports `next 16.4.5`. Keep the generated `src/app/layout.tsx`; these examples add files beneath it.

Create this route structure:

```text
src/
├── app/
│   ├── not-found.tsx
│   ├── page.tsx
│   └── products/
│       └── [slug]/
│           ├── error.tsx
│           ├── loading.tsx
│           ├── not-found.tsx
│           └── page.tsx
└── lib/
    └── products.ts
```

The root `not-found.tsx` is the app-wide fallback. The second one sits beside the dynamic route and gives missing products more specific copy.

## 🛠️ Step 2: Add a Small Product Catalog

The catalog waits briefly to make the loading state visible. The `error-demo` branch is only a deliberate failure switch for this tutorial; a real application should let actual data-access failures reach the boundary.

```typescript filename="products.ts"
export type Product = {
  slug: string;
  name: string;
  description: string;
};

const products: Product[] = [
  {
    slug: 'starter-kit',
    name: 'Starter Kit',
    description: 'A compact kit for a first project.',
  },
  {
    slug: 'field-notes',
    name: 'Field Notes',
    description: 'A notebook for ideas and plans.',
  },
];

export async function getProduct(slug: string): Promise<Product | undefined> {
  await new Promise(resolve => setTimeout(resolve, 700));

  if (slug === 'error-demo') {
    throw new Error('Simulated catalog failure');
  }

  return products.find(product => product.slug === slug);
}
```

Save this as `src/lib/products.ts`. Next, link to a valid product, a missing product, and the intentional error route so you can exercise each state without editing the URL.

```tsx filename="page.tsx"
import Link from 'next/link';

export default function HomePage() {
  return (
    <main>
      <h1>Product route demo</h1>
      <ul>
        <li>
          <Link href="/products/starter-kit">Open a product</Link>
        </li>
        <li>
          <Link href="/products/unknown-item">Open a missing product</Link>
        </li>
        <li>
          <Link href="/products/error-demo">Trigger the error demo</Link>
        </li>
      </ul>
    </main>
  );
}
```

Save it as `src/app/page.tsx`. The `Link` component navigates between routes; the URL slugs are the values the dynamic page will receive.

## 🛠️ Step 3: Resolve the Slug and Handle Missing Data

In Next.js 16, a dynamic page receives `params` as a promise. Await it before reading `slug`. Call `notFound()` in the render path when the lookup returns no product; Next.js stops rendering that segment and selects the nearest `not-found.tsx`.

```tsx filename="page.tsx"
import { notFound } from 'next/navigation';
import { getProduct } from '@/lib/products';

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await getProduct(slug);

  if (!product) {
    notFound();
  }

  return (
    <main>
      <h1>{product.name}</h1>
      <p>{product.description}</p>
    </main>
  );
}
```

Place this at `src/app/products/[slug]/page.tsx`. `notFound()` has a `never` return type, so TypeScript knows `product` exists after the guard. It also adds a `noindex` robots directive. If the response has already started streaming, its HTTP status can remain `200`; the not-found UI still renders. Check the screen, not only the status code.

## 🛠️ Step 4: Add Loading and Not-Found Screens

`loading.tsx` supplies a Suspense fallback for the page and nested children in its segment. It does not wrap a `layout.tsx` in the same folder. Keep the fallback lightweight and accessible so assistive technology can announce the state.

```tsx filename="loading.tsx"
export default function Loading() {
  return (
    <main aria-busy="true" aria-live="polite">
      <p role="status">Loading product…</p>
    </main>
  );
}
```

Save it beside the dynamic page. A route-level `not-found.tsx` handles the missing product; the root version is also useful for URLs that do not match any route.

```tsx filename="not-found.tsx"
import Link from 'next/link';

export default function ProductNotFound() {
  return (
    <main>
      <h1>Product not found</h1>
      <p>Check the product address or return to the start.</p>
      <Link href="/">Back to products</Link>
    </main>
  );
}
```

Save this beside the dynamic page. For an app-wide fallback, create `src/app/not-found.tsx` with copy that fits any unmatched URL. This root component does not need to call `notFound()` itself.

```tsx filename="not-found.tsx"
import Link from 'next/link';

export default function NotFound() {
  return (
    <main>
      <h1>Page not found</h1>
      <p>The address may be incorrect, or the page may have moved.</p>
      <Link href="/">Return home</Link>
    </main>
  );
}
```

Save this version as `src/app/not-found.tsx`. The route-level file remains at `src/app/products/[slug]/not-found.tsx`, so missing products get the more specific message.

## 🛠️ Step 5: Add a Client Error Boundary

`error.tsx` must be a Client Component because its buttons use event handlers. It receives the thrown value, `retry()`, and `reset()`. Prefer `retry()` for a transient server/data failure: it tries to fetch and render the segment again. `reset()` clears the boundary state and renders its children again without refetching; if the failure remains, the fallback can immediately return.

```tsx filename="error.tsx"
'use client';

import { useEffect } from 'react';

type RouteError = Error & { digest?: string };

export default function ProductError({
  error,
  retry,
  reset,
}: {
  error: RouteError;
  retry: () => void;
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Product route failed', error);
  }, [error]);

  return (
    <main role="alert">
      <h1>We could not load this product.</h1>
      <p>Try the request again. If it keeps failing, contact support.</p>
      {error.digest && <p>Reference: {error.digest}</p>}
      <button onClick={retry}>Retry request</button>
      <button onClick={reset}>Clear error state</button>
    </main>
  );
}
```

Put it beside `[slug]/page.tsx`. Do not display `error.message` to visitors: production server errors are intentionally sanitized, and internal details may be sensitive. Send diagnostics to private monitoring instead. This boundary covers the route's page and descendants, but not a layout or template above it in the same segment. Use `global-error.tsx` when the root layout itself needs a fallback; that file must render its own `<html>` and `<body>`.

## 🧪 Step 6: Verify Each State

Start the server from the project directory:

```bash
pnpm dev
```

Expected: Next.js reports that it is ready and prints a local URL, usually `http://localhost:3000`. Open these URLs in a browser:

| URL                            | Expected result                                                   |
| ------------------------------ | ----------------------------------------------------------------- |
| `/products/starter-kit`        | The loading message may appear briefly, then the product renders. |
| `/products/unknown-item`       | The segment-level “Product not found” screen appears.             |
| `/products/error-demo`         | The error boundary appears with retry and clear-error buttons.    |
| `/a-route-that-does-not-exist` | The root app-wide not-found screen appears.                       |

The intentional error keeps failing, so either action may return to the same error screen. That is expected: `reset()` is not a data retry. In a real route, use `retry()` after a transient fetch failure and give users a separate link to leave a persistently failing page.

You can also create a production build:

```bash
pnpm build
```

Expected: the build completes without TypeScript or route-convention errors. In a production deployment, verify the same routes against the running Next.js server. If your project uses `output: 'export'`, do not expect `loading.tsx` to stream during a request: Next.js lists this convention as unsupported for static export. A static host has no server request on which to stream that fallback.

For the version-specific details, see the official [loading.js](https://nextjs.org/docs/app/api-reference/file-conventions/loading), [error.js](https://nextjs.org/docs/app/api-reference/file-conventions/error), [not-found.js](https://nextjs.org/docs/app/api-reference/file-conventions/not-found), and [`notFound()`](https://nextjs.org/docs/app/api-reference/functions/not-found) references.

---

## 🏁 Conclusion

The App Router keeps route states beside the page they protect: `loading.tsx` covers suspended route work, `notFound()` selects the closest `not-found.tsx`, and a client `error.tsx` offers a controlled recovery path. `retry()` is the usual choice for server data failures; `reset()` is useful when clearing the boundary is enough.

Before production, replace the intentional error branch with real data access, log sanitized diagnostics privately, and confirm that your deployment supports the streaming behavior your loading UI depends on.
