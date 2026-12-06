---
title: 'Next.js Server ve Client Components: Doğru Sınırı Seçmek'
publishedDate: '2026-12-06'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: >-
  Küçük bir etkileşimli kontrol içeren sunucu tarafında işlenen ürün listesi
  oluşturun, sunucuda üretilen içeriği client component içinden geçirin ve gizli
  bilgileri tarayıcı paketinden uzak tutun.
thumbnail: /images/nextjs-server-client-components-boundaries-thumbnail.webp
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: react
    name: React
    color: cyan
---

App Router sayfalarının tek bir düğme etkileşimli diye tamamen client tarafına taşınması gerekmez. Bu eğitimde veriyi sunucuda alan bir ürün listesi oluşturacak, yalnızca sepet kontrolünün tarayıcıda çalışmasını sağlayacağız.

## 🌟 Ne Oluşturacaksınız?

Sayfa Server Component olarak kalırken küçük bir düğme tıklama durumunu yönetecek. Ayrıca sunucuda oluşturulan içeriği, server component kodunu tarayıcı modül grafiğine almadan bir Client Component içinden geçireceksiniz. App Router'da sayfalar ve layout'lar varsayılan olarak Server Component'tir; state, olay işleyicileri, effect'ler veya tarayıcı API'leri gerektiğinde Client Component kullanın. Ayrıntılar için [Next.js Server ve Client Components rehberine](https://nextjs.org/docs/app/getting-started/server-and-client-components) bakın.

## 📋 Gereksinimler

- TypeScript kullanan bir Next.js 16 App Router projesi ve Node.js.
- React component'leri ve TypeScript hakkında temel bilgi.
- `/products` endpoint'i bulunan bir katalog API'si. API adresi ve token sunucu ortam değişkenlerinden sağlanır.

Örnek, her ürünün `id`, `name` ve `price` alanlarına sahip olduğunu varsayar. Üretimde uzak API verisine güvenmeden önce yanıtı çalışma zamanında doğrulayın.

## 🛠️ Adım 1: Katalog Verisini Sunucuda Alın

`use client` yönergesi eklemeden ürün sayfasını oluşturun. Token yalnızca bu sunucu modülünde okunur ve görüntülenmeden önce API yanıtı kontrol edilir.

```tsx filename="page.tsx"
import { AddToCartButton } from './add-to-cart-button';
import { ExpandablePanel } from './expandable-panel';

type Product = {
  id: string;
  name: string;
  price: number;
  supplier: string;
};

async function getProducts(): Promise<Product[]> {
  const apiUrl = process.env.CATALOG_API_URL;
  const apiToken = process.env.CATALOG_API_TOKEN;

  if (!apiUrl || !apiToken) {
    throw new Error('Catalog API configuration is missing');
  }

  const response = await fetch(new URL('/products', apiUrl), {
    headers: {
      Authorization: 'Bearer ' + apiToken,
    },
  });

  if (!response.ok) {
    throw new Error('Catalog request failed');
  }

  return (await response.json()) as Product[];
}

export default async function ProductsPage() {
  const products = await getProducts();

  return (
    <main>
      <h1>Products</h1>
      <ul>
        {products.map(product => (
          <li key={product.id}>
            <h2>{product.name}</h2>
            <p>Price: {product.price.toFixed(2)}</p>
            <AddToCartButton productId={product.id} />
            <ExpandablePanel>
              <p>Supplier: {product.supplier}</p>
            </ExpandablePanel>
          </li>
        ))}
      </ul>
    </main>
  );
}
```

Kataloğa yapılan ilk istek sunucuda gerçekleşir. `Product[]` bir TypeScript tür iddiasıdır, çalışma zamanı doğrulaması değildir; gerçek bir uygulamada güvenilmeyen JSON'u kullanmadan önce şemayla doğrulayın.

## 🛠️ Adım 2: Etkileşimi En Küçük Sınırda Tutun

Sepet düğmesi state ve olay işleyicisi kullandığı için Client Component'tir. Prop olarak serileştirilebilir bir metin alır; sayfanın kendisi sunucu tarafında işlenmeye devam eder.

```tsx filename="add-to-cart-button.tsx"
'use client';

import { useState } from 'react';

export function AddToCartButton({ productId }: { productId: string }) {
  const [added, setAdded] = useState(false);

  return (
    <button type="button" aria-pressed={added} onClick={() => setAdded(value => !value)}>
      {added ? 'Added' : 'Add to cart'} ({productId})
    </button>
  );
}
```

Yönerge bu modül ve import'ları için sınırı belirler. Bu dosyaların kendisi tarayıcı davranışına ihtiyaç duymuyorsa yönergeyi ortak layout'lara ve veri erişim modüllerine eklemeyin; geniş bir client sınırı tarayıcı paketine gereksiz kod taşıyabilir.

## 🛠️ Adım 3: Sunucuda Üretilen Arayüzü Children Olarak Geçirin

`ExpandablePanel` etkileşimlidir ancak tedarikçi bilgisinin işaretlemesini kendi içinde oluşturmak zorunda değildir. Sunucu sayfası bu işaretlemeyi üretir ve `children` olarak geçirir.

```tsx filename="expandable-panel.tsx"
'use client';

import { useState, type ReactNode } from 'react';

export function ExpandablePanel({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <section>
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        {open ? 'Hide supplier' : 'Show supplier'}
      </button>
      {open && <div>{children}</div>}
    </section>
  );
}
```

Server Component, yalnızca sunucuda çalışması gereken bir modülü `ExpandablePanel` içinden import etmek yerine JSX çıktısını geçirir; tedarikçi içeriği yine sunucuda üretilebilir. Server Component'ten Client Component'e geçen diğer prop'lar serileştirilebilir olmalıdır.

## 🧪 Adım 4: Component Sınırını Doğrulayın

Sunucu ortamında `CATALOG_API_URL` ve `CATALOG_API_TOKEN` değerlerini ayarlayıp geliştirme sunucusunu başlatın, ardından ürün sayfasını açın.

- Ürün adları ve fiyatları katalog yanıtından görünmelidir.
- Sepet düğmesine basınca yalnızca o düğme `Added` durumuna geçmelidir.
- `Show supplier` seçilince sunucudan gelen tedarikçi metni açılmalıdır.
- API token'ı tarayıcıya indirilen JavaScript'te veya ağ yanıtlarında bulunmamalıdır.

API geçersiz JSON döndürür veya istek başarısız olursa sayfa bozuk ürün verisi göstermek yerine route hata sınırına düşmelidir.

---

## 🏁 Sonuç

Sayfa veri erişimini ve ürün işaretlemesini sunucuda tutarken state kullanan kontrolleri küçük Client Component'lere ayırır. Üretime geçmeden önce API yanıtını doğrulayın, route seviyesinde bir hata deneyimi ekleyin ve katalog token'ına yalnızca bu sayfanın ihtiyaç duyduğu izinleri verin.
