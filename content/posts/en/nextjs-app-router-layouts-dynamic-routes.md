---
title: 'Build a Blog with Next.js App Router'
publishedDate: '2026-08-25'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-04'
summary: 'Build a small blog with Next.js 16.4.5 App Router and learn how layouts, route groups, dynamic params, loading UI, and error boundaries fit together.'
thumbnail: '/images/nextjs-app-router-layouts-dynamic-routes-thumbnail.webp'
readingTime: '12 min read'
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

The App Router turns folders and a small set of special files into a route tree. This tutorial builds a tiny blog index and article page so you can see how shared layouts, route groups, dynamic parameters, and route-level fallbacks work together in Next.js 16.4.5.

## 🌟 What You Will Build

The finished app has a shared site shell, a `/blog` index, and one detail page per article. The `(site)` folder organizes public pages without adding a segment to their URLs; `[slug]` captures the article identifier.

| File                                  | URL or responsibility                                   |
| ------------------------------------- | ------------------------------------------------------- |
| `src/app/layout.tsx`                  | Required root document with `<html>` and `<body>`       |
| `src/app/(site)/layout.tsx`           | Shared navigation for the site section                  |
| `src/app/(site)/page.tsx`             | `/` home page                                           |
| `src/app/(site)/blog/page.tsx`        | `/blog` article index                                   |
| `src/app/(site)/blog/[slug]/page.tsx` | `/blog/:slug` article detail                            |
| `loading.tsx` and `error.tsx`         | Loading and unexpected-error UI for the article segment |

The central rule is simple: folders describe URL segments, while files such as `page.tsx` and `layout.tsx` decide what UI exists at those segments. A folder alone does not make a public page.

## 📋 Prerequisites

- Node.js compatible with the installed Next.js version and pnpm.
- Basic TypeScript and React familiarity.
- A terminal and a text editor.

The sample uses local in-memory data so the route behavior is easy to verify without a database or API credentials.

## 🛠️ Step 1: Create the Project and Map Its Routes

Start from the official App Router scaffold, then pin Next.js to the version used for these examples. The options select TypeScript, the App Router, a `src/` directory, and the `@/*` alias. This example uses route-segment configuration, so it disables Cache Components; styling choices do not affect the route tree.

```bash
pnpm create next-app@16.4.5 app-router-guide --ts --app --src-dir --import-alias '@/*' --no-cache-components
cd app-router-guide
pnpm add next@16.4.5
```

Create or arrange the following files. Move or remove the scaffold's `src/app/page.tsx` when adding `src/app/(site)/page.tsx`: both map to `/`, so leaving both causes a route conflict. The route group name is intentionally in parentheses, and the dynamic folder uses square brackets.

```text
src/
├── app/
│   ├── layout.tsx
│   ├── not-found.tsx
│   └── (site)/
│       ├── layout.tsx
│       ├── page.tsx
│       └── blog/
│           ├── page.tsx
│           └── [slug]/
│               ├── page.tsx
│               ├── loading.tsx
│               └── error.tsx
└── lib/
    └── posts.ts
```

`(site)` is a route group: it helps organize files and attach a layout, but it does not appear in the URL. Therefore `(site)/blog/page.tsx` resolves to `/blog`, not `/(site)/blog`. Avoid putting the same URL path in two different groups; both would compete for one route.

## 🛠️ Step 2: Add the Root and Section Layouts

Every App Router tree needs a root layout. It owns the document tags; nested layouts wrap only the pages beneath their folder and should render their `children` where the page content belongs.

```tsx filename="layout.tsx"
import type { ReactNode } from 'react';

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

Put this root file at `src/app/layout.tsx`. The site layout below adds navigation to the home page, index, and all article routes without repeating the same markup.

```tsx filename="layout.tsx"
import Link from 'next/link';
import type { ReactNode } from 'react';

export default function SiteLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <header>
        <nav aria-label="Main navigation">
          <Link href="/">Home</Link>
          {' | '}
          <Link href="/blog">Blog</Link>
        </nav>
      </header>
      <main>{children}</main>
    </>
  );
}
```

Save the second file at `src/app/(site)/layout.tsx`. The composition is `RootLayout → SiteLayout → page`; the root layout is not duplicated in the nested layout. A route group can also support separate root layouts, but navigating between different root layouts causes a full page load, so one root layout is simpler for this example.

## 🛠️ Step 3: Add a Small, Trusted Post Catalog

Keep route data in a module rather than deriving a file path from a URL parameter. The exact slug lookup below accepts only records in the catalog and gives the page a clear not-found path for everything else.

```typescript filename="posts.ts"
export type Post = {
  slug: string;
  title: string;
  excerpt: string;
  paragraphs: string[];
};

const posts: Post[] = [
  {
    slug: 'app-router-basics',
    title: 'How the App Router fits together',
    excerpt: 'A short tour of layouts, pages, and route segments.',
    paragraphs: [
      'Folders describe the route tree, while special files provide the UI for each part of it.',
      'A shared layout keeps navigation in one place as readers move between pages.',
    ],
  },
  {
    slug: 'dynamic-routes',
    title: 'A route for every article',
    excerpt: 'Use a dynamic segment when content has a stable slug.',
    paragraphs: [
      'The slug is a route parameter, not a trusted filesystem path.',
      'Resolve it against known content and return a not-found page for unknown values.',
    ],
  },
];

export function getPosts(): Post[] {
  return posts;
}

export function getPostBySlug(slug: string): Post | undefined {
  return posts.find(post => post.slug === slug);
}
```

The home page can link into the same catalog. `Link` provides client-side navigation for internal routes and still renders a normal link target for the browser.

```tsx filename="page.tsx"
import Link from 'next/link';
import { getPosts } from '@/lib/posts';

export default function HomePage() {
  const posts = getPosts();

  return (
    <section>
      <h1>Route Notes</h1>
      <p>Learn the App Router by following a small blog.</p>
      <ul>
        {posts.map(post => (
          <li key={post.slug}>
            <Link href={`/blog/${post.slug}`}>{post.title}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
```

Save it as `src/app/(site)/page.tsx`. The explicit `key` gives React a stable identity for each list item.

## 🛠️ Step 4: Render the Index and a Dynamic Article

The nested `blog/page.tsx` creates `/blog`; `[slug]/page.tsx` handles each article URL. In Next.js 16.4.5, `params` is asynchronous, so await it before reading `slug`.

```tsx filename="page.tsx"
import Link from 'next/link';
import { getPosts } from '@/lib/posts';

export default function BlogIndexPage() {
  const posts = getPosts();

  return (
    <section>
      <h1>Articles</h1>
      <ul>
        {posts.map(post => (
          <li key={post.slug}>
            <h2>
              <Link href={`/blog/${post.slug}`}>{post.title}</Link>
            </h2>
            <p>{post.excerpt}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
```

Add the dynamic page next. `generateStaticParams` tells the build which article slugs to prerender; `dynamicParams = false` makes unknown slugs return not-found instead of attempting on-demand generation.

```tsx filename="page.tsx" {4-8}
import { notFound } from 'next/navigation';
import { getPostBySlug, getPosts } from '@/lib/posts';

export function generateStaticParams() {
  return getPosts().map(post => ({ slug: post.slug }));
}

export const dynamicParams = false;

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = getPostBySlug(slug);

  if (!post) {
    notFound();
  }

  return (
    <article>
      <h1>{post.title}</h1>
      <p>{post.excerpt}</p>
      {post.paragraphs.map(paragraph => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </article>
  );
}
```

For this small catalog, generation and lookup read the same in-memory source, so their slug lists cannot drift. If content later comes from a CMS, use the same trusted source for both and validate the returned shape before rendering it.

## 🛠️ Step 5: Add Loading, Not-Found, and Error UI

These conventions are scoped by folder. `loading.tsx` supplies a Suspense fallback for the segment's page and descendants; it does not wrap a layout in that same folder. It is most visible when the page suspends on asynchronous work, so the in-memory example may finish before the fallback can be noticed.

```tsx filename="loading.tsx"
export default function Loading() {
  return <p role="status">Loading article…</p>;
}
```

Call `notFound()` when a lookup misses. A root `not-found.tsx` provides the app-wide fallback; a route-specific `not-found.tsx` can be placed lower in the tree when a section needs different copy.

```tsx filename="not-found.tsx"
export default function NotFound() {
  return (
    <section>
      <h1>Article not found</h1>
      <p>Check the address or return to the article index.</p>
    </section>
  );
}
```

Unexpected rendering failures use `error.tsx`. Error boundaries must be Client Components and receive the thrown value plus a `retry()` function. Do not show raw server error details to readers.

```tsx filename="error.tsx"
'use client';

export default function BlogError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <section role="alert">
      <h1>This article could not be loaded.</h1>
      <button onClick={() => retry()}>Try again</button>
    </section>
  );
}
```

Place it beside `[slug]/page.tsx`. It catches errors in that segment's page and descendants, but not errors from a layout in the same segment or a parent layout. Use `global-error.tsx` for root-layout failures; send sanitized diagnostics to private monitoring without exposing raw server details in the page.

## 🧪 Step 6: Run and Verify the Routes

Start the development server and open the article list. The first two requests should succeed; the unknown slug should use the not-found behavior.

```bash
pnpm dev
```

Expected: the terminal prints a local URL, usually `http://localhost:3000`. In another terminal, check the rendered routes:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/blog
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/blog/app-router-basics
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/blog/unknown-slug
```

Expected status codes are `200`, `200`, and `404`. Then run a production build:

```bash
pnpm build
```

The build should complete and list the home, index, and generated article routes. If you add another catalog record, both the index and `generateStaticParams` update from the same data source.

## 🛠️ Step 7: Choose Runtime or Static Hosting Deliberately

With a Node.js deployment, Next.js can render dynamic routes on demand when `dynamicParams` is enabled. This example instead uses `generateStaticParams` and disables unlisted params, which is also the right shape for a static export when every slug is known at build time.

If you set `output: 'export'`, keep `generateStaticParams` and do not switch this segment to `dynamicParams = true`: a static host cannot generate an unlisted server-rendered route after deployment. Configure the host's 404 response as well. `loading.tsx` remains useful for suspended route work in a Next.js runtime, but a static file host cannot stream a server fallback for a future request.

Keep the slug lookup constrained to known records. Do not concatenate a user-controlled slug into a filesystem path or dynamic import; if content moves to a database or CMS, validate the identifier and enforce authorization before returning private content.

For version-specific details, see the official [project structure](https://nextjs.org/docs/app/getting-started/project-structure), [layouts and pages](https://nextjs.org/docs/app/getting-started/layouts-and-pages), [route groups](https://nextjs.org/docs/app/api-reference/file-conventions/route-groups), [dynamic segments](https://nextjs.org/docs/app/api-reference/file-conventions/dynamic-routes), [`generateStaticParams`](https://nextjs.org/docs/app/api-reference/functions/generate-static-params), [`loading.tsx`](https://nextjs.org/docs/app/api-reference/file-conventions/loading), [`error.tsx`](https://nextjs.org/docs/app/api-reference/file-conventions/error), and [static exports](https://nextjs.org/docs/app/guides/static-exports) guides.

---

## 🏁 Conclusion

The App Router combines URL segments from folders with UI from special files: layouts compose shared shells, route groups organize without changing URLs, and dynamic segments turn trusted content identifiers into pages. Loading, not-found, and error conventions keep each route's states close to the code they protect.

Before production, replace the sample catalog with a validated content source, add monitoring for server errors, and decide whether unknown slugs should be generated at request time or rejected by a static deployment.
