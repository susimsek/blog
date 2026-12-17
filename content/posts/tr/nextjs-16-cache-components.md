---
title: 'Next.js 16 Cache Components ile Önbellekleme'
publishedDate: '2026-09-08'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-05'
summary: 'Next.js 16 makale sayfasında ortak veriyi önbelleğe alın, tazelik süresini yönetin, aramayı isteğe özgü tutun ve etikete göre yenileyin.'
thumbnail: '/images/nextjs-16-cache-components-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: caching
    name: Önbellekleme
    color: brown
  - id: react
    name: React
    color: cyan
---

Bir sayfa aynı herkese açık veriyi tekrar tekrar okuduğunda önbellekleme işe yarar; ancak tazelik ve geçersiz kılma kuralları açık olmalıdır. Bu tutorial’da Next.js 16 Cache Components ile küçük bir makale akışı kuracak, ardından ortak önbelleğin dışında kalan bir arama sorgusu ekleyeceğiz.

## 🌟 Genel Bakış

Örnek, herkese açık Next.js örnek blog uç noktasından veri okur ve ilk sekiz başlığı render eder. Önbelleğe alınan fonksiyon ağ isteğini ve anlık görüntü zamanını yönetir; `cacheLife` tazelik profilini seçer, `cacheTag` ise girdiye sonradan geçersiz kılınabilen sabit bir etiket verir. Arama ortak sonuç okunduktan sonra çalışır; böylece her ziyaretçinin sorgusu önbelleğe alınan yanıta karışmaz.

Bu API’lerin görevleri ayrıdır. `use cache`, bir fonksiyonun veya bileşenin önbelleğe alınacağını belirtir. `cacheLife`, çıktısının ne kadar süre kullanılabileceğini tanımlar. `cacheTag`, sunucu eylemi veya route handler’ın daha sonra eski olarak işaretleyebilmesi için çıktıyı etiketler. Etiket, önbellek anahtarı veya yetkilendirme kontrolü değildir. Bu sınırlar için [Cache Components yapılandırmasına](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents), [`use cache`](https://nextjs.org/docs/app/api-reference/directives/use-cache), [`cacheLife`](https://nextjs.org/docs/app/api-reference/functions/cacheLife) ve [`cacheTag`](https://nextjs.org/docs/app/api-reference/functions/cacheTag) belgelerine bakın.

## 📋 Gereksinimler

- Node.js ve pnpm kurulu olmalı; App Router kullanan bir Next.js 16.4.5 projesi gerekir.
- Build veya sunucu render’ı sırasında `https://api.vercel.app/blog` adresine dış istek gönderebilen bir proje gerekir.
- Node.js sunucusunda dağıtım gerekir. Örnek Server Action ve çalışma zamanında önbellek geçersizleştirmesi kullandığından statik export öğreticisi değildir.
- TypeScript, Server Components ve HTML formları hakkında temel bilgi gerekir.

Örnekler Next.js 16.4.5’i hedefler. Veritabanı, API anahtarı veya client-side state kütüphanesi gerekmez. Örnek uç nokta resmi [Next.js `fetch` belgesinde](https://nextjs.org/docs/app/api-reference/functions/fetch) de kullanılır.

## 🛠️ Adım 1: Cache Components’i Etkinleştirin

Mevcut bir App Router projesinde üst düzey `cacheComponents` seçeneğini `next.config.ts` dosyasına ekleyin. Açık `partialPrefetching` değeri, bu Next.js 16.4.5 kurulumunda ilişkili davranışın belirsiz kalmasını önler. Uygulamanızın ihtiyaç duyduğu diğer ayarları koruyun; yapılandırma dosyasını bütünüyle bununla değiştirmeyin.

```typescript filename="next.config.ts"
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
```

Yapılandırmayı değiştirdikten sonra geliştirme sunucusunu yeniden başlatın. Cache Components isteğe bağlı bir modeldir; seçenek yoksa aşağıdaki `use cache` yönergesi beklenen şekilde çalışmaz. Projeniz `output: 'export'` kullanıyorsa bu örneği sunucu dağıtımında çalıştırın; statik export, Server Action’ı veya isteğe bağlı önbellek yenilemeyi çalıştıramaz. Resmi [static export rehberine](https://nextjs.org/docs/app/guides/static-exports) bakın.

## 🛠️ Adım 2: Ortak Bir Veri Anlık Görüntüsünü Önbelleğe Alın

`lib/posts.ts` dosyasını oluşturun. Önbellek kapsamı herkese açık veriyi alır, yanıtın yapısını çalışma zamanında denetler ve yalnızca sayfanın ihtiyaç duyduğu alanları döndürür. Oluşturulma zamanı da önbelleğe alınan çıktının parçasıdır; dolayısıyla önbellek isabetinde aynı zaman görünür. Bu değer ziyaretçinin sayfayı açtığı zamanı değil, önbellek çıktısının üretildiği zamanı gösterir.

```typescript filename="posts.ts" {27,29-30}
import { cacheLife, cacheTag } from 'next/cache';

export type BlogPost = {
  id: string | number;
  title: string;
};

export type PostSnapshot = {
  posts: BlogPost[];
  generatedAt: string;
};

function isBlogPost(value: unknown): value is BlogPost {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  return (
    'id' in value &&
    (typeof value.id === 'string' || typeof value.id === 'number') &&
    'title' in value &&
    typeof value.title === 'string'
  );
}

export async function getPostSnapshot(): Promise<PostSnapshot> {
  'use cache';

  cacheLife('minutes');
  cacheTag('sample-blog-posts');

  const response = await fetch('https://api.vercel.app/blog');
  if (!response.ok) {
    throw new Error(`Blog API returned ${response.status}`);
  }

  const body: unknown = await response.json();
  if (!Array.isArray(body) || !body.every(isBlogPost)) {
    throw new Error('Blog API returned an unexpected response');
  }

  return {
    posts: body.filter(isBlogPost).slice(0, 8),
    generatedAt: new Date().toISOString(),
  };
}
```

`cacheLife('minutes')`, sık güncellenen içerikler için sunulan hazır profillerden biridir. Profil; istemci tarafındaki eskilik süresini, sunucu tarafındaki yenilemeyi ve sona erme davranışını tanımlar. Her isteğin tam bir dakika sonra kaynağa gideceği anlamına gelmez. Proje profilleri yeniden tanımlayabildiği için veri kaynağının değişme hızına uygun politika seçin. `cacheLife`, modül seviyesinde değil, `use cache` ile aynı fonksiyonun içinde çağrılır.

Uç nokta herkese açık ve ortak veri içeriyor; fonksiyonun kullanıcıya özel girdisi yok. Bu nedenle paylaşılan önbellek uygundur. Dönen değer tenant, dil veya başka güvenli bir ayrıştırma değerine bağlıysa bu değeri önbelleğe alınan fonksiyona parametre olarak verin; böylece önbellek anahtarına katılır. Özel kullanıcı verilerini birbirinden ayırmak için etikete güvenmeyin.

## 🛠️ Adım 3: Aramayı Önbelleğin Dışında Tutun

`app/page.tsx` dosyasını oluşturun. Sayfa `searchParams` promise’ini React `Suspense` altında render edilen alt bileşene geçirir. Alt bileşen, istek zamanındaki sorguyu önbelleğe alınan fonksiyonun dışında bekler; ortak anlık görüntüyü okur ve küçük listeyi bu yanıtta filtreler. Next.js 16’da `searchParams` promise olarak modellenir; önbelleğe alınan kapsam istek zamanı API’lerini doğrudan okuyamaz. [`use cache` kısıtları](https://nextjs.org/docs/app/api-reference/directives/use-cache), istek verisinin neden kapsam dışında okunup, gerçekten önbellek anahtarına ait olduğu durumda neden açıkça parametre olarak geçirileceğini açıklar.

```tsx filename="page.tsx"
import { Suspense } from 'react';
import { refreshPosts } from './actions';
import { getPostSnapshot } from '@/lib/posts';

type PageProps = {
  searchParams: Promise<{ q?: string | string[] }>;
};

export default function HomePage({ searchParams }: PageProps) {
  return (
    <main>
      <h1>Önbellekli makale akışı</h1>
      <p>Liste ortaktır; başlık filtresi bu istek için uygulanır.</p>
      <form action={refreshPosts}>
        <button type="submit">Önbellekli veriyi yenile</button>
      </form>
      <Suspense fallback={<p>Makaleler yükleniyor...</p>}>
        <FilteredPosts searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function FilteredPosts({ searchParams }: PageProps) {
  const rawQuery = (await searchParams).q;
  const queryValue = Array.isArray(rawQuery) ? (rawQuery[0] ?? '') : (rawQuery ?? '');
  const query = queryValue.trim().toLowerCase();
  const snapshot = await getPostSnapshot();
  const posts = snapshot.posts.filter(post => post.title.toLowerCase().includes(query));

  return (
    <section>
      <form method="get">
        <label htmlFor="q">Başlıkları filtrele</label>
        <input id="q" name="q" defaultValue={Array.isArray(rawQuery) ? rawQuery[0] : rawQuery} />
        <button type="submit">Ara</button>
      </form>
      <p>
        Önbellek anlık görüntüsü şu zamanda oluşturuldu:{' '}
        <time dateTime={snapshot.generatedAt}>{snapshot.generatedAt}</time>
      </p>
      {posts.length === 0 ? (
        <p>Bu aramayla eşleşen başlık yok.</p>
      ) : (
        <ul>
          {posts.map(post => (
            <li key={post.id}>{post.title}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
```

Bu ayrım, filtreleme ucuz olduğu ve aynı sekiz kayıtla çalıştığı için serbest arama metnini önbellek anahtarının dışında tutar. Arama terimi pahalı bir veritabanı sorgusunu veya uzak isteği değiştiriyorsa, bu değeri ayrı bir önbellekli fonksiyona açık parametre olarak geçirin; aksi durumda farklı girdiler yanlışlıkla aynı sonucu paylaşabilir. `Suspense` fallback’i, istek zamanındaki arama çözülürken Next.js’in çevresindeki kabuğu önceden oluşturmasına imkân verir.

## 🛠️ Adım 4: Etikete Göre Geçersiz Kılın

`app/actions.ts` dosyasını oluşturun. Editoryal bir güncelleme veya operatörün yenileme isteği sonrasında ortak girdiyi eski olarak işaretlemek için Server Action kullanabilirsiniz. Bu demo herkese açık örnek API’yi değiştirmez; yalnızca geçersiz kılma sinyalini gösterir. Gerçek uygulamada bu çağrıyı kaynak veriyi başarıyla yazdıktan sonra yapın.

:::warning
Bu action yerel gösterim için bilerek kimlik doğrulaması içermez: çağırabilen herkes ortak önbelleği tekrar tekrar geçersiz kılabilir. Dağıtımdan önce action içinde operatörün kimliğini ve yetkisini doğrulayın, uygun bir hız sınırı uygulayın. Düğmeyi gizlemek tek başına action'ı korumaz.
:::

```typescript filename="actions.ts"
'use server';

import { revalidateTag } from 'next/cache';

export async function refreshPosts() {
  revalidateTag('sample-blog-posts', 'max');
}
```

Etiket metni `cacheTag` çağrısındaki değerle aynı olmalıdır. Önerilen `'max'` profili stale-while-revalidate davranışı kullanır: sonraki istek yenileme sürerken eski anlık görüntüyü alabilir; daha sonraki istek yeni veriyi görebilir. Böylece her ziyaretçinin uzak kaynağı beklemesi gerekmez. Güncel Next.js rehberinde ikinci argüman gereklidir; tek argümanlı eski kullanım kullanımdan kaldırılmıştır. Bu davranış için [`revalidateTag`](https://nextjs.org/docs/app/api-reference/functions/revalidateTag) kullanın. Server Action’ın yazdığı veriyi kullanıcıya hemen göstermesi gerekiyorsa Next.js, read-your-own-writes amacıyla `updateTag` API’sini belgeliyor.

Etiketler önbellek girdilerini geçersiz kılmak üzere gruplar; önbellek anahtarını değiştirmez. Bir etiket bilerek akış ve kategori sayfaları gibi birden fazla önbellekli fonksiyonu kapsayabilir. İlgisiz verileri yenilememek için kararlı ve yeterince belirgin etiket adları kullanın. Bu akış herkese açık ve tek bir ortak sonuca sahip olduğundan koleksiyon için tek etiket yeterlidir.

## 🧪 Adım 5: Önbelleği ve Aramayı Doğrulayın

Server Action’ı çalıştıran sunucu davranışını görmek için production yolunu deneyin:

```bash
pnpm build
pnpm start
```

Beklenen: build tamamlanır, sunucu yerel adresini yazar ve `/` sayfasında en fazla sekiz makale başlığıyla bir anlık görüntü zamanı görünür. Başlıklardan birindeki sözcüğü arayın; arada kayıt yeniden doğrulanmamışsa liste daralırken anlık görüntü zamanı aynı kalmalıdır. Tek başına zaman damgası kaynak istek sayısını kanıtlamaz; önbellekli fonksiyonun çalışmasını aşağıdaki sunucu loguyla gözlemleyin.

“Önbellekli veriyi yenile” düğmesine basın. Eylem `sample-blog-posts` etiketini eski olarak işaretler. `'max'` ile stale-while-revalidate kullanıldığından, yenileme arka planda sürerken ilk render eski zamanı gösterebilir. Yenileme tamamlandıktan sonra sayfayı tekrar ziyaret edin; zamanın ilerlemesi beklenir. Uzak kaynak değişmemişse makale başlıkları aynı kalabilir. Başarılı geçersiz kılma, önbellekli fonksiyonun yeniden çalışmaya uygun hâle gelmesidir; kaynak veriyi değiştirmez.

Daha ayrıntılı kontrol için test sırasında `getPostSnapshot` içine geçici bir log ekleyip sunucu çıktısını inceleyin: fonksiyon ilk dolumda ve geçersiz kılma sonrasında çalışmalı; her arama sorgusunda veya sıradan önbellek isabetinde çalışmamalıdır. Dağıtımdan önce tanılama logunu kaldırın. Build örnek uç noktaya erişemiyorsa dış ağ bağlantısını kontrol edin; örnek, kaynak bağımlılığını sahte bir yanıtın arkasına gizlemek yerine görünür kılar.

---

## 🏁 Sonuç

Bu sayfada politika okunaklıdır: `use cache` yeniden kullanılabilir sınırı belirler, `cacheLife` tazeliği seçer, `cacheTag` ise sunucu koduna hedefli bir geçersiz kılma olanağı verir. Arama, ortak veri anlık görüntüsünün dışında ve `Suspense` altında istek kapsamına özgü kalır. Production öncesinde örnek uç noktayı değiştirin, profilleri gerçek güncellik ihtiyacına göre seçin ve geçersiz kılmayı dağıtımda kullanacağınız Node.js çalışma zamanı ile önbellek topolojisinde doğrulayın.
