---
title: 'Next.js App Router ile Blog Oluşturma'
publishedDate: '2026-08-25'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-04'
summary: 'Next.js 16.4.5 App Router ile küçük bir blog kurun; layout, route group, dynamic params, yüklenme arayüzü ve hata sınırlarının çalışan örnekte nasıl birleştiğini öğrenin.'
thumbnail: '/images/nextjs-app-router-layouts-dynamic-routes-thumbnail.webp'
readingTime: '13 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: react
    name: React
    color: cyan
  - id: beginner-guide
    name: Başlangıç Rehberi
    color: pink
---

App Router’da klasörler ve belirli özel dosyalar birlikte route ağacını oluşturur. Bu tutorial’da küçük bir blog listesi ve makale sayfası kurarak ortak layout’ların, route group’ların, dynamic param’ların ve route seviyesindeki geri dönüş arayüzlerinin Next.js 16.4.5’te nasıl çalıştığını göreceksiniz.

## 🌟 Neler Oluşturacağız

Sonuçta ortak bir site kabuğu, `/blog` listesi ve her makale için bir detay sayfası olacak. `(site)` klasörü herkese açık sayfaları URL’ye yeni bir segment eklemeden düzenler; `[slug]` ise makalenin kimliğini yakalar.

| Dosya                                 | URL veya sorumluluk                                        |
| ------------------------------------- | ---------------------------------------------------------- |
| `src/app/layout.tsx`                  | `<html>` ve `<body>` içeren zorunlu root layout            |
| `src/app/(site)/layout.tsx`           | Site bölümünün ortak navigasyonu                           |
| `src/app/(site)/page.tsx`             | `/` ana sayfası                                            |
| `src/app/(site)/blog/page.tsx`        | `/blog` makale listesi                                     |
| `src/app/(site)/blog/[slug]/page.tsx` | `/blog/:slug` makale detayı                                |
| `loading.tsx` ve `error.tsx`          | Makale segmentinin yüklenme ve beklenmeyen hata arayüzleri |

Temel kural basit: klasörler URL segmentlerini, `page.tsx` ve `layout.tsx` gibi dosyalar ise o segmentlerde gösterilecek arayüzü tanımlar. Klasör tek başına herkese açık bir sayfa oluşturmaz.

## 📋 Gereksinimler

- Kurulu Next.js sürümüyle uyumlu Node.js ve pnpm.
- Temel TypeScript ve React bilgisi.
- Terminal ve metin düzenleyici.

Örnek, route davranışlarını veritabanı veya API kimlik bilgileri olmadan deneyebilmeniz için bellekte tutulan yerel veriyi kullanır.

## 🛠️ Adım 1: Projeyi Oluşturun ve Route Ağacını Planlayın

Resmi App Router başlangıç aracını kullanın, ardından örneklerde kullanılan Next.js sürümüne sabitleyin. Seçenekler TypeScript, App Router, `src/` dizini ve `@/*` alias'ını belirler. Bu örnek route-segment yapılandırması kullandığından Cache Components kapatılır; stil tercihleri route ağacını değiştirmez.

```bash
pnpm create next-app@16.4.5 app-router-guide --ts --app --src-dir --import-alias '@/*' --no-cache-components
cd app-router-guide
pnpm add next@16.4.5
```

Aşağıdaki dosyaları oluşturun veya bu düzene getirin. `src/app/(site)/page.tsx` dosyasını eklerken şablondaki `src/app/page.tsx` dosyasını taşıyın veya kaldırın: ikisi de `/` adresine karşılık geldiği için birlikte bırakılmaları route çakışmasına yol açar. Route group adı bilerek parantez içindedir; dynamic klasör adı ise köşeli parantez kullanır.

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

`(site)` bir route group’tur: dosyaları düzenlemeye ve layout bağlamaya yarar ama URL’de görünmez. Bu nedenle `(site)/blog/page.tsx`, `/(site)/blog` değil `/blog` adresine karşılık gelir. Farklı gruplarda aynı URL yolunu tanımlamayın; iki tanım aynı route için çakışır.

## 🛠️ Adım 2: Root ve Bölüm Layout’larını Ekleyin

Her App Router ağacında root layout bulunmalıdır. Belge etiketleri root layout’a aittir; iç içe layout’lar yalnızca kendi klasörlerinin altındaki sayfaları sarar ve `children` içeriğini doğru yerde göstermelidir.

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

Bu root dosyayı `src/app/layout.tsx` konumuna koyun. Alttaki site layout’u ana sayfaya, listeye ve tüm makale rotalarına navigasyon ekler; aynı işaretlemeyi her sayfada tekrarlamaz.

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

İkinci dosyayı `src/app/(site)/layout.tsx` olarak kaydedin. Bileşim `RootLayout → SiteLayout → page` şeklindedir; root layout iç içe layout’ta tekrarlanmaz. Route group’lar birden fazla root layout’a da izin verir, ancak farklı root layout’ları kullanan sayfalar arasında gezinmek tam sayfa yüklemesi yapar. Bu örnekte tek root layout daha basit.

## 🛠️ Adım 3: Küçük ve Güvenilir Bir Makale Kataloğu Ekleyin

Route verisini URL parametresinden dosya yolu türeterek değil, ayrı bir modülde tutun. Aşağıdaki tam slug eşleşmesi yalnızca katalogdaki kayıtları kabul eder; bilinmeyen değerler için sayfanın not-found akışını kullanmasını sağlar.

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

Ana sayfa aynı katalogdaki yazılara bağlantı verebilir. `Link`, dahili rotalarda client-side gezinme sağlar ve tarayıcı için normal bir bağlantı hedefi de üretir.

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

Dosyayı `src/app/(site)/page.tsx` konumuna kaydedin. Açık `key`, React’in liste öğelerini kararlı biçimde eşleştirmesini sağlar.

## 🛠️ Adım 4: Listeyi ve Dynamic Makale Sayfasını Oluşturun

İç içe `blog/page.tsx`, `/blog` rotasını oluşturur; `[slug]/page.tsx` ise makale adreslerini karşılar. Next.js 16.4.5’te `params` asenkron olduğundan `slug` değerini okumadan önce await etmeniz gerekir.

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

Ardından dynamic sayfayı ekleyin. `generateStaticParams`, build sırasında hangi makale slug’larının önceden üretileceğini bildirir; `dynamicParams = false` bilinmeyen slug’larda istek anında üretim yapmak yerine not-found sonucu verir.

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

Bu küçük katalogda üretim listesi ve içerik araması aynı bellek içi kaynağı okur; böylece slug listeleri birbirinden kopmaz. İçerik CMS’e taşınırsa her ikisinde de aynı güvenilir kaynağı kullanın ve veriyi göstermeden önce dönen yapıyı doğrulayın.

## 🛠️ Adım 5: Loading, Not-Found ve Error Arayüzlerini Ekleyin

Bu dosya kuralları bulundukları klasöre göre kapsam kazanır. `loading.tsx`, segmentin sayfası ve alt bileşenleri için Suspense fallback’i sağlar; aynı klasördeki layout’u sarmaz. Asenkron iş bekleyen bir sayfa olduğunda daha görünür olur, bu nedenle bellekteki örnek fallback’i fark edemeyeceğiniz kadar hızlı bitebilir.

```tsx filename="loading.tsx"
export default function Loading() {
  return <p role="status">Loading article…</p>;
}
```

Arama başarısız olduğunda `notFound()` çağırın. Root seviyesindeki `not-found.tsx` uygulamanın genel fallback’ini tanımlar; belirli bir bölümün farklı bir metne ihtiyacı varsa bu dosya daha alt klasöre eklenebilir.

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

Beklenmeyen render hatalarını `error.tsx` karşılar. Error boundary bir Client Component olmalı; atılan değerle birlikte `retry()` fonksiyonunu alır. Sunucu tarafındaki ham hata ayrıntılarını okuyucuya göstermeyin.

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

Dosyayı `[slug]/page.tsx` ile aynı klasöre koyun. Bu sınır segmentin sayfasındaki ve altındaki hataları yakalar; aynı segmentteki veya üst klasörlerdeki layout hatalarını yakalamaz. Root layout hataları için `global-error.tsx` kullanın; ham sunucu ayrıntılarını sayfada göstermeden, temizlenmiş tanılamaları özel izleme sistemine gönderin.

## 🧪 Adım 6: Rotaları Çalıştırıp Doğrulayın

Geliştirme sunucusunu başlatıp makale listesini açın. İlk iki istek başarılı olmalı; bilinmeyen slug not-found davranışını göstermelidir.

```bash
pnpm dev
```

Beklenen: terminal yerel bir adres, genellikle `http://localhost:3000` yazdırır. Başka bir terminalde rotaları kontrol edin:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/blog
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/blog/app-router-basics
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:3000/blog/unknown-slug
```

Beklenen durum kodları sırasıyla `200`, `200` ve `404` olmalıdır. Ardından production build alın:

```bash
pnpm build
```

Build başarıyla tamamlanmalı ve ana sayfa, liste ile üretilen makale rotalarını göstermelidir. Kataloğa yeni kayıt eklediğinizde hem liste hem `generateStaticParams` aynı kaynaktan güncellenir.

## 🛠️ Adım 7: Runtime veya Statik Hosting Kararını Bilinçli Verin

Node.js dağıtımında `dynamicParams` açıksa Next.js dynamic rotaları istek anında render edebilir. Bu örnek ise `generateStaticParams` kullanır ve listede olmayan parametreleri kapatır; build sırasında tüm slug’lar biliniyorsa bu yapı statik export’a da uygundur.

`output: 'export'` kullanıyorsanız `generateStaticParams` kalsın ve bu segmenti `dynamicParams = true` yapmayın: statik sunucu deploy sonrasında listede olmayan bir route’u sunucu tarafında üretemez. Hosting tarafında 404 yanıtını da yapılandırın. `loading.tsx`, Next.js runtime’ında bekleyen route işleri için yararlıdır; statik dosya sunucusu yeni istek için sunucu fallback’i stream edemez.

Slug aramasını bilinen kayıtlarla sınırlı tutun. Kullanıcı girdisini dosya yolu veya dinamik import ifadesine doğrudan eklemeyin; içerik veritabanına ya da CMS’e taşındığında kimliği doğrulayın ve özel içeriği döndürmeden önce yetki kontrolü yapın.

Sürüm ayrıntıları için resmi [project structure](https://nextjs.org/docs/app/getting-started/project-structure), [layouts and pages](https://nextjs.org/docs/app/getting-started/layouts-and-pages), [route groups](https://nextjs.org/docs/app/api-reference/file-conventions/route-groups), [dynamic segments](https://nextjs.org/docs/app/api-reference/file-conventions/dynamic-routes), [`generateStaticParams`](https://nextjs.org/docs/app/api-reference/functions/generate-static-params), [`loading.tsx`](https://nextjs.org/docs/app/api-reference/file-conventions/loading), [`error.tsx`](https://nextjs.org/docs/app/api-reference/file-conventions/error) ve [static exports](https://nextjs.org/docs/app/guides/static-exports) kılavuzlarına bakın.

---

## 🏁 Sonuç

App Router’da klasörler URL segmentlerini, özel dosyalar da bu segmentlerin arayüzünü oluşturur: layout’lar ortak kabukları birleştirir, route group’lar URL’yi değiştirmeden dosyaları düzenler, dynamic segment’ler ise güvenilir içerik kimliklerinden sayfa üretir. Loading, not-found ve error kuralları her rotanın durumlarını ilgili kodun yanında tutar.

Production’a geçmeden önce örnek kataloğu doğrulanan bir içerik kaynağıyla değiştirin, sunucu hataları için izleme ekleyin ve bilinmeyen slug’ların istek anında mı üretileceğine yoksa statik dağıtımda reddedileceğine mi karar verin.
