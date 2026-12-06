---
title: 'Next.js App Router ile Çoklu Dil Desteği'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'App Router ile İngilizce ve Türkçe route’lar, tipli sözlükler, dile özel metadata ve statik export kontrolleri oluşturun.'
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

Metinleri çevirmek, çoklu dil desteğinin yalnızca bir parçasıdır. URL, belge dili, biçimlendirme ve arama metadata’sı da ziyaretçinin hangi dili gördüğü konusunda tutarlı olmalıdır. Dil seçiminin URL’de açıkça yer aldığı küçük bir İngilizce ve Türkçe site oluşturalım.

## 🌟 Neler Oluşturacağız?

Örnek, build sırasında `/en` ve `/tr` sayfalarını üretir, ilgili sözlüğü sunucuda yükler ve iki sürüm arasında bağlantı sağlar. Her sayfanın kendi canonical URL’si ve karşılıklı dil alternatifleri vardır. [Next.js çoklu dil rehberi](https://nextjs.org/docs/app/guides/internationalization) de locale segmenti yaklaşımını açıklar.

Bu örnek statik export kullanır; tarayıcı dilini algılamaz. Statik bir host Next.js Proxy çalıştıramaz. Gerekirse host üzerinde `/` adresinden `/en` adresine yönlendirme yapılandırın veya ayrı bir dil seçim sayfası ekleyin. Sunucu ya da CDN dil seçimi yapsa bile açık dil bağlantıları yararlıdır.

## 📋 Gereksinimler

- Node.js 26.13 veya üzeri, pnpm ve temel React ve TypeScript bilgisi.
- Bir terminal ve dağıtım için kontrol ettiğiniz herkese açık bir site origin’i. Örnekteki `https://example.com` çalışan bir production adresi değil, yer tutucudur.
- Scaffold tarafından yüklenen Next.js 16.4.5 ve uyumlu React bağımlılıkları. Ek bir çeviri paketi veya harici servis gerekmez.

## 🛠️ Adım 1: Projeyi Oluşturun

Yeni bir App Router projesi oluşturun ve Next.js sürümünü örnekte kullanılan sürüme sabitleyin:

```bash
pnpm create next-app@16.4.5 next-i18n-demo --ts --app --src-dir --import-alias '@/*' --no-cache-components --yes
cd next-i18n-demo
pnpm add next@16.4.5
```

Scaffold içindeki `src/app/page.tsx` ve `src/app/layout.tsx` dosyalarını kaldırın. Aşağıdaki locale layout root layout olacaktır. Oluşturulan TypeScript yapılandırmasını ve bağımlılıkları koruyun; scaffold CSS’i ve asset’leri bu örnek için gerekli değildir. Şu dosyaları oluşturun:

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

`next.config.ts` dosyasını aşağıdakiyle değiştirin. Varsayılan export dizini `out` olur; `trailingSlash: true` sayesinde sayfalar `out/en/index.html` ve `out/tr/index.html` konumlarında üretilir.

```typescript filename="next.config.ts"
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
};

export default nextConfig;
```

## 🛠️ Adım 2: Dil Kodlarını ve Çevirileri Tanımlayın

`src/lib/dictionaries/en.json` dosyasını oluşturun:

```json filename="en.json"
{
  "title": "Welcome to Field Notes",
  "description": "Practical notes for developers.",
  "languageLabel": "Language",
  "dateLabel": "Published"
}
```

`src/lib/dictionaries/tr.json` dosyasını aynı anahtarlarla oluşturun:

```json filename="tr.json"
{
  "title": "Field Notes'a hoş geldiniz",
  "description": "Geliştiriciler için pratik notlar.",
  "languageLabel": "Dil",
  "dateLabel": "Yayın tarihi"
}
```

`src/lib/i18n.ts` içinde sözlüklere erişmeden önce açık bir izin listesi kullanın. Güvenilmeyen URL parametresinden import yolu oluşturmayın. Ortak `Dictionary` tipi, TypeScript proje kontrolü sırasında gerekli anahtarların ve değer tiplerinin doğrulanmasını sağlar.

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

TypeScript’in yapısal tiplemesi gerekli eksik anahtarları ve yanlış değer tiplerini yakalar, ancak import edilen JSON dosyalarındaki fazla anahtarları güvenilir biçimde reddetmez. Sözlükler büyüdüğünde CI’a şema veya anahtar eşitliği kontrolü ekleyin. Bu import’lar örnekte yalnızca Server Component’ler tarafından kullanılır; çeviri dosyalarına veya herkese açık HTML’e gizli bilgi koymayın.

## 🛠️ Adım 3: Locale Layout ve Sayfayı Ekleyin

`src/app/[lang]/layout.tsx` dosyasını oluşturun. Bu Next.js sürümünde `params` asenkrondur. Layout bilinen iki dil kodunu üretir, diğerlerini reddeder ve belgenin `lang` niteliğini ayarlar.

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

`src/app/[lang]/page.tsx` dosyasını oluşturun. Sayfa parametreyi bağımsız olarak doğrular: üst layout’taki kontrol, diğer segmentler için tip veya güvenlik garantisi sayılmamalıdır. Örnekte tek bir sabit sayfa olduğu için dil değişimi karşılık gelen ana sayfaya gider; gerçek sitelerde çevrilmiş slug’lar ve eksik çeviriler için açık bir eşleme gerekir.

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

Gerçek build öncesinde `https://example.com` değerini sitenin herkese açık origin’iyle değiştirin. `alternates` URL’leri gerçekten eşdeğer ve herkese açık sayfalara gitmelidir; bunlar dizine eklenme garantisi değil, birer ipucudur. URL çözümlemesi için [Metadata API](https://nextjs.org/docs/app/api-reference/functions/generate-metadata#alternates) dokümanına bakın. UTC saat dilimi bu sabit örneğin tekrarlanabilir olmasını sağlar; gerçek tarihlerde ürününüze uygun saat dilimini seçin.

Çoğul biçimler, interpolasyon, zengin metin veya çevirmen iş akışları için bir uluslararasılaştırma kütüphanesi kullanın ve App Router ile statik export desteğini doğrulayın. Uygun bir temizleme politikası olmadan güvenilmeyen çevrilmiş HTML’i `dangerouslySetInnerHTML` ile eklemeyin.

## 🧪 Adım 4: İki Dili Build Edin ve Doğrulayın

`tests/export.test.mjs` dosyasını oluşturun. Node.js’in yerleşik testi gerçek export HTML’ini okur; ek test bağımlılığı gerektirmez.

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

Önce build alın, ardından testleri çalıştırın:

```bash
pnpm build
node --test tests/export.test.mjs
```

İki test de geçmelidir. `out/en/index.html` ve `out/tr/index.html` dosyalarında çevrilmiş başlıkları, `lang` niteliğini, canonical bağlantıyı ve iki alternatif bağlantıyı inceleyin. `out` dizinini dizin index’lerini destekleyen bir statik host ile sunun; `/en/` ve `/tr/` ilgili metni ve dil bağlantısını göstermelidir. `/fr/` gibi bilinmeyen bir yol host’un 404 yanıtını döndürmelidir; host’u export edilen 404 sayfasını 404 durum koduyla sunacak şekilde yapılandırın. Host’un tam davranışı Next.js export dosyalarının dışındadır.

Örnek, dil değiştirirken rastgele yolları, query string’leri veya fragment’ları özellikle korumaz. Genişletirken bu durumları test edin. Ayrıca çevirileri ana dili ilgili dil olan kişilerle gözden geçirin; desteklenen her bölge için tarih, sayı ve çoğul biçimlerini kontrol edin. Bağımsız demoyu temizlemek için sunucusunu durdurun ve artık gerekmediğinde `next-i18n-demo` dizinini kaldırın.

---

## 🏁 Sonuç

Örnek, sunucuda işlenen sözlükler, dile özel belge metadata’sı ve tekrarlanabilir export kontrolleriyle iki dil önekli sayfa oluşturur. Dil seçimi ve çevrilmiş alt route’lar ayrıca host ve uygulama mantığı gerektirir; statik sayfalar bunları tek başına sağlamaz.
