---
title: 'Statik Next.js Sitelerinde SEO'
publishedDate: '2026-09-07'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-05'
summary: 'Sayfaya özel metadata ve sosyal paylaşım önizlemeleri oluşturun; statik Next.js çıktısıyla uyumlu sitemap ve robots.txt üretin.'
thumbnail: '/images/nextjs-seo-metadata-sitemap-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: documentation
    name: Dokümantasyon
    color: brown
  - id: beginner-guide
    name: Başlangıç Rehberi
    color: pink
---

Arama motorlarının ve sosyal platformların bir sayfayı doğru sunabilmesi için önce o sayfayı tanımlayan bilgilere ihtiyacı vardır. Bu rehberde Next.js App Router projesinde sayfa metadata’sı, canonical URL, Open Graph önizlemesi, sitemap ve tarayıcı kurallarını ayarlayacağız. Örnekler build sırasında üretilecek şekilde tasarlandığından statik export ile de çalışır.

## 🌟 Genel Bakış

SEO tek bir ayardan ibaret değildir. Sayfa başlığı ve açıklaması içeriği tanımlar; canonical metadata tercih edilen URL’yi bildirir; Open Graph alanları bağlantı önizlemelerini düzenler; sitemap ise tarayıcıların keşfedebileceği public URL’leri listeler. `robots.txt` tarama tercihlerini iletir, ancak erişim kontrolü sağlamaz. Bu dosyaların hiçbiri bir sayfanın dizine ekleneceğini veya daha üst sırada gösterileceğini garanti etmez. Yararlı içerik, çalışan URL’ler, site içi bağlantılar ve tarayıcı erişimi de önemlidir. Google, sitemap’in sınırlarını [sitemap genel bakışında](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview), tarayıcı erişiminin rolünü ise [teknik gereksinimlerinde](https://developers.google.com/search/docs/essentials/technical) açıklar.

Next.js, tür güvenli bir Metadata API ve App Router dosya kuralları sunar. Sayfa metadata’sıyla sitemap girdilerinin aynı route’larla eşleşmesi için küçük bir rehber kaynağı kullanacağız, ardından crawler dosyalarını build sırasında üreteceğiz. Böylece public URL listesi açık kalır ve statik host’un çalıştıramayacağı istek zamanı kodlarına ihtiyaç duyulmaz. Desteklenen API’ler için [Next.js metadata rehberine](https://nextjs.org/docs/app/getting-started/metadata-and-og-images) bakın.

## 📋 Gereksinimler

- Next.js 16.4.5 veya uyumlu bir Next.js 16 App Router projesi, TypeScript ve Node.js 26.13 ya da üzeri.
- `output: 'export'` ile yapılandırılmış statik export ve `https://www.example.com` gibi kök alan adı production URL’si.
- `src/app` dizini ve build-time verisini `src/lib` altına ekleme izni.
- Sitemap `/` adresini içerdiğinden `src/app/page.tsx` konumunda herkese açık bir ana sayfa.
- `public/images/site-share.png` yolunda public 1200 × 630 paylaşım görseli ve aşağıda başvurulan route görselleri.

Aşağıdaki dosya adları taban adlarıdır. Sırasıyla `src/app/layout.tsx`, `src/lib/seo-pages.ts`, `src/app/guides/[slug]/page.tsx`, `src/app/sitemap.ts` ve `src/app/robots.ts` yollarına yerleştirin. Örneklerde bu repodaki gibi export dizininin `build` olduğu varsayılıyor; standart bir Next.js projesinde varsayılan dizin genellikle `out` olur.

## 🛠️ Adım 1: Site genelindeki metadata’yı ayarlayın

Bir Server Component layout veya page dosyasından `Metadata` nesnesi dışa aktarın. Başlık şablonunu, anlaşılır bir varsayılan açıklamayı ve production canonical origin’ini `metadataBase` alanında belirleyin. Next.js, göreli metadata URL’lerini bu temel adresle tamamlar. Root layout içinde canonical URL’yi `/` olarak ayarlamayın; alt sayfalar ana sayfanın canonical değerini devralabilir. Bir sonraki adımda her route için kendi canonical URL’sini tanımlayacağız. Bu dışa aktarımlar Server Component API’leridir; layout dosyasına `'use client'` eklemeyin. Ayrıntılar için [Metadata API başvurusuna](https://nextjs.org/docs/app/api-reference/functions/generate-metadata) bakın.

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

Örnek alan adını ve açıklamaları kendi sitenize göre değiştirin. `metadataBase`, dağıtım zamanında tahmin edilecek bir değer değildir: build, kullanıcıların ve crawler’ların erişeceği origin ile alınmalıdır. Önizleme ve production farklı alan adları kullanıyorsa değeri doğrulanmış bir build ortam değişkeninden alın. Her açıklamayı ilgili sayfaya özgü tutun; site genelindeki varsayılan değer bir yedektir, route metadata’sının yerine geçmez.

## 🛠️ Adım 2: Her route için canonical metadata üretin

Bilinen public rehber sayfaları için içerik bilgilerini tek bir küçük modülde tutun. Ortak kaynak, sayfa render’ının, metadata’nın ve sitemap’in hangi route’ların var olduğu konusunda anlaşmasını sağlar. Daha büyük bir uygulamada ayrı listeleri elle güncellemek yerine doğrulanmış içerikleri aynı build-time kaynağından yükleyin.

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

Next.js 16’da route parametreleri promise olarak gelir. `generateStaticParams`, statik export’a hangi slug sayfalarını üretmesi gerektiğini söyler; `generateMetadata` ise sayfanın kullandığı aynı kayıttan metadata döndürür. Canonical değeri önizleme host’u veya query-string varyantı değil, son public URL olarak ayarlayın. Çok dilli bir sitede her locale için ayrı canonical kullanın; dil alternatiflerini yalnızca gerçekten eşdeğer sayfalar için ekleyin.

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

Örnek yerel veri kullandığından build, canlı bir içerik servisine bağlı değildir. Kayıtlar API’den geliyorsa build sırasında alın ve slug ya da gerekli bir alan eksik olduğunda açıkça hata verin. `output: 'export'` ile `generateStaticParams` listesinde olmayan sayfalar çalışan bir Next.js sunucusu tarafından sonradan oluşturulamaz. Bu build-time sınırını [static export rehberi](https://nextjs.org/docs/app/guides/static-exports) açıklar.

## 🛠️ Adım 3: Open Graph önizlemelerini kullanışlı hale getirin

Route metadata’sı yukarıda Open Graph ve Twitter card alanlarını ayarlar; ancak başvurulan görselin de var olması ve public olarak erişilebilmesi gerekir. Sayfayı temsil eden bir görsel kullanın, doğru alternatif metin yazın ve URL’nin production sitesinde erişilebilir olduğundan emin olun. Paylaşılan veya route’a özel bir görsel için `src/app/opengraph-image.png` gibi statik dosya kuralını kullanabilirsiniz; Next.js bu görseli ilgili route ile eşleştirebilir. İçeriği yoğun sitelerde kayıt başına açık görsel URL’leri belirlemek, her yazıya farklı bir önizleme seçmeyi kolaylaştırır. Ayrıntılar [Open Graph görseli kuralında](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/opengraph-image) yer alır.

Tarayıcıdaki görünümün önizlemenin doğru olduğunu kanıtladığını varsaymayın. Dışa aktarılan ham HTML’i inceleyin ve görsel URL’sine doğrudan istek gönderin. `title` şablonu sayfa başlığına uygulanır; route sonucundaki sosyal başlık ve açıklamalar açıkça belirlenir. Alt route kendi `openGraph` nesnesini tanımlıyorsa, kısmi iç içe alanların otomatik birleştirilmesini beklemek yerine ihtiyaç duyduğu tüm Open Graph alanlarını ekleyin. Arama sonuçlarında görünmemesi gereken bir sayfada `noindex` robots meta yönergesi kullanın ve sonucu kontrol edin; `robots.txt` içinde taramayı engellemek crawler’ın bu yönergeyi görmesini önleyebilir.

## 🛠️ Adım 4: Aynı kayıtlardan sitemap üretin

App Router’a `sitemap.ts` ekleyin. Her girdinin gerçek bir sayfa döndüren public ve canonical bir URL olması gerekir. `lastModified` değerini içeriğin gerçek güncelleme tarihine bağlayın: her release’te geçerli tarihi vermek, gerçekleşmemiş bir değişikliği bildirir. İsteğe bağlı tarama sıklığı ve öncelik değerleri birer ipucudur; tarama zamanına dair söz vermez. Google, sitemap’i tarama veya dizine ekleme garantisi değil, keşif aracı olarak tanımlar.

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

Açık statik ayar, route handler’ı `output: 'export'` ile uyumlu hale getirir; veriler crawler isteği sırasında değil `next build` sırasında çözülür. Bu örnek sitenin alan adının kökünde yayınlandığını varsayar. `basePath` altında yayınlanıyorsa her public URL’ye bu prefix’i ekleyin. Next.js sonucu `/sitemap.xml` olarak yazar. Dönüş türü ve desteklenen alanlar için [sitemap dosya kuralına](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/sitemap) bakın.

## 🛠️ Adım 5: Güvenlik gibi davranmadan crawler kurallarını yayınlayın

Tarama politikasını ve sitemap konumunu duyurmak için `robots.ts` kullanın. Önce public sayfalara izin verin. `disallow` kuralını yalnızca belirli bir yolun taranmasını gerçekten istemiyorsanız ekleyin; bu kural URL’yi internetten kaldırmaz veya içeriğini korumaz. Robots dosyası public ve gönüllü olarak uygulanır; özel verileri crawler kurallarıyla değil kimlik doğrulama ve yetkilendirmeyle koruyun. Google bu farkı [robots.txt tanıtımında](https://developers.google.com/search/docs/crawling-indexing/robots/intro) açıklar.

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

Bir sayfayı arama sonuçlarından çıkarmak gerekiyorsa sayfada `noindex` yönergesi kullanın ve crawler’ın bu yönergeyi okuyabilmesi için sayfaya erişmesine izin verin. Dizinde olmasını istediğiniz URL’leri `disallow` kurallarının dışında tutun. [Next.js robots dosya kuralı](https://nextjs.org/docs/app/api-reference/file-conventions/metadata/robots), tür güvenli bir nesneyi veya statik metin dosyasını destekler; her iki durumda da kaynak dosyanın yayınlandığını varsaymak yerine dağıtım yanıtını doğrulayın.

## 🧪 Adım 6: Build alın ve dışa aktarılan sonucu inceleyin

Production build’i alın ve gerçek dosyaları kontrol edin. Bu repodaki `distDir: 'build'` ve `trailingSlash: false` ayarlarıyla örnek route bir `.html` dosyası olarak üretilir. Sitemap ve robots dosyaları export’un kökünde olmalıdır.

```bash
pnpm build
test -f build/guides/metadata-basics.html
test -f build/sitemap.xml
test -f build/robots.txt
rg -n 'rel="canonical"|property="og:title"|property="og:image"|name="twitter:card"' build/guides/metadata-basics.html
rg -o '<loc>[^<]+' build/sitemap.xml
sed -n '1,20p' build/robots.txt
```

Beklenen sonuç: üç `test` komutu da başarılı olur; HTML’de sayfanın mutlak canonical URL’si, route’a özel sosyal başlığı, görsel URL’si ve büyük görselli kartı bulunur; sitemap ana sayfayı ve iki rehber URL’sini `https://www.example.com` altında listeler; `robots.txt` ise `User-Agent: *`, `Allow: /` ve sitemap URL’sini içerir. Etiketler yoksa dosya export’larının Server Component içinde olduğunu ve route’un `generateStaticParams` listesine girdiğini kontrol edin.

Son olarak export’u yerel olarak sunun veya bir önizleme host’una dağıtın. `/sitemap.xml`, `/robots.txt`, `.html` route’una (ya da yapılandırılmış temiz URL’sine) ve her paylaşım görseline istek gönderin; beklenen içerik türüyle `200` dönmelidir. Yalnızca hydrate edilmiş DOM’u değil, sayfa kaynağını açın ve örnek bir URL’yi sosyal platformunuzun önizleme aracında deneyin. Dağıtımdan sonra sitemap’i Search Console’a gönderin ve tarama ya da dizine eklenme raporlarını izleyin. Geçerli sitemap ve metadata niyetinizi daha açık hale getirir, ancak neyin taranacağına, gösterileceğine ve dizine ekleneceğine arama motorları karar verir.

---

## 🏁 Sonuç

Metadata’yı, canonical URL’leri, sosyal görselleri, sitemap girdilerini ve crawler kurallarını aynı public route verisiyle uyumlu tutun. Statik export’ta bu uyum build sırasında kurulur; dolayısıyla yerel build’in başarılı olması ilk kontrolden ibarettir. Production öncesinde dağıtılmış HTML’i ve crawler dosyalarını son hostname ve mount path altında doğrulayın, ardından dizine eklenme sorunları için Search Console izleme ekleyin.
