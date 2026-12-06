---
title: 'Next.js Static Export Dağıtımı'
publishedDate: '2026-12-03'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-04'
summary: 'Next.js 16.4.5 statik çıktısını önceden üretilen dynamic route’lar, doğru alt yol asset URL’leri, tutarlı trailing slash çıktısı ve dağıtım kontrolleriyle yayınlayın.'
thumbnail: '/images/nextjs-static-export-production-deployment-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: configuration
    name: Yapılandırma
    color: cyan
  - id: performance
    name: Performans
    color: purple
---

Statik export yalnızca bir build seçeneği değildir; dağıtımdan sonra nelerin çalışabileceğini de değiştirir. Bu rehberde küçük bir App Router sitesi kuracak, tüm dinamik route’ları önceden üretecek ve statik host’un sunacağı dosya ve URL’leri doğrulayacağız.

## 🌟 Üretime ne gider?

`output: 'export'` ayarıyla `next build`, route’ları HTML’e dönüştürür ve tarayıcının ihtiyaç duyduğu JavaScript, CSS ve diğer asset’leri üretir. Sonuç statik dosya sunabilen bir hostta çalışır; ancak dağıtımdan sonra bilinmeyen bir route’u çözümleyecek, istek cookie’si okuyacak veya server action çalıştıracak bir Next.js sunucusu yoktur. Desteklenen build-time modelini ve sınırlarını [static export kılavuzu](https://nextjs.org/docs/app/guides/static-exports) açıklar.

Build’i sunucu tarafındaki işlerin yapıldığı an olarak düşünün. İstek sırasında bulunması gereken route, sayfa verisi ve metadata, export yüklenmeden önce bilinmeli ve üretilmelidir.

## 📋 Gereksinimler

- Next.js 16.4.5 App Router projesi ve projenin paket yöneticisi.
- HTML, JavaScript, CSS ve görsel dosyalarını sunabilen bir statik host veya object storage website endpoint’i.
- Doğrudan açılması gereken tüm route’lar için build sırasında kullanılabilir bir veri kaynağı.
- Dağıtım yolu kararı: `https://example.com/` gibi alan adı kökü ya da `https://example.com/docs/` gibi bir alt yol.

Kod örneklerinde build’in dış bir API’ye bağlı kalmaması ve tekrarlanabilir olması için yerel bir yazı listesi kullanılıyor.

## 🛠️ Adım 1: İstek zamanında çalışan özellikleri export dışında tutun

Bir sayfa `next build` sırasında üretilebiliyor ve sonrasında değişmeden sunulabiliyorsa statik export için uygundur. `cookies()`, `headers()`, Proxy, Server Actions, ISR veya gelen isteğe bağlı Route Handler’lar gibi istek zamanındaki Next.js özelliklerini sağlamaz. Bir `GET` Route Handler açıkça statik olarak işaretlendiğinde dosyaya dönüştürülebilir; dağıtımdan sonra canlı isteği inceleyemez. Bir özelliğin uygun olup olmadığını belirlerken [static export’un desteklenen ve desteklenmeyen özellikleri](https://nextjs.org/docs/app/guides/static-exports#unsupported-features) son kontrolünüz olsun.

Sayfanın kullanıcıya özel veriye ihtiyacı varsa genel bir sayfa kabuğu üretip bu veriyi tarayıcının erişebildiği bir API’den alın veya uygulamayı Next.js sunucusuyla dağıtın. API kimlik bilgilerini ve diğer sırları istemci koduna ya da `NEXT_PUBLIC_*` değişkenlerine koymayın; bu değerler tarayıcı paketine eklenir.

## 🛠️ Adım 2: Her dynamic route’u build sırasında üretin

`src/app/posts/[slug]/page.tsx` route’u için export’ta bulunması gereken her slug adına bir nesne döndürün. Aşağıdaki basit yerel veri kaynağını `src/lib/posts.ts` olarak kaydedin; üretim projesi bunu build sırasında doğrulanmış içerik yükleyen bir kaynakla değiştirebilir.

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

Aşağıdaki route, Next.js 16’nın promise tabanlı `params` türünü kullanır ve yalnızca bilinen yolları döndürür. `dynamicParams = false` sözleşmeyi açık hale getirir: üretilen listede olmayan slug, export’un sonradan oluşturabileceği bir route değildir. Ayrıntılar için [generateStaticParams](https://nextjs.org/docs/app/api-reference/functions/generate-static-params) ve [`dynamicParams` route-segment ayarına](https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config#dynamicparams) bakın.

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

`next build` sırasında Next.js, `generateStaticParams()` işlevini çağırır ve dönen her slug için bir HTML sayfası üretir. Route verisi uzaktaki bir servisten geliyorsa build job’ının bu servise erişebildiğinden emin olun; eksik veya geçersiz kayıtta build başarısız olsun. Tarayıcıdan yapılacak bir istek, hiç export edilmemiş sayfayı sonradan üretemez.

## 🛠️ Adım 3: URL ön ekini ve çıktı biçimini ayarlayın

Build almadan önce son kullanıcı URL’sini belirleyin. `basePath` üretilen istemci paketlerine gömülür; dağıtım yolunu daha sonra değiştirmek için yeniden build gerekir. Örneğin `/docs` gibi bir prefix kullanın ve sonuna slash eklemeyin. Alt yol dağıtımlarını [resmî `basePath` başvurusu](https://nextjs.org/docs/app/api-reference/config/next-config-js/basePath) açıklar.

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

Bu örnekte, repodaki yapılandırmayla aynı şekilde `distDir: 'build'` kullanılıyor ve export `build/` dizinine yazılıyor. Bu ayar yoksa varsayılan export dizini `out/` olur. `trailingSlash: true` iken `/posts/dynamic-routes/` yolu `build/posts/dynamic-routes/index.html` dosyasıyla temsil edilir; bu yapı, dizinin `index.html` dosyasını sunan hostlarda doğal biçimde çalışır. Varsayılan `false` değerinde `build/posts/dynamic-routes.html` gibi `.html` dosyaları üretilir; temiz URL’leri bu dosyalara eşlemek host’un görevidir. İki biçim de [`trailingSlash` başvurusunda](https://nextjs.org/docs/app/api-reference/config/next-config-js/trailingSlash) açıklanır.

`/docs` dağıtımı için host, `build/` içeriğini `/docs/` URL ön ekinde yayınlamalıdır. Dosyalar export dizininin içinde kalır; `basePath` üretilen URL’leri değiştirir, host’un dizini aynı prefix altında sunması gereğini ortadan kaldırmaz.

## 🛠️ Adım 4: Link ve asset yollarını aynı prefix’e bağlayın

`next/link` ile verilen route’lara Next.js `basePath` değerini kendisi ekler. Public dosyalar farklıdır: `public/images/brand-mark.svg` dosyası sitenin public URL’sinden sunulur, bu nedenle URL’ye prefix’i ekleyin. Aynı kural `next/image` bileşenine verilen `src` için de geçerlidir. Bu örnekte varsayılan görsel optimizer’ı sunucu gerektirdiği için `images.unoptimized` kullanılıyor.

```tsx filename="BrandMark.tsx"
import Image from 'next/image';

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export function BrandMark() {
  return <Image src={basePath + '/images/brand-mark.svg'} alt="Brand" width={160} height={40} />;
}
```

`assetPrefix` ayarını yalnızca `/_next/static/*` gibi Next.js build asset’lerini bilerek bir CDN’den sunacaksanız kullanın. `basePath` yerine geçmez; uygulama route’larına veya `public/` içindeki dosyalara prefix eklemez. Ayrıntılar için [resmî `assetPrefix` başvurusuna](https://nextjs.org/docs/app/api-reference/config/next-config-js/assetPrefix) ve [public klasör başvurusuna](https://nextjs.org/docs/app/api-reference/file-conventions/public-folder) bakın.

Bu repoda `/graphql` ve `/api/*` rewrites ayarları yalnızca geliştirme ortamında eklenir. Dev server çalışırken bu istekleri proxy edebilir; ancak statik export’a dağıtım zamanında çalışacak bir rewrite kuralı yazılmaz. Üretimde tarayıcı isteklerini gerçek API origin’ine yönlendirin veya host/CDN üzerinde reverse proxy kuralı tanımlayın; API’nin CORS ayarına dağıtılmış site origin’ini de ekleyin. [Rewrites başvurusu](https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites), rewrites ayarlarının static export’ta desteklenmediğini belirtir.

## 🧪 Adım 5: Build alın ve export dosyalarını inceleyin

Aşağıdaki komutlar repoda yapılandırılmış `build/` dizinini ve POSIX shell’i varsayar. Yalnızca geliştirme sunucusuna bakmak yerine hem kök sayfanın hem de üretilen dynamic route’un dosyalarını kontrol eder.

```bash
pnpm build &&
test -f build/index.html &&
test -f build/posts/dynamic-routes/index.html &&
printf 'Static route files exist\n'
```

Beklenen sonuç: build tamamlanır, iki `test` komutu `0` durum koduyla biter ve son satır yazdırılır. Route dosyası yoksa ilgili segmentte `generateStaticParams()` bulunduğunu ve dönen veride slug’ın yer aldığını kontrol edin.

Şimdi alt yol için build alın ve HTML’deki URL referanslarını inceleyin:

```bash
NEXT_PUBLIC_BASE_PATH=/docs pnpm build
test -f build/posts/dynamic-routes/index.html
rg -o '/docs/_next/static/[^"]+' build/index.html | head -1
```

Route dosyası yine `build/posts/` altında bulunmalıdır; eşleşen tarayıcı URL’si `/docs/posts/dynamic-routes/` olur. Asset aramasının `/docs/_next/static/` ile başlaması beklenir. Sayfada `BrandMark` kullanıyorsanız üretilen görsel URL’si `/docs/images/` ile başlamalıdır. Kök dizinde çalışan basit bir statik önizleme, `/docs` mount’unu tek başına modellemez; export dizinini bu prefix’te yayınlayan bir preview host ya da yerel sunucu eşlemesi kullanın.

## ▶️ Adım 6: Önizleyin ve dağıtımı doğrulayın

Önceki adımda `/docs` için build aldınız. Alan adı kökünü önizlemeden önce boş base path ile yeniden build alın, ardından export dizinini statik sunucuyla açın. Geliştirme sunucusu bu kontrolün yerine geçmez; çünkü yalnızca yüklediğiniz dosyaların çözemeyeceği route’ları ve istek proxy’lerini çalıştırabilir.

```bash
NEXT_PUBLIC_BASE_PATH= pnpm build
pnpm dlx serve build
```

`http://localhost:3000/` adresini açın; ardından `http://localhost:3000/posts/dynamic-routes/` adresine doğrudan gidip sayfayı yenileyin. Üretilmiş sayfa ve asset’ler bir Next.js süreci olmadan yüklenmelidir. Alt yol build’ini yayına almadan önce aynı kontrolleri gerçek `/docs/` preview URL’sinde tekrarlayın; HTML, CSS, JavaScript, görseller ve API isteklerinin doğru host ve prefix’i kullandığını doğrulayın.

Dağıtımda şu noktaları da kontrol edin:

- Yalnızca client-side gezinmeyle değil, nested route’u doğrudan açın. Host ilgili `index.html` dosyasını sunmalı veya temiz URL’yi `.html` dosyasına eşlemelidir.
- Üretilen route’un ve `/_next/static/` asset’lerinin `200` döndürdüğünü doğrulayın. Eksik prefix çoğunlukla JavaScript veya CSS isteklerinde `404` üretir ve sayfayı boş bırakabilir.
- Bilinmeyen slug’ın host’un `404` sayfasını döndürdüğünü kontrol edin. Statik export’ta yeni slug eklemek yeniden build alıp dağıtım yapmayı gerektirir.
- Public build verisinde kimlik bilgisi veya özel kullanıcı kaydı bulunmadığından emin olun. Siteye erişebilen herkes statik HTML ve JavaScript’i indirebilir.
- Uygulama ayrı bir API çağırıyorsa bu isteği dağıtılmış origin üzerinden test edin. Geliştirme rewrite’ı, üretimde eksik API URL’sini veya CORS ayarını gizleyebilir.

---

## 🏁 Sonuç

Bu dağıtım modelinde her route açıktır: `generateStaticParams()` sayfaları üretir, `basePath` public konumu build sırasında sabitler ve `trailingSlash` host’un sunacağı dosya yapısını belirler. Üretime geçmeden önce nested route’u son mount yolu üzerinden doğrudan açan ve asset’lerle API çağrılarını doğrulayan bir preview kontrolü ekleyin.
