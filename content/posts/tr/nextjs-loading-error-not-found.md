---
title: 'Next.js’te Loading, Error ve Not Found Ekranları'
publishedDate: '2026-09-11'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-05'
summary: 'Next.js 16 App Router ile loading, error ve not-found durumları olan küçük bir ürün rotası kurun; gezinme, retry, reset ve bulunamayan slug’ları deneyin.'
thumbnail: '/images/nextjs-loading-error-not-found-thumbnail.webp'
readingTime: '10 min read'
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

Bir ürün rotası açılırken verisi hâlâ yükleniyor, istenen ürün bulunamıyor veya render işlemi hata veriyor olabilir. App Router bu durumların her biri için ayrı dosya kuralları sunar; böylece fallback, ait olduğu rotanın yanında kalır.

## 🌟 Neler Oluşturacağız

Bu tutorial’da `/products/[slug]` adresinde küçük bir ürün rotası kuracağız. Veri gecikmesi sırasında loading arayüzü gösterilecek, bulunmayan slug için rotaya özel not-found sayfası açılacak ve kasıtlı olarak hata veren bir demo rotası error boundary’yi çalıştıracak.

| Dosya           | Sorumluluk                                                             |
| --------------- | ---------------------------------------------------------------------- |
| `loading.tsx`   | Segmentin sayfası veya alt bileşenleri yüklenirken Suspense fallback’i |
| `not-found.tsx` | Segmentte `notFound()` çağrıldığında seçilen arayüz                    |
| `error.tsx`     | Retry ve reset eylemleri sunan client-side error boundary              |
| `page.tsx`      | Route parametresini okur, ürünü yükler ve sonucu seçer                 |

Örnekler Next.js 16.4.5’i ve App Router’ı hedefliyor. Next.js sunucusunda çalışırlar; `loading.tsx` dosyasının stream edilen fallback davranışı static export’ta desteklenmez.

## 📋 Gereksinimler

- Next.js 16’nın desteklediği bir Node.js sürümü ve kurulu pnpm.
- React bileşenleri, TypeScript ve terminal kullanımı hakkında temel bilgi.
- Next.js sunucusunu çalıştırabileceğiniz yerel bir geliştirme ortamı. Yalnızca statik dosya sunan bir host bu örnekteki route fallback’ini stream edemez.

Veritabanı veya harici API gerekmiyor. Örnekteki kısa bekleme, loading durumunu daha rahat görmenizi sağlar.

## 🛠️ Adım 1: App Router Projesi Oluşturun

Aşağıda kullanılan TypeScript, App Router, `src/` dizini ve `@/*` import alias'ı ile bir proje oluşturun. Komut başka başlangıç seçenekleri de sorabilir; stil tercihleri route dosyalarını etkilemez. Ardından rehberdeki framework sürümünü yükleyin.

```bash
pnpm create next-app@16.4.5 nextjs-route-states --ts --app --src-dir --import-alias '@/*'
cd nextjs-route-states
pnpm add next@16.4.5
pnpm list next
```

Beklenen: proje oluşturulur ve `pnpm list next` çıktısında `next 16.4.5` görünür. Oluşturulan `src/app/layout.tsx` dosyasını koruyun; aşağıdaki dosyaları onun altına ekleyeceğiz.

Route yapısını şu şekilde oluşturun:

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

Root seviyedeki `not-found.tsx`, uygulamanın genel fallback’idir. Dynamic route yanındaki dosya ise bulunamayan ürünler için daha açıklayıcı bir metin gösterir.

## 🛠️ Adım 2: Küçük Bir Ürün Kataloğu Ekleyin

Loading durumunu görünür kılmak için katalog kısa süre bekler. `error-demo` koşulu yalnızca tutorial’da hatayı bilerek üretmek içindir; gerçek uygulamada veri katmanındaki gerçek hataların boundary’ye ulaşmasına izin verin.

```typescript filename="products.ts"
export type Product = {
  slug: string;
  name: string;
  description: string;
};

const products: Product[] = [
  {
    slug: 'starter-kit',
    name: 'Başlangıç Seti',
    description: 'İlk projeniz için temel araçlar.',
  },
  {
    slug: 'field-notes',
    name: 'Saha Notları',
    description: 'Fikirler ve planlar için bir not defteri.',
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

Bu kodu `src/lib/products.ts` dosyasına kaydedin. Ardından geçerli bir ürün, bulunmayan bir ürün ve kasıtlı hata rotasına bağlantı ekleyin. Böylece adresi elle değiştirmeden her durumu deneyebilirsiniz.

```tsx filename="page.tsx"
import Link from 'next/link';

export default function HomePage() {
  return (
    <main>
      <h1>Ürün rotası demosu</h1>
      <ul>
        <li>
          <Link href="/products/starter-kit">Bir ürünü aç</Link>
        </li>
        <li>
          <Link href="/products/unknown-item">Bulunmayan ürünü aç</Link>
        </li>
        <li>
          <Link href="/products/error-demo">Hata demosunu çalıştır</Link>
        </li>
      </ul>
    </main>
  );
}
```

Bu dosyayı `src/app/page.tsx` olarak kaydedin. `Link` bileşeni rotalar arasında gezinir; URL’deki slug değerlerini dynamic page’e aktarır.

## 🛠️ Adım 3: Slug’ı Çözümleyip Eksik Veriyi Yönetin

Next.js 16’da dynamic page, `params` değerini promise olarak alır. `slug` değerine erişmeden önce bu promise’i bekleyin. Ürün bulunamazsa render akışı içinde `notFound()` çağırın. Next.js segmentin render’ını durdurup en yakın `not-found.tsx` dosyasını seçer.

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

Bu dosyayı `src/app/products/[slug]/page.tsx` konumuna koyun. `notFound()` dönüş tipi `never` olduğu için TypeScript, kontrolden sonra `product` değerinin bulunduğunu bilir. Next.js ayrıca robots için `noindex` yönergesi ekler. Yanıt stream edilmeye başladıysa HTTP durumu `200` kalabilir; ekranda not-found arayüzü yine gösterilir. Yalnızca durum koduna değil, ekrana da bakın.

## 🛠️ Adım 4: Loading ve Not-Found Ekranlarını Ekleyin

`loading.tsx`, aynı segmentteki sayfa ve alt bileşenler için Suspense fallback’i sağlar. Aynı klasördeki `layout.tsx` dosyasını sarmaz. Fallback’i hafif ve erişilebilir tutun; böylece yardımcı teknolojiler yüklenme durumunu duyurabilir.

```tsx filename="loading.tsx"
export default function Loading() {
  return (
    <main aria-busy="true" aria-live="polite">
      <p role="status">Ürün yükleniyor…</p>
    </main>
  );
}
```

Bu dosyayı dynamic page’in yanına kaydedin. Route seviyesindeki `not-found.tsx` bulunmayan ürünü karşılar; root sürümü route ağacında hiç eşleşmeyen URL’ler için de kullanışlıdır.

```tsx filename="not-found.tsx"
import Link from 'next/link';

export default function ProductNotFound() {
  return (
    <main>
      <h1>Ürün bulunamadı</h1>
      <p>Ürün adresini kontrol edin veya başlangıç sayfasına dönün.</p>
      <Link href="/">Ürünlere dön</Link>
    </main>
  );
}
```

Bu dosyayı `[slug]/page.tsx` ile aynı klasöre koyun. Uygulama geneli fallback için `src/app/not-found.tsx` konumunda ayrı bir bileşen oluşturun. Bu bileşen kendi içinden `notFound()` çağırmaz.

```tsx filename="not-found.tsx"
import Link from 'next/link';

export default function NotFound() {
  return (
    <main>
      <h1>Sayfa bulunamadı</h1>
      <p>Adres yanlış olabilir veya sayfa taşınmış olabilir.</p>
      <Link href="/">Ana sayfaya dön</Link>
    </main>
  );
}
```

Bu sürümü `src/app/not-found.tsx` olarak kaydedin. Route seviyesindeki dosya `src/app/products/[slug]/not-found.tsx` konumunda kalır; böylece bulunmayan ürün için daha açıklayıcı metin gösterilir.

## 🛠️ Adım 5: Client Error Boundary Ekleyin

`error.tsx`, butonların event handler kullanması nedeniyle Client Component olmalıdır. Dosya fırlatılan değeri, `retry()` ve `reset()` fonksiyonlarını alır. Geçici sunucu/veri hatalarında `retry()` tercih edilir; segmenti yeniden getirip render etmeyi dener. `reset()` boundary durumunu temizleyerek alt bileşenleri yeniden render eder ama veriyi tekrar çekmez. Hata sürüyorsa fallback hemen yeniden görünebilir.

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
      <h1>Bu ürün yüklenemedi.</h1>
      <p>İsteği yeniden deneyin. Sorun sürerse destek ekibine başvurun.</p>
      {error.digest && <p>Başvuru kodu: {error.digest}</p>}
      <button onClick={retry}>Yeniden dene</button>
      <button onClick={reset}>Hata durumunu temizle</button>
    </main>
  );
}
```

Dosyayı `[slug]/page.tsx` ile aynı yere koyun. `error.message` değerini ziyaretçilere göstermeyin: production sunucu hataları bilerek temizlenir ve iç ayrıntılar hassas olabilir. Tanı kayıtlarını özel izleme sistemine gönderin. Bu boundary route’un page ve alt bileşenlerini kapsar; aynı segmentte kendisinin üzerinde bulunan layout veya template hatalarını kapsamaz. Root layout hataları için `global-error.tsx` kullanılır; bu dosyanın kendi `<html>` ve `<body>` etiketlerini döndürmesi gerekir.

## 🧪 Adım 6: Her Durumu Doğrulayın

Sunucuyu proje klasöründen başlatın:

```bash
pnpm dev
```

Beklenen: Next.js hazır olduğunu bildirir ve genellikle `http://localhost:3000` adresini yazar. Tarayıcıda şu adresleri açın:

| URL                      | Beklenen sonuç                                                                   |
| ------------------------ | -------------------------------------------------------------------------------- |
| `/products/starter-kit`  | Loading mesajı kısa süre görünebilir, ardından ürün yüklenir.                    |
| `/products/unknown-item` | Segment seviyesindeki “Ürün bulunamadı” ekranı açılır.                           |
| `/products/error-demo`   | Yeniden deneme ve hata durumunu temizleme düğmeleri olan error boundary görünür. |
| `/var-olmayan-bir-rota`  | Root seviyesindeki uygulama geneli not-found ekranı görünür.                     |

Kasıtlı hata her denemede tekrar oluşur; bu nedenle iki düğme de aynı hata ekranına dönebilir. Bu beklenen davranıştır: `reset()` veri isteğini yeniden denemez. Gerçek bir rotada geçici fetch hatasından sonra `retry()` kullanın; sürekli hata veren bir sayfadan çıkmak için de ayrı bir bağlantı sunun.

Production build’i de alabilirsiniz:

```bash
pnpm build
```

Beklenen: build, TypeScript veya route dosyası kuralı hatası olmadan tamamlanır. Production dağıtımında aynı rotaları çalışan Next.js sunucusunda da doğrulayın. Projenizde `output: 'export'` varsa, istek sırasında `loading.tsx` dosyasının stream edilmesini beklemeyin: Next.js bu kuralı static export için desteklenmeyenler arasında listeler. Statik host’un bu fallback’i stream edeceği bir sunucu isteği yoktur.

Sürümle eşleşen ayrıntılar için resmi [loading.js](https://nextjs.org/docs/app/api-reference/file-conventions/loading), [error.js](https://nextjs.org/docs/app/api-reference/file-conventions/error), [not-found.js](https://nextjs.org/docs/app/api-reference/file-conventions/not-found) ve [`notFound()`](https://nextjs.org/docs/app/api-reference/functions/not-found) belgelerine bakın.

---

## 🏁 Sonuç

App Router, route durumlarını korudukları sayfanın yanında tutar: `loading.tsx` bekleyen işleri gösterir, `notFound()` en yakın `not-found.tsx` ekranını seçer, client `error.tsx` ise kontrollü bir toparlanma yolu sunar. Sunucu verisi hatalarında genellikle `retry()` uygundur; yalnızca boundary durumunu temizlemek yeterliyse `reset()` kullanılabilir.

Production öncesinde kasıtlı hata koşulunu gerçek veri erişimiyle değiştirin, temizlenmiş tanı kayıtlarını özel olarak saklayın ve dağıtım ortamınızın loading arayüzünün ihtiyaç duyduğu streaming davranışını desteklediğini doğrulayın.
