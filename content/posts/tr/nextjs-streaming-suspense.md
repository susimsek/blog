---
title: 'Next.js’te Suspense ile Streaming: Sayfayı Parça Parça Oluşturma'
publishedDate: '2026-09-24'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: >-
  Yavaş yüklenen yorumları bir Suspense sınırının arkasına alarak ürün sayfasını
  kullanılabilir tutun; bekleme arayüzünü ve sonradan gelen içeriği doğrulayın.
thumbnail: /images/nextjs-streaming-suspense-thumbnail.webp
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: react
    name: React
    color: cyan
---

Her isteğin tamamlanmasını bekleyen sayfalar, tek bir bölüm yavaşladığında kullanıcıya boş ekran gösterebilir. Bu eğitimde ürün sayfasını görünür tutacak ve yorumlar bölümünü React Suspense ile bağımsız olarak yükleyeceğiz.

## 🌟 Streaming Ne Sağlar?

Streaming, sunucunun yanıtın hazır olan bölümlerini daha yavaş bölümler tamamlanmadan göndermesini sağlar. App Router'da `Suspense` fallback'i sonradan içeriğin gelebileceği yeri belirler; `loading.tsx` route seviyesinde bekleme arayüzü sunar. Streaming bir Next.js çalışma ortamı gerektirir ve `output: 'export'` ile desteklenmez. Dağıtım ortamını seçmeden önce [Next.js streaming rehberini](https://nextjs.org/docs/app/guides/streaming) inceleyin.

## 📋 Gereksinimler

- Sunucu çalışma ortamında çalışan Next.js 16 App Router projesi ve Node.js.
- TypeScript, async function ve React component'leri hakkında temel bilgi.
- `REVIEWS_API_URL` olarak tanımlanmış, `id`, `author` ve `body` alanları string olan nesnelerden oluşan JSON dizisi döndüren bir yorum API endpoint'i.

Örnek, her sunucu render'ında güncel yorumları ister. Gerçek API kimlik doğrulaması gerektiriyorsa doğrulama ve yanıt şeması kontrollerini ekleyin.

## 🛠️ Adım 1: Yavaş İsteği Kendi Component'ine Taşıyın

Yorumlar için async Server Component oluşturun. İsteği bu component yönettiği için sayfa, gecikmesi muhtemel bölümü tam olarak çevreleyen bir sınır ekleyebilir.

Örneğin `reviews.tsx`, `page.tsx` ve `loading.tsx` dosyalarını birlikte `app/product/` altına koyun; route `/product` olur.

```tsx filename="reviews.tsx"
type Review = {
  id: string;
  author: string;
  body: string;
};

export async function Reviews() {
  const apiUrl = process.env.REVIEWS_API_URL;
  if (!apiUrl) {
    throw new Error('REVIEWS_API_URL is missing');
  }

  const response = await fetch(apiUrl, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error('Reviews request failed');
  }

  const reviews = (await response.json()) as Review[];

  return (
    <ul>
      {reviews.map(review => (
        <li key={review.id}>
          <h3>{review.author}</h3>
          <p>{review.body}</p>
        </li>
      ))}
    </ul>
  );
}
```

Yanıt türü örneği okunabilir kılar ancak JSON'u çalışma zamanında incelemez. Üretim veri erişim katmanı yanıtı doğrulamalı ve servisin kullanılamaması ile boş yorum listesini birbirinden ayırmalıdır.

## 🛠️ Adım 2: Yorumları Suspense Sınırının Arkasında Akıtın

`Reviews` için `await` etmeden sayfa başlığını ve ürün özetini döndürebilirsiniz. Async Server Component beklerken React fallback'i gösterir, istek tamamlanınca onu içerikle değiştirir.

```tsx filename="page.tsx" {12-14}
import { Suspense } from 'react';
import { Reviews } from './reviews';

export default function ProductPage() {
  return (
    <main>
      <h1>Trail Backpack</h1>
      <p>Lightweight day pack with a 24-liter capacity.</p>

      <section aria-labelledby="reviews-heading">
        <h2 id="reviews-heading">Customer reviews</h2>
        <Suspense fallback={<p role="status">Loading reviews...</p>}>
          <Reviews />
        </Suspense>
      </section>
    </main>
  );
}
```

Beklemeye neden olan iş sınırın altında olduğunda fallback kullanılabilir. Aynı isteği JSX döndürmeden önce `ProductPage` içinde await etmeyin; aksi halde React fallback'i oluşturmadan önce sayfa bekler.

## 🛠️ Adım 3: Route Seviyesinde Bekleme Arayüzü Ekleyin

Navigasyon sırasında route'un kendisi için bir fallback gerekiyorsa `loading.tsx` kullanın. Bu dosya page segment'ini Suspense sınırıyla sarar; önceki adımdaki açık sınır yorumlar için daha küçük ve özel bir bekleme durumu sağlar.

```tsx filename="loading.tsx"
export default function Loading() {
  return (
    <main aria-busy="true">
      <h1>Loading product...</h1>
      <p role="status">Preparing the product page.</p>
    </main>
  );
}
```

`loading.tsx` dosyasını route'un `page.tsx` dosyasının yanına koyun. Bekleme arayüzlerinin boyutlarını ve etiketlerini değiştirdikleri içeriğe yakın tutun; böylece içerik akarken sayfa zıplamaz ve yardımcı teknolojiler durum bilgisini kaybetmez.

## 🧪 Adım 4: İki Render Durumunu Gözlemleyin

Sunucuda `REVIEWS_API_URL` değerini ayarlayıp uygulamayı `pnpm dev` ile çalıştırın. Kısa süre geciken bir test endpoint'i kullanıp `/product` route'unu açın.

- Ürün başlığı ve özeti, yorum yanıtı tamamlanmadan görünmelidir.
- İstek beklerken yorum bölümünde `Loading reviews...` görünmelidir.
- Fallback, API'den gelen yazar adları ve yorum metniyle değiştirilmelidir.
- İstek hata verirse en yakın route hata sınırı hatayı yönetmelidir; Suspense bekleyen işleri gösterir, hata yönetimi yapmaz.

Hedef dağıtım ayarıyla `pnpm build` komutunu da çalıştırın. Statik dışa aktarım, istek anında sunucu verisini akıtamaz; bu örnek için desteklenen bir sunucu dağıtımı kullanın. Dağıtılan ortamı da sınayın: reverse proxy, barındırma ortamı veya tarayıcı yanıtı tamponlayabilir; yerelde görülen fallback üretimde parçalı aktarımı kanıtlamaz.

---

## 🏁 Sonuç

Ürün sayfası artık hızlı içeriği önce gönderiyor ve yavaş yorum isteğini odaklı bir Suspense sınırında tutuyor. Üretim öncesinde yorum yükünü doğrulayın, hata sınırı ve erişilebilir boş durum ekleyin; barındırma ortamının statik dışa aktarım değil streaming desteklediğini kontrol edin.
