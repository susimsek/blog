---
title: 'Next.js App Router Internationalization'
publishedDate: '2026-10-18'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Build English and Turkish routes with App Router, typed dictionaries, locale-aware metadata, and checks for a static export.'
thumbnail: '/images/nextjs-internationalization-app-router-thumbnail.webp'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: react
    name: React
    color: cyan
  - id: typescript
    name: TypeScript
    color: yellow
---

Translating text is only one part of internationalization. URLs, the document language, formatting, and search metadata also need to agree on which locale a visitor is viewing. Let's build a small English and Turkish site where that choice is explicit in the URL.

## 🌟 What We Will Build

The sample generates `/en` and `/tr` at build time, loads the corresponding dictionary on the server, and links between the two versions. Each page has its own canonical URL and reciprocal language alternates. The [Next.js internationalization guide](https://nextjs.org/docs/app/guides/internationalization) describes the same locale-segment approach.

This is a static export, not browser-language detection: a static host cannot run Next.js Proxy. Configure a redirect from `/` to `/en` at the host if needed, or add a separate language-selection page. Explicit locale links remain useful even when a server or CDN performs language negotiation.

## 📋 Prerequisites

- Node.js 26.13 or later, pnpm, and basic React and TypeScript knowledge.
- A terminal and a public site origin you control for deployment. The example uses `https://example.com` as a placeholder, not a working production address.
- Next.js 16.4.5 and its compatible React dependencies, installed by the scaffold. No translation package or external service is required.

## 🛠️ Step 1: Create the Project

Create a fresh App Router project and pin Next.js to the version used here:

```bash
pnpm create next-app@16.4.5 next-i18n-demo --ts --app --src-dir --import-alias '@/*' --no-cache-components --yes
cd next-i18n-demo
pnpm add next@16.4.5
```

Remove the scaffold's `src/app/page.tsx` and `src/app/layout.tsx`. The locale layout below becomes the root layout. Keep the generated TypeScript configuration and dependencies; the scaffold's CSS and assets are not required by this example. Create these files:

```text
next.config.ts
src/
  app/
    [lang]/
      layout.tsx
      page.tsx
  lib/
    dictionaries/
      en.json
      tr.json
    i18n.ts
tests/
  export.test.mjs
```

Replace `next.config.ts` with the following. The default export directory is `out`; `trailingSlash: true` makes the generated pages `out/en/index.html` and `out/tr/index.html`.

```typescript filename="next.config.ts"
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
};

export default nextConfig;
```

## 🛠️ Step 2: Define Locales and Translations

Create `src/lib/dictionaries/en.json`:

```json filename="en.json"
{
  "title": "Welcome to Field Notes",
  "description": "Practical notes for developers.",
  "languageLabel": "Language",
  "dateLabel": "Published"
}
```

Create `src/lib/dictionaries/tr.json` with the same keys:

```json filename="tr.json"
{
  "title": "Field Notes'a hoş geldiniz",
  "description": "Geliştiriciler için pratik notlar.",
  "languageLabel": "Dil",
  "dateLabel": "Yayın tarihi"
}
```

In `src/lib/i18n.ts`, use an explicit allowlist before indexing dictionaries. Do not construct import paths from an untrusted URL parameter. The shared `Dictionary` type checks required keys and value types when TypeScript checks the project.

```typescript filename="i18n.ts"
import en from './dictionaries/en.json';
import tr from './dictionaries/tr.json';

export const locales = ['en', 'tr'] as const;
export type Locale = (typeof locales)[number];

type Dictionary = {
  title: string;
  description: string;
  languageLabel: string;
  dateLabel: string;
};

const dictionaries: Record<Locale, Dictionary> = { en, tr };

export function isLocale(value: string): value is Locale {
  return locales.some(locale => locale === value);
}

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}
```

TypeScript's structural typing catches missing required keys and wrong value types here, but does not reliably reject extra keys in imported JSON. Add a schema or key-parity check in CI when dictionaries grow. These imports are used only by Server Components in this example; do not place secrets in translation files or public HTML.

## 🛠️ Step 3: Add the Locale Layout and Page

Create `src/app/[lang]/layout.tsx`. `params` is asynchronous in this Next.js version. The layout generates the two known locale values, rejects others, and sets the document's `lang` attribute.

```tsx filename="layout.tsx"
import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { isLocale, locales } from '@/lib/i18n';

export function generateStaticParams() {
  return locales.map(lang => ({ lang }));
}

export default async function RootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();

  return (
    <html lang={lang}>
      <body>{children}</body>
    </html>
  );
}
```

Create `src/app/[lang]/page.tsx`. The page validates the parameter independently: a parent layout's guard should not be treated as a type or security guarantee for other segments. The sample uses one fixed page, so switching languages points to the equivalent root page; real sites need an explicit mapping for translated slugs and missing translations.

```tsx filename="page.tsx"
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDictionary, isLocale } from '@/lib/i18n';

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const dictionary = getDictionary(lang);

  return {
    metadataBase: new URL('https://example.com'),
    title: dictionary.title,
    description: dictionary.description,
    alternates: {
      canonical: `/${lang}/`,
      languages: { en: '/en/', tr: '/tr/' },
    },
  };
}

export default async function HomePage({ params }: Props) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const dictionary = getDictionary(lang);
  const published = new Date('2026-12-06T12:00:00Z');
  const formattedDate = new Intl.DateTimeFormat(lang, {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(published);

  return (
    <main>
      <nav aria-label={dictionary.languageLabel}>
        <Link href="/en/" hrefLang="en" lang="en" aria-current={lang === 'en' ? 'page' : undefined}>
          English
        </Link>
        {' | '}
        <Link href="/tr/" hrefLang="tr" lang="tr" aria-current={lang === 'tr' ? 'page' : undefined}>
          Türkçe
        </Link>
      </nav>
      <h1>{dictionary.title}</h1>
      <p>{dictionary.description}</p>
      <p>
        {dictionary.dateLabel}: <time dateTime="2026-12-06">{formattedDate}</time>
      </p>
    </main>
  );
}
```

Replace `https://example.com` before a real build with the actual public origin. The `alternates` URLs must point to genuinely equivalent, publicly accessible pages; they are hints, not an indexing guarantee. See the [Metadata API](https://nextjs.org/docs/app/api-reference/functions/generate-metadata#alternates) for URL resolution. The UTC time zone makes this fixed example reproducible; choose a product-appropriate time zone for real dates.

For plural forms, interpolation, rich text, or translator workflows, use a dedicated internationalization library and validate its App Router and static-export support. Never insert untrusted translated HTML with `dangerouslySetInnerHTML` without an appropriate sanitization policy.

## 🧪 Step 4: Build and Verify Both Locales

Create `tests/export.test.mjs`. This Node.js built-in test reads the actual exported HTML; it requires no additional test dependency.

```javascript filename="export.test.mjs"
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';

for (const [locale, title] of [
  ['en', 'Welcome to Field Notes'],
  ['tr', "Field Notes'a hoş geldiniz"],
]) {
  test(`static ${locale} page has localized content and metadata`, async () => {
    const html = await readFile(`out/${locale}/index.html`, 'utf8');
    assert.match(html, new RegExp(`<html[^>]*lang="${locale}"`));
    assert.ok(html.includes(title.replace("'", '&#x27;')) || html.includes(title));
    const links = html.match(/<link\b[^>]*>/gi) ?? [];
    assert.ok(
      links.some(link => link.includes('rel="canonical"') && link.includes(`href="https://example.com/${locale}/"`)),
    );
    for (const alternate of ['en', 'tr']) {
      assert.ok(
        links.some(
          link =>
            link.includes('rel="alternate"') &&
            link.toLowerCase().includes(`hreflang="${alternate}"`) &&
            link.includes(`href="https://example.com/${alternate}/"`),
        ),
      );
    }
  });
}
```

Build first, then run the tests:

```bash
pnpm build
node --test tests/export.test.mjs
```

Both tests should pass. Inspect `out/en/index.html` and `out/tr/index.html` for translated headings, `lang`, canonical links, and both alternate links. Serve `out` using a static host that supports directory indexes; `/en/` and `/tr/` should display the matching text and language link. An unknown path such as `/fr/` should return the host's 404 response; configure the host to serve the exported 404 page with a 404 status. The exact host behavior is outside Next.js's exported files.

The sample intentionally does not preserve arbitrary paths, query strings, or fragments when switching languages. Test those cases when extending it. Also verify translations with native speakers and check date, number, and plural behavior for each supported region. To clean up the standalone demo, stop its server and remove the `next-i18n-demo` directory when it is no longer needed.

---

## 🏁 Conclusion

The example builds two locale-prefixed pages with server-rendered dictionaries, localized document metadata, and reproducible export checks. Language negotiation and translated nested routes need additional host and application logic; the static pages themselves do not provide either.
