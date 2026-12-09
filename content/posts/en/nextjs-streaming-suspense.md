---
title: 'Next.js Streaming with Suspense: Render the Page in Pieces'
publishedDate: '2026-09-24'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: >-
  Keep a product page useful while reviews load by placing a Suspense boundary
  around slow server data, then verify the fallback and streamed result.
thumbnail: /images/nextjs-streaming-suspense-thumbnail.webp
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: react
    name: React
    color: cyan
---

A page that waits for every request before rendering gives users an empty screen when one section is slow. This tutorial keeps the product shell visible while a reviews section loads independently with React Suspense.

## 🌟 What Streaming Changes

Streaming lets the server send ready parts of a response before slower sections finish. In the App Router, a `Suspense` fallback marks where that later content can appear; `loading.tsx` provides a route-level fallback. Streaming requires a Next.js runtime and is not supported by `output: 'export'`. Review the [Next.js streaming guide](https://nextjs.org/docs/app/guides/streaming) before choosing a deployment target.

## 📋 Prerequisites

- Node.js and a Next.js 16 App Router project running with a server runtime.
- Basic TypeScript, async function, and React component familiarity.
- A reviews API endpoint available as `REVIEWS_API_URL`, returning a JSON array with string `id`, `author`, and `body` fields.

The example requests fresh reviews for each server render. Add authentication and response validation if the real API requires them.

## 🛠️ Step 1: Put the Slow Request Inside Its Own Component

Create an async Server Component for reviews. It owns the request, so the page can place a boundary around precisely the part that may take longer.

For example, place `reviews.tsx`, `page.tsx`, and `loading.tsx` together under `app/product/`; the route is then `/product`.

```tsx filename="reviews.tsx"
type Review = {
  id: string;
  author: string;
  body: string;
};

export async function Reviews() {
  const apiUrl = process.env.REVIEWS_API_URL;
  if (!apiUrl) {
    throw new Error('REVIEWS_API_URL is missing');
  }

  const response = await fetch(apiUrl, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error('Reviews request failed');
  }

  const reviews = (await response.json()) as Review[];

  return (
    <ul>
      {reviews.map(review => (
        <li key={review.id}>
          <h3>{review.author}</h3>
          <p>{review.body}</p>
        </li>
      ))}
    </ul>
  );
}
```

The response type keeps the example readable but does not inspect the JSON at runtime. A production data-access layer should validate its response and distinguish an unavailable service from an empty review list.

## 🛠️ Step 2: Stream Reviews Behind a Suspense Boundary

The page can return its heading and product summary without awaiting `Reviews`. React shows the fallback while the async Server Component is suspended, then replaces it when the request completes.

```tsx filename="page.tsx" {12-14}
import { Suspense } from 'react';
import { Reviews } from './reviews';

export default function ProductPage() {
  return (
    <main>
      <h1>Trail Backpack</h1>
      <p>Lightweight day pack with a 24-liter capacity.</p>

      <section aria-labelledby="reviews-heading">
        <h2 id="reviews-heading">Customer reviews</h2>
        <Suspense fallback={<p role="status">Loading reviews...</p>}>
          <Reviews />
        </Suspense>
      </section>
    </main>
  );
}
```

The boundary is useful only if the work that suspends is below it. Do not await the same request in `ProductPage` before returning the JSX, or the page will block before React can render the fallback.

## 🛠️ Step 3: Add a Route-Level Loading State

Use `loading.tsx` when the route itself needs a fallback during navigation. It wraps the page segment in a Suspense boundary; the explicit boundary from the previous step still gives reviews their own smaller loading state.

```tsx filename="loading.tsx"
export default function Loading() {
  return (
    <main aria-busy="true">
      <h1>Loading product...</h1>
      <p role="status">Preparing the product page.</p>
    </main>
  );
}
```

Place `loading.tsx` beside the route's `page.tsx`. Keep fallback dimensions and labels close to the content they replace, so streamed updates do not cause confusing jumps or leave assistive technology without status information.

## 🧪 Step 4: Observe the Two Rendering States

Set `REVIEWS_API_URL` on the server and run the application with `pnpm dev`. Use a test endpoint that delays its response briefly, then open `/product`.

- The product heading and summary should appear before the reviews response completes.
- `Loading reviews...` should occupy the reviews section while the request is pending.
- The fallback should be replaced with the returned author names and review text.
- If the request fails, the route's nearest error boundary should handle the error; Suspense is for pending work, not error handling.

Run `pnpm build` with the intended deployment configuration as well. A static export cannot stream request-time server data; use a supported server deployment for this pattern. Test the deployed path too: reverse proxies, hosts, or browsers can buffer responses, so a fallback visible locally is not proof of incremental delivery in production.

---

## 🏁 Conclusion

The product page now streams its fast content first and keeps the slow reviews request behind a focused Suspense boundary. Before production, validate review payloads, provide an error boundary and an accessible empty state, and confirm the hosting runtime supports streaming rather than static export.
