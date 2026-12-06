---
title: 'SEO for Static Next.js Sites'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-05'
summary: 'Set page-specific metadata and social previews, then generate a sitemap and robots.txt that match a statically exported Next.js site.'
thumbnail: '/images/nextjs-seo-metadata-sitemap-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: documentation
    name: Documentation
    color: brown
  - id: beginner-guide
    name: Beginner Guide
    color: pink
---

Search engines and social apps need a useful description of each page before they can show it well. In this tutorial, we will set up page metadata, canonical URLs, Open Graph previews, a sitemap, and crawler rules in a Next.js App Router project. The examples are designed to be generated at build time, so they also work with a static export.

## 🌟 Overview

SEO is not a single setting. A page title and description describe the page; canonical metadata identifies its preferred URL; Open Graph fields shape link previews; and a sitemap lists public URLs for crawlers to discover. `robots.txt` communicates crawl preferences, but it is not an access-control mechanism. None of these files guarantees that a search engine will index a page or rank it higher. Useful content, working URLs, internal links, and crawl access still matter. Google explains the limits of sitemaps in its [sitemap overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview) and the role of crawler access in its [technical requirements](https://developers.google.com/search/docs/essentials/technical).

Next.js provides a typed Metadata API and special App Router file conventions. We will keep a small set of guide records as the source for page metadata and sitemap entries, then have the build emit the crawler files. This keeps the public URL list explicit and avoids request-time code that a static host cannot run. The [Next.js metadata guide](https://nextjs.org/docs/app/getting-started/metadata-and-og-images) covers the supported metadata APIs.

## 📋 Prerequisites

- Next.js 16.4.5 or a compatible Next.js 16 App Router project, TypeScript, and Node.js 26.13 or newer.
- A root-domain production URL, such as `https://www.example.com`, and a static export configured with `output: 'export'`.
- A `src/app` directory and permission to add build-time data under `src/lib`.
- An existing public homepage at `src/app/page.tsx`, since the sitemap includes `/`.
- A public 1200 × 630 share image at `public/images/site-share.png`, plus any route-specific images referenced below.

The filenames below are basenames. Place them at `src/app/layout.tsx`, `src/lib/seo-pages.ts`, `src/app/guides/[slug]/page.tsx`, `src/app/sitemap.ts`, and `src/app/robots.ts` respectively. The examples assume the export directory is `build`, as in this repository; a default Next.js project commonly uses `out` instead.

## 🛠️ Step 1: Set site-wide metadata

Export a `Metadata` object from a Server Component layout or page. Start with a title template, a clear default description, and the canonical production origin in `metadataBase`. Next.js uses that base to resolve relative metadata URLs. Do not set the canonical URL to `/` in the root layout: child pages could inherit a homepage canonical. Give each route its own canonical URL in the next step. These exports are Server Component APIs, so do not add `'use client'` to the layout. See the [Metadata API reference](https://nextjs.org/docs/app/api-reference/functions/generate-metadata).

```tsx filename="layout.tsx"
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.example.com'),
  title: {
    default: 'Field Notes',
    template: '%s | Field Notes',
  },
  description: 'Practical guides for building and operating web applications.',
  openGraph: {
    type: 'website',
    siteName: 'Field Notes',
    title: 'Field Notes',
    description: 'Practical guides for building and operating web applications.',
    url: '/',
    images: [{ url: '/images/site-share.png', width: 1200, height: 630, alt: 'Field Notes' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Field Notes',
    description: 'Practical guides for building and operating web applications.',
    images: ['/images/site-share.png'],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

Replace the example hostname and descriptions with your own. The build must use the public production origin; if previews use another domain, inject a validated origin at build time. Keep descriptions page-specific. The site-wide description is only a fallback.

## 🛠️ Step 2: Give each route its own canonical metadata

For a known set of public guide pages, put the content facts in one small module. A shared source makes the page renderer, metadata, and sitemap agree about which routes exist. In a larger app, load validated content from the same build-time data source rather than maintaining separate lists by hand.

```typescript filename="seo-pages.ts"
export const seoPages = [
  {
    slug: 'metadata-basics',
    title: 'Metadata basics in Next.js',
    description: 'Set page titles, descriptions, and canonical URLs in the App Router.',
    image: '/images/metadata-basics.png',
    imageAlt: 'A metadata checklist beside a web page preview',
    lastModified: '2026-11-18',
  },
  {
    slug: 'sitemaps-and-robots',
    title: 'Sitemaps and robots.txt',
    description: 'Publish a sitemap and crawler rules for a static website.',
    image: '/images/sitemaps-and-robots.png',
    imageAlt: 'A sitemap and crawler rules for a website',
    lastModified: '2026-11-24',
  },
] as const;
```

Next.js 16 route parameters are promises. `generateStaticParams` tells a static export which slug pages to render, while `generateMetadata` returns metadata for the same record used by the page. Set the canonical to the final public URL, not a preview hostname or a query-string variant. For a multilingual site, give each locale its own canonical and add language alternates only when those pages are genuine equivalents.

```tsx filename="page.tsx"
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { seoPages } from '../../../lib/seo-pages';

type Props = { params: Promise<{ slug: string }> };

const findPage = (slug: string) => seoPages.find(page => page.slug === slug);

export function generateStaticParams() {
  return seoPages.map(page => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = findPage(slug);
  if (!page) notFound();

  const url = `/guides/${page.slug}`;
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: url },
    openGraph: {
      type: 'article',
      siteName: 'Field Notes',
      title: page.title,
      description: page.description,
      url,
      images: [{ url: page.image, width: 1200, height: 630, alt: page.imageAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title: page.title,
      description: page.description,
      images: [page.image],
    },
  };
}

export default async function GuidePage({ params }: Props) {
  const { slug } = await params;
  const page = findPage(slug);
  if (!page) notFound();

  return (
    <main>
      <h1>{page.title}</h1>
      <p>{page.description}</p>
    </main>
  );
}
```

Local data keeps the build independent of a content service. If records come from an API, fetch them during the build and fail when a slug or required field is missing. With `output: 'export'`, a running Next.js server cannot create pages omitted from `generateStaticParams`; see the [static export guide](https://nextjs.org/docs/app/guides/static-exports).

## 🛠️ Step 3: Make Open Graph previews useful

The route metadata above sets Open Graph and Twitter card fields, but the referenced image must also exist and be publicly reachable. Use an image that represents the page, set accurate alternative text, and keep its URL on the production site. A static file convention such as `src/app/opengraph-image.png` is another option for a shared or route-level image; Next.js can associate it with the corresponding route. For a content-heavy site, explicit image URLs in each record make it easier to choose a distinct preview per article. Review the [Open Graph image convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/opengraph-image).

Inspect the exported HTML and request the image URL directly; the browser view alone does not prove a social preview works. The title template applies to page titles, while social titles and descriptions are explicit per route. A child `openGraph` object should include every field it needs because nested metadata is not automatically merged field by field. To exclude a page from search, use a `noindex` meta directive and let crawlers fetch it; blocking it in `robots.txt` can hide that directive.

## 🛠️ Step 4: Generate a sitemap from the same records

Add `sitemap.ts` in the App Router. Every entry should be a public, canonical URL that returns a real page. Keep `lastModified` tied to the content's actual update date: setting it to the current build date on every release reports a change that did not happen. The optional frequency and priority values are hints, not promises about crawl timing. Google describes a sitemap as a discovery aid, not a guarantee of crawling or indexing.

```typescript filename="sitemap.ts"
import type { MetadataRoute } from 'next';
import { seoPages } from '../lib/seo-pages';

const siteUrl = 'https://www.example.com';
export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: new URL('/', siteUrl).toString(),
      lastModified: '2026-11-28',
      changeFrequency: 'weekly',
      priority: 1,
    },
    ...seoPages.map(page => ({
      url: new URL(`/guides/${page.slug}`, siteUrl).toString(),
      lastModified: page.lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
  ];
}
```

The explicit static setting makes the route handler suitable for `output: 'export'`; its data is resolved during `next build`, not in response to a crawler request. This example assumes the site is served at the domain root. If it is mounted under a `basePath`, include that prefix in every public URL. Next.js writes the result as `/sitemap.xml`; its [sitemap file convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap) documents the return type and supported fields.

## 🛠️ Step 5: Publish crawler rules without treating them as security

Use `robots.ts` to make the crawl policy and sitemap location discoverable. Start by allowing public pages. Add a `disallow` rule only when you intentionally want to stop crawling a path; it does not remove a URL from the web or protect its contents. A robots file is public and voluntary, so private data must be protected by authentication and authorization, not by crawler rules. Google explains this distinction in its [robots.txt introduction](https://developers.google.com/search/docs/crawling-indexing/robots/intro).

```typescript filename="robots.ts"
import type { MetadataRoute } from 'next';

const siteUrl = 'https://www.example.com';
export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
```

If you need a page excluded from search results, use a `noindex` directive on that page and allow crawlers to fetch it so they can read the directive. Keep URLs you want indexed out of `disallow` rules. The [Next.js robots convention](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots) supports a typed object or a static text file; either way, verify the deployed response instead of assuming a local source file was published.

## 🧪 Step 6: Build and inspect the exported result

Run the production build, then check the actual files. With this repository's `distDir: 'build'` and `trailingSlash: false`, the sample route is emitted as an `.html` file. The sitemap and robots file should be at the export root.

```bash
pnpm build
test -f build/guides/metadata-basics.html
test -f build/sitemap.xml
test -f build/robots.txt
rg -n 'rel="canonical"|property="og:title"|property="og:image"|name="twitter:card"' build/guides/metadata-basics.html
rg -o '<loc>[^<]+' build/sitemap.xml
sed -n '1,20p' build/robots.txt
```

Expected results: all three `test` commands exit successfully; the HTML contains the page's absolute canonical, route-specific social title, image URL, and large-image card; the sitemap lists the homepage and both guide URLs under `https://www.example.com`; and `robots.txt` includes `User-Agent: *`, `Allow: /`, and the sitemap URL. If the tags are missing, check that the file exports are in a Server Component and that the route is included in `generateStaticParams`.

Serve the export or deploy it to a preview host. Request `/sitemap.xml`, `/robots.txt`, the `.html` route (or clean URL), and each share image; expect `200` and the right content type. Inspect page source and test a URL in your social platform's preview tool. After deployment, submit the sitemap in Search Console and monitor crawl and indexing reports. Search engines still decide what to crawl, display, and index.

---

## 🏁 Conclusion

Keep metadata, canonical URLs, social images, sitemap entries, and crawler rules aligned with the same public route data. Since a static export fixes them at build time, verify the deployed HTML and crawler files under the final hostname and mount path, then monitor indexing in Search Console.
