---
title: Next.js Parallel and Intercepting Routes for Shareable Modals
publishedDate: '2026-09-23'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: >-
  Build a photo detail route that opens as a modal during gallery navigation,
  works as a full page on direct visits, and closes cleanly with route state.
thumbnail: /images/nextjs-parallel-intercepting-routes-modal-thumbnail.webp
topics:
  - id: nextjs
    name: Next.js
    color: red
---

A modal tied only to local component state has no shareable URL and disappears on refresh. This tutorial combines a parallel route slot with an intercepting route so the same photo URL can appear over a gallery or as a standalone page.

## 🌟 How the Route Pair Works

The `@modal` folder creates a named slot in the parent layout, and `(.)photos` intercepts a sibling route during a soft navigation. Clicking a photo link keeps the gallery visible behind the modal; opening or refreshing that URL directly renders the full photo page. This pattern requires a Next.js server runtime: Intercepting Routes are not supported by `output: 'export'`. See the [Parallel Routes guide](https://nextjs.org/docs/app/api-reference/file-conventions/parallel-routes), [Intercepting Routes guide](https://nextjs.org/docs/app/api-reference/file-conventions/intercepting-routes), and [static export limitations](https://nextjs.org/docs/app/guides/static-exports).

## 📋 Prerequisites

- Node.js and a Next.js 16 App Router project deployed with a server runtime.
- Basic TypeScript, React, and dynamic route familiarity.
- A small local photo catalog and images stored under `public/gallery/`.

The route uses local data so routing behavior can be tested without a database or external API.

## 🛠️ Step 1: Create the Route Tree

Add these files beneath `app/`. The `@modal` slot does not become part of a URL, and `(.)photos` matches the `photos` segment at the same route level.

```text
app/
├── layout.tsx
├── lib/
│   └── photos.ts
├── ui/
│   ├── photo-detail.tsx
│   ├── photo-modal.tsx
│   └── photo-modal.module.css
├── photos/
│   ├── page.tsx
│   └── [id]/
│       └── page.tsx
└── @modal/
    ├── default.tsx
    ├── page.tsx
    ├── [...catchAll]/
    │   └── page.tsx
    └── (.)photos/
        └── [id]/
            └── page.tsx
```

Use the same photo detail component from both route pages. Keeping the modal shell separate from the detail content lets the content remain a Server Component.

## 🛠️ Step 2: Add a Small Photo Catalog and Gallery

Create a trusted local catalog and resolve route IDs against it. An unknown ID returns `undefined` so each page can use Next.js `notFound()` rather than constructing a file path from user input.

```typescript filename="photos.ts"
export type Photo = {
  id: string;
  title: string;
  description: string;
  imageUrl: string;
};

export const photos: Photo[] = [
  {
    id: 'lake',
    title: 'Morning at the lake',
    description: 'Mist lifting above a quiet mountain lake.',
    imageUrl: '/gallery/lake.jpg',
  },
  {
    id: 'forest',
    title: 'Forest path',
    description: 'A trail crossing a green woodland.',
    imageUrl: '/gallery/forest.jpg',
  },
];

export function getPhoto(id: string): Photo | undefined {
  return photos.find(photo => photo.id === id);
}
```

Render the catalog as ordinary Next.js links. A soft navigation from this page can be intercepted; copying the URL or refreshing it will use the full route instead.

```tsx filename="page.tsx"
import Image from 'next/image';
import Link from 'next/link';
import { photos } from '../lib/photos';

export default function PhotosPage() {
  return (
    <main>
      <h1>Photo gallery</h1>
      <ul>
        {photos.map(photo => (
          <li key={photo.id}>
            <Link href={'/photos/' + photo.id}>
              <Image src={photo.imageUrl} alt={photo.title} width={600} height={400} />
              <span>{photo.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
```

Place matching files at `public/gallery/lake.jpg` and `public/gallery/forest.jpg`. The links still point to the canonical URLs, such as `/photos/lake`, regardless of whether the destination is shown in a modal.

## 🛠️ Step 3: Build the Full-Page Detail Route

Create a reusable server-rendered detail component. It accepts an already-resolved photo and uses the same markup for a direct visit and an intercepted navigation.

```tsx filename="photo-detail.tsx"
import Image from 'next/image';
import type { Photo } from '../lib/photos';

export function PhotoDetail({ photo }: { photo: Photo }) {
  return (
    <article>
      <h1 id="photo-title">{photo.title}</h1>
      <Image src={photo.imageUrl} alt={photo.title} width={1200} height={800} />
      <p>{photo.description}</p>
    </article>
  );
}
```

The ordinary dynamic page is the fallback for hard navigation. In Next.js 16, route parameters are asynchronous, so await `params` before looking up the photo.

```tsx filename="page.tsx"
import { notFound } from 'next/navigation';
import { getPhoto } from '../../lib/photos';
import { PhotoDetail } from '../../ui/photo-detail';

export default async function PhotoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const photo = getPhoto(id);
  if (!photo) notFound();

  return <PhotoDetail photo={photo} />;
}
```

On a direct request to `/photos/lake`, the visitor should receive the full photo page without the gallery behind it.

## 🛠️ Step 4: Add the Modal Slot and Interception

Pass the named slot into the root layout and provide a fallback for an unmatched slot on a hard load. The catch-all page returns `null` on client navigation away from the photo so the previously active modal does not remain visible.

```tsx filename="layout.tsx"
import type { ReactNode } from 'react';

export default function RootLayout({ children, modal }: { children: ReactNode; modal: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        {modal}
      </body>
    </html>
  );
}
```

The slot's default and matching pages are intentionally small. Put the first snippet at `app/@modal/default.tsx`; use the second at both `app/@modal/page.tsx` and `app/@modal/[...catchAll]/page.tsx`. The separate root page is necessary because `[...catchAll]` does not match `/`.

```tsx filename="default.tsx"
export default function DefaultModalSlot() {
  return null;
}
```

```tsx filename="page.tsx"
export default function ClearModalSlot() {
  return null;
}
```

The intercepted page resolves the same catalog record, then wraps its server-rendered content in a Client Component modal.

```tsx filename="page.tsx"
import { notFound } from 'next/navigation';
import { getPhoto } from '../../../lib/photos';
import { PhotoModal } from '../../../ui/photo-modal';
import { PhotoDetail } from '../../../ui/photo-detail';

export default async function InterceptedPhotoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const photo = getPhoto(id);
  if (!photo) notFound();

  return (
    <PhotoModal>
      <PhotoDetail photo={photo} />
    </PhotoModal>
  );
}
```

Style the overlay so it covers the gallery while preserving a scrollable detail panel on short screens.

```text filename="photo-modal.module.css"
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: grid;
  place-items: center;
  padding: 1rem;
  background: rgb(0 0 0 / 72%);
}

.dialog {
  position: relative;
  width: min(48rem, 100%);
  max-height: calc(100vh - 2rem);
  overflow: auto;
  padding: 1.5rem;
  border-radius: 8px;
  background: white;
}

.close {
  position: sticky;
  top: 0;
  display: block;
  margin-left: auto;
}
```

The client wrapper can use a normal link to close the overlay. Browser back and forward also follow the photo URL because opening it was a navigation, not only a local state change.

```tsx filename="photo-modal.tsx"
'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './photo-modal.module.css';

export function PhotoModal({ children }: { children: ReactNode }) {
  return (
    <div className={styles.backdrop}>
      <section className={styles.dialog} role="dialog" aria-labelledby="photo-title">
        <Link className={styles.close} href="/photos">
          Close photo
        </Link>
        {children}
      </section>
    </div>
  );
}
```

:::warning
This is a routing demonstration, not an accessible modal: keyboard focus can still reach the background. It intentionally omits `aria-modal="true"` because the background is not inert. Before using it as a modal, use an accessible dialog implementation that makes the background inert, moves and traps focus, restores focus after close, and supports Escape.
:::

## 🧪 Step 5: Check Soft and Direct Navigation

Run the application with a Node.js server deployment and test these paths:

- From `/photos`, select a photo. The URL should change to `/photos/lake` while the gallery remains behind the dialog.
- Use browser Back. The dialog should close and the gallery should remain.
- Use browser Forward. The photo dialog should reopen.
- Open `/photos/lake` in a new tab or refresh it. The full detail page should render without an overlay.
- Select “Close photo”. The `/photos` catch-all slot should clear the overlay. If your app adds a link to `/`, its slot page should clear it too.

If this project uses `output: 'export'`, do not enable this pattern there: Next.js lists Intercepting Routes among the unsupported static-export features. Use a server deployment for the tutorial, or implement a client-side dialog that does not depend on route interception.

---

## 🏁 Conclusion

The photo URL now serves two useful presentations: a contextual modal during gallery navigation and a full page for direct visits. Before production, add focus management and keyboard tests, verify missing-photo behavior, and deploy to a Next.js runtime because static export cannot execute Intercepting Routes.
