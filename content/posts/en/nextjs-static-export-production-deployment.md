---
title: 'Deploying a Next.js Static Export'
publishedDate: '2026-08-26'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-04'
summary: 'Build and deploy a Next.js 16.4.5 static export with generated dynamic routes, correct subpath asset URLs, predictable trailing-slash output, and production checks.'
thumbnail: '/images/nextjs-static-export-production-deployment-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: configuration
    name: Configuration
    color: cyan
  - id: performance
    name: Performance
    color: purple
---

A static export is more than a build option: it changes what can happen after deployment. This tutorial builds a small App Router site, generates every dynamic route ahead of time, and verifies the files and URLs that a static host will serve.

## 🌟 What reaches production

With `output: 'export'`, `next build` renders routes into HTML and emits the JavaScript, CSS, and other assets needed by the browser. The result can run on a static file host, but there is no Next.js server after deployment to resolve an unknown route, read a request cookie, or execute a server action. The [static export guide](https://nextjs.org/docs/app/guides/static-exports) describes the supported build-time model and its limits.

Treat the build as the point when server-side work happens. Any route, page data, and metadata that must exist at request time need to be known and rendered before the export is uploaded.

## 📋 Prerequisites

- A Next.js 16.4.5 App Router project and its package manager.
- A static host or object-storage website endpoint that serves HTML, JavaScript, CSS, and image files.
- A complete build-time data source for every route that must be directly reachable.
- A deployment path decision: domain root such as `https://example.com/`, or a subpath such as `https://example.com/docs/`.

The code examples use a local post list so the build is deterministic and does not depend on a live API.

## 🛠️ Step 1: Keep request-time features out of the export

Static export works well when a page can be rendered during `next build` and then served unchanged. It does not provide request-time Next.js features such as `cookies()`, `headers()`, Proxy, Server Actions, ISR, or request-dependent Route Handlers. A `GET` Route Handler can be emitted as a static file when it is explicitly static; it cannot inspect a live request after deployment. The [static export feature list](https://nextjs.org/docs/app/guides/static-exports#unsupported-features) is the final check when deciding whether a feature fits.

If a page needs user-specific data, render a public shell and fetch that data from a browser-accessible API, or deploy the app with a Next.js server instead. Never put API credentials or other secrets in client code or `NEXT_PUBLIC_*` variables; those values are included in the browser bundle.

## 🛠️ Step 2: Generate every dynamic route at build time

For a route at `src/app/posts/[slug]/page.tsx`, return one object for every slug that should exist in the export. Save this minimal local data source as `src/lib/posts.ts`; a production project can replace it with validated content loaded during the build.

```typescript filename="posts.ts"
export const posts = [
  {
    slug: 'static-export-basics',
    title: 'Static export basics',
    summary: 'Render a known page at build time.',
  },
  {
    slug: 'dynamic-routes',
    title: 'Dynamic routes',
    summary: 'Generate a route for every known slug.',
  },
] as const;
```

The route below uses Next.js 16's promise-based `params` type and returns only known paths. `dynamicParams = false` makes the contract explicit: a slug omitted from the generated list is not a route that the exported site can create later. See [generateStaticParams](https://nextjs.org/docs/app/api-reference/functions/generate-static-params) and the [`dynamicParams` route-segment option](https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config#dynamicparams).

```tsx filename="page.tsx"
import { notFound } from 'next/navigation';
import { posts } from '../../../lib/posts';

export const dynamicParams = false;

export function generateStaticParams() {
  return posts.map(post => ({ slug: post.slug }));
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = posts.find(item => item.slug === slug);

  if (!post) notFound();

  return (
    <main>
      <h1>{post.title}</h1>
      <p>{post.summary}</p>
    </main>
  );
}
```

During `next build`, Next.js calls `generateStaticParams()` and renders one HTML page for each returned slug. If the route data comes from a remote service, make that service available to the build job and fail the build on missing or invalid records; a browser-side request cannot fill in a page that was never exported.

## 🛠️ Step 3: Configure the URL prefix and output shape

Choose the final public URL before building. `basePath` is embedded in the generated client bundles, so changing the mount path later requires another build. It must be a path prefix without a trailing slash, for example `/docs`; the official [`basePath` reference](https://nextjs.org/docs/app/api-reference/config/next-config-js/basePath) covers subpath deployments.

```typescript filename="next.config.ts"
import type { NextConfig } from 'next';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

if (basePath && (!basePath.startsWith('/') || basePath.endsWith('/'))) {
  throw new Error('NEXT_PUBLIC_BASE_PATH must start with / and must not end with /');
}

const nextConfig: NextConfig = {
  output: 'export',
  distDir: 'build',
  basePath,
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
```

This example sets `distDir: 'build'`, matching this repository's configuration, so its export is written to `build/`. Without that setting, the default export directory is `out/`. With `trailingSlash: true`, `/posts/dynamic-routes/` is represented by `build/posts/dynamic-routes/index.html`, which works naturally with hosts that serve a directory's `index.html`. With the default `false`, the export uses `.html` files such as `build/posts/dynamic-routes.html`; configure the host to map clean URLs to those files. The [`trailingSlash` reference](https://nextjs.org/docs/app/api-reference/config/next-config-js/trailingSlash) documents both layouts.

For a `/docs` deployment, the host must publish the contents of `build/` under the URL prefix `/docs/`. The files remain in the export directory; `basePath` changes their generated URLs, not the need for the host to mount that directory at the matching path.

## 🛠️ Step 4: Make links and assets use the same prefix

Next.js applies `basePath` automatically to routes passed to `next/link`. Public files are different: a file at `public/images/brand-mark.svg` is served from the site's public URL, so include the prefix in its URL. The same requirement applies to the `src` passed to `next/image`; this example uses `images.unoptimized` because the default image optimizer needs a server.

```tsx filename="BrandMark.tsx"
import Image from 'next/image';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export function BrandMark() {
  return <Image src={basePath + '/images/brand-mark.svg'} alt="Brand" width={160} height={40} />;
}
```

Use `assetPrefix` only when you intentionally serve Next.js build assets such as `/_next/static/*` from a CDN. It is not a replacement for `basePath`: it does not prefix application routes or files in `public/`. See the official [`assetPrefix` reference](https://nextjs.org/docs/app/api-reference/config/next-config-js/assetPrefix) and [public folder reference](https://nextjs.org/docs/app/api-reference/file-conventions/public-folder).

This repository conditionally registers `/graphql` and `/api/*` rewrites for development. A dev server can proxy those requests while it is running, but rewrites are not emitted as routing logic in a static export. In production, point browser requests at the real API origin or configure a reverse proxy/CDN rule at the host; also configure the API's CORS policy for the deployed site origin. The [rewrites reference](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites) notes that rewrites are unsupported by static export.

## 🧪 Step 5: Build and inspect the exported files

The following commands use this repository's configured `build/` directory and a POSIX shell. They verify both the root document and the generated dynamic route rather than relying only on the development server.

```bash
pnpm build &&
test -f build/index.html &&
test -f build/posts/dynamic-routes/index.html &&
printf 'Static route files exist\n'
```

Expected result: the build completes, both `test` commands exit with status `0`, and the final line prints. If a route file is missing, check that the segment has `generateStaticParams()` and that its slug appears in the data returned by that function.

Now build for a subpath and inspect the HTML references:

```bash
NEXT_PUBLIC_BASE_PATH=/docs pnpm build
test -f build/posts/dynamic-routes/index.html
rg -o '/docs/_next/static/[^"]+' build/index.html | head -1
```

The route file should still exist under `build/posts/`; the matching browser URL is `/docs/posts/dynamic-routes/`. The asset match should start with `/docs/_next/static/`. If you render `BrandMark` on the page, its generated image URL should start with `/docs/images/`. A root-level static preview does not model the `/docs` mount by itself, so use a preview host or local server mapping that publishes this export directory at that prefix.

## ▶️ Step 6: Preview and verify the deployment

The previous step built for `/docs`. Before previewing a root deployment, rebuild with an empty base path and then serve the export directory. The development server is not a substitute for this check because it can resolve routes and proxy requests that the uploaded files cannot.

```bash
NEXT_PUBLIC_BASE_PATH= pnpm build
pnpm dlx serve build
```

Open `http://localhost:3000/`, then open `http://localhost:3000/posts/dynamic-routes/` directly and refresh it. Expect the generated page and its assets to load without a Next.js process. Before promoting a subpath build, repeat those checks at the actual `/docs/` preview URL and confirm that HTML, CSS, JavaScript, images, and API requests use the intended host and prefix.

Check these deployment details as well:

- Open a nested route directly, not only through client-side navigation. The host must serve the matching `index.html` (or map a clean URL to its `.html` file).
- Confirm that a generated route and its `/_next/static/` assets return `200`; a missing prefix often appears as `404` JavaScript or CSS requests.
- Confirm that an unknown slug returns the host's `404` page. With a static export, adding a new slug means rebuilding and publishing again.
- Ensure public build data contains no credentials or private user records. Static HTML and JavaScript can be downloaded by anyone who can reach the site.
- If the app calls a separate API, test it from the deployed origin. A development rewrite can hide a missing production API URL or CORS configuration.

---

## 🏁 Conclusion

This deployment model makes every route explicit: `generateStaticParams()` creates the pages, `basePath` fixes their public location at build time, and `trailingSlash` determines the file layout the host must serve. Before production, add a preview check that opens a nested route directly under the final mount path and verifies its assets and API calls.
