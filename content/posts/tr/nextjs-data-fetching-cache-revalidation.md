---
title: 'Next.js 16’da Veri Çekme ve Cache Revalidation'
publishedDate: '2026-08-24'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-04'
summary: 'Next.js 16 Cache Components ile sunucuda render edilen bir yazı listesi kurun; cache süresini, etiketleri ve korumalı on-demand revalidation webhook’unu yönetin.'
thumbnail: '/images/nextjs-data-fetching-cache-revalidation-thumbnail.webp'
readingTime: '10 min read'
topics:
  - id: nextjs
    name: Next.js
    color: red
  - id: caching
    name: Önbellekleme
    color: brown
  - id: configuration
    name: Yapılandırma
    color: cyan
---

Bir Server Component içinde veri çekmek kolaydır; asıl karar veriyi önbelleğe alıp almayacağınız ve bunun güncellik, gecikme ve dağıtım üzerindeki etkisidir. Bu öğreticide Next.js 16 Cache Components modeliyle küçük bir yazı listesi kuracak, ardından veriyi ve yolu yeniden doğrulama için işaretleyen korumalı bir webhook ekleyeceksiniz.

## 🌟 Neler Oluşturacaksınız

Örnek, CMS’teki herkese açık yazı listesini sunucuda çalışan bir işlevden okur, yanıtı doğrular ve kısa süreliğine önbelleğe alır. CMS webhook’u daha sonra `posts` etiketini eski olarak işaretleyip `/posts` yolunu yeniden doğrulayabilir. Önerilen `revalidateTag('posts', 'max')` davranışında ilk ziyaret eski değeri döndürebilir; Next.js arka planda yeniler ve sonraki ziyaret güncel yanıtı alır.

Next.js 16.4.5’te iki ayrı önbellekleme modeli bulunur. Cache Components, `cacheComponents` ile isteğe bağlı olarak açılır; açıkken yalnızca `use cache` ile işaretlenen kapsamlar önbelleğe alınır. Bu özellik açılmamışsa `fetch` istekleri varsayılan olarak önbelleğe alınmaz. Eski Next.js sürümlerinden kalan varsayımları iki modelden birine taşımayın. Sürüme uygun davranış için [veri çekme rehberini](https://nextjs.org/docs/app/getting-started/fetching-data), [Cache Components başvurusunu](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents) ve [önbellekleme rehberini](https://nextjs.org/docs/app/guides/caching) inceleyin.

## 📋 Gereksinimler

- Node.js kullanan bir dağıtım ortamında çalışan Next.js 16.4.5 App Router projesi.
- `CMS_API_URL/posts` adresinde, `id`, `title` ve `summary` alanları metin olan nesnelerden oluşan JSON dizisi döndüren bir CMS uç noktası.
- Sunucu ortamında saklanan rastgele bir webhook sırrı: `CMS_REVALIDATION_TOKEN`.
- Next.js sunucusunu çalıştıran bir dağıtım. Bu öğreticideki revalidation uç noktası runtime gerektirir; statik HTML özelliği değildir.

Yerel geliştirme için yalnızca sunucuda kullanılacak değişkenleri tanımlayın. Hiçbirine `NEXT_PUBLIC_` öneki eklemeyin.

```bash filename=".env.local"
CMS_API_URL=https://cms.example.com
CMS_REVALIDATION_TOKEN=replace-with-a-long-random-secret
```

## 🛠️ Adım 1: Önbellekleme Modelini Seçin

İşlevleri veya bileşenleri ayrı ayrı önbelleğe alıp istek anında çalışan işleri bu kapsamların dışında tutmak istiyorsanız Cache Components kullanın. Next.js 16.4.5’te üst düzey `cacheComponents` seçeneği kararlıdır ancak kendiliğinden etkin değildir. Açıldığında `use cache` bir işlevi önbelleğe alır, `cacheLife` ömrünü seçer ve `cacheTag` önbellek sonucuna daha sonra geçersiz kılma için bir etiket verir.

Cache Components’ı açmadıysanız önceki model de kullanılabilir. Bu modelde tek bir `fetch` isteğini Data Cache’e almak için `cache: 'force-cache'` kullanabilir veya zaman aralığı ve geçersiz kılma etiketi tanımlamak için `next: { revalidate, tags }` verebilirsiniz. Bu seçenekler olmadan yapılan istekler varsayılan olarak önbelleğe alınmaz. İki modelin kontrollerini tek örnekte karıştırmayın: Cache Components açıkken veri okumasını `use cache` kapsamına alın; orada `cacheLife` ve `cacheTag` kullanın. Modeller arasındaki eşlemeyi resmi [geçiş rehberi](https://nextjs.org/docs/app/guides/migrating-to-cache-components) açıklıyor.

## 🛠️ Adım 2: Cache Components’ı Etkinleştirin

Belgelenen iki seçeneği de açıkça tanımlayın. Cache Components Node.js runtime gerektirir; özellik açıkken `partialPrefetching` tanımsız bırakılırsa Next.js 16.4.5 uyarı verdiği için bu seçeneği de belirtiyoruz.

```typescript filename="next.config.ts"
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
```

Bu kurulumda eski `experimental.cacheComponents` seçeneğini veya route segmentindeki `runtime` dışa aktarımını eklemeyin. Güncel üst düzey seçenek kararlıdır; Cache Components Edge runtime yerine Node.js gerektirir. Ayrıntılar için [yapılandırma başvurusuna](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents) bakın.

## 🛠️ Adım 3: Yanıtı Doğrulanmış Önbellekli Veri Okuyucusu Ekleyin

CMS çağrısını yalnızca sunucuda kullanılan bir modülde tutun. Genel sarmalayıcı yapılandırmayı önbellek kapsamı dışında okur ve API taban URL’sini parametre olarak iletir; önbellekli işlevin parametreleri cache key’in bir parçasıdır. TypeScript tür dönüşümüyle güvenilmeyen JSON’a doğrudan güvenmek yerine yanıtı runtime’da doğrulayın.

```typescript filename="posts.ts"
import { cacheLife, cacheTag } from 'next/cache';

export type Post = {
  id: string;
  title: string;
  summary: string;
};

function isPost(value: unknown): value is Post {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'title' in value &&
    typeof value.title === 'string' &&
    'summary' in value &&
    typeof value.summary === 'string'
  );
}

export async function getPosts(): Promise<Post[]> {
  const apiBaseUrl = process.env.CMS_API_URL;
  if (!apiBaseUrl) {
    throw new Error('CMS_API_URL is not configured');
  }

  return getCachedPosts(apiBaseUrl);
}

async function getCachedPosts(apiBaseUrl: string): Promise<Post[]> {
  'use cache';

  cacheLife('minutes');
  cacheTag('posts');

  const response = await fetch(`${apiBaseUrl.replace(/\/$/, '')}/posts`);
  if (!response.ok) {
    throw new Error(`CMS returned ${response.status}`);
  }

  const body: unknown = await response.json();
  if (!Array.isArray(body) || !body.every(isPost)) {
    throw new Error('CMS returned an invalid posts response');
  }

  return body as Post[];
}
```

`cacheLife('minutes')`, sık güncellenen içerikler için sunulan yerleşik profillerden biridir. Önbellekli işlev sonucunun ne kadar süre kullanılacağını ve sunucunun ne zaman yenileyeceğini belirler. `cacheTag('posts')`, bu sonucu kullanıcıya özel olmayan sabit bir etiketle ilişkilendirir. Bu API’ler `use cache` kapsamı içinde çalışmalıdır; `cacheLife` modül düzeyinde çağrılamaz. Resmi [`cacheLife`](https://nextjs.org/docs/app/api-reference/functions/cacheLife) ve [`cacheTag`](https://nextjs.org/docs/app/api-reference/functions/cacheTag) başvurularına bakın.

## ▶️ Adım 4: Sunucuda Çekilen Yazıları Render Edin

Sayfa sunucu işlevini doğrudan bekleyebilir. CMS yanıtı sunucuda render edilir; React metin olarak gösterilen değerleri kaçışlayarak işler.

```tsx filename="page.tsx"
import { getPosts } from '@/lib/posts';

export default async function PostsPage() {
  const posts = await getPosts();

  return (
    <main>
      <h1>Articles</h1>
      {posts.length === 0 ? (
        <p>No published posts yet.</p>
      ) : (
        <ul>
          {posts.map(post => (
            <li key={post.id}>
              <article>
                <h2>{post.title}</h2>
                <p>{post.summary}</p>
              </article>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
```

Bu dosyayı `app/posts/page.tsx`, veri modülünü `lib/posts.ts` konumuna yerleştirin (veya içe aktarma yolunu projenize göre düzenleyin). Kod bloklarının etiketlerini blog standardıyla uyumlu tutmak için örneklerde yalnızca dosya taban adları gösterilmiştir.

## 🛠️ Adım 5: Korumalı Revalidation Webhook’u Ekleyin

CMS bir yayın veya güncelleme işlemini onaylayınca Route Handler’a `POST` gönderebilir. Uç noktayı dar kapsamlı tutun: istekten gelişigüzel etiket veya yol kabul etmeyin, bearer sırrı zorunlu kılın ve yalnızca bu örnekte kullanılan koleksiyon ile yolu yeniden doğrulayın.

```typescript filename="route.ts" {9-14}
import { revalidatePath, revalidateTag } from 'next/cache';

export async function POST(request: Request) {
  const expectedToken = process.env.CMS_REVALIDATION_TOKEN;
  if (!expectedToken) {
    return Response.json({ error: 'Webhook is not configured' }, { status: 503 });
  }

  if (request.headers.get('authorization') !== `Bearer ${expectedToken}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  revalidateTag('posts', 'max');
  revalidatePath('/posts');

  return Response.json({ revalidated: true });
}
```

Dosyayı `app/api/revalidate/posts/route.ts` konumuna yerleştirin. `revalidateTag` yalnızca sunucuda çalışır ve güncel API’de ikinci argümanı zorunludur; tek argümanlı kullanım kullanımdan kaldırılma sürecindedir. `'max'` profili etiketli veriyi eski olarak işaretler ve stale-while-revalidate uygular. Webhook yalnızca kaydı işaretler; sonraki okuma, yeni değer üretilirken eski değeri alabilir. `revalidatePath` tek bir yolu hedefler. Route Handler içinde yolun sonraki ziyaretinde yeniden doğrulanmak üzere işaretlenir; sayfayı hemen render etmez. Birden çok sayfada paylaşılan veri için etiketi, belirli bir rota için yolu, her iki kapsam yenilenecekse ikisini de kullanın. Ayrıntılar: [`revalidateTag`](https://nextjs.org/docs/app/api-reference/functions/revalidateTag) ve [`revalidatePath`](https://nextjs.org/docs/app/api-reference/functions/revalidatePath).

Paylaşılan sır uzun, rastgele, yalnızca sunucu ortamında saklanan bir değer olmalı ve açığa çıkarsa yenilenmelidir. CMS’i bu sırrı HTTPS üzerinden `Authorization` başlığında gönderecek şekilde yapılandırın. Sırrı URL’ye koymayın, loglamayın ve katı bir izin listesi olmadan çağıranın gönderdiği etiket veya yolu kabul etmeyin.

## 🧪 Adım 6: Güncelliği ve Invalidation’ı Doğrulayın

Örnek CMS URL'si ve token yerine çalışan değerleri koyun; production sunucusunu bir terminalde başlatın:

```bash
pnpm build
pnpm start
```

Cache kaydını oluşturmak için `/posts` adresini açın, CMS'te bir yazıyı değiştirin ve başka bir terminalden webhook isteğini gönderin. Yalnızca güvenilir bir `.env.local` dosyasını `source` ile yükleyin; shell dosyanın içeriğini çalıştırır.

```bash
set -a
source .env.local
set +a
curl -i -X POST http://localhost:3000/api/revalidate/posts \
  -H "Authorization: Bearer ${CMS_REVALIDATION_TOKEN}"
```

Geçerli istek `{"revalidated":true}` gövdesiyle `200` döndürür. Başlık olmadan `401`, sunucu token’ı yapılandırılmamışsa `503` bekleyin. Bu kontroller, uç noktanın kimlik doğrulamasız bir cache invalidation işlemi sunmadığını da doğrular.

Webhook’tan sonra `/posts` yolunu ziyaret edin. Yol yeniden doğrulanmak üzere işaretlenmiş, `posts` veri etiketi de eski duruma alınmıştır. `'max'` profiliyle ilk yanıtın kesinlikle güncel olmasını beklemeyin: yenileme sürerken cache’teki liste dönebilir. İstek tamamlandıktan sonra tekrar ziyaret edin; güncellenen başlık veya özet görünmelidir. `getPosts()` kullanan başka bir sayfa da aynı etiketli cache kaydını kullanır ve etiket sayesinde yenilenir; `revalidatePath('/posts')` ise yalnızca bir yolu adlandırır.

Tekrarlanabilir bir entegrasyon kontrolünde CMS istek sayısını ve ekranda görünen yazı başlığını kaydedin. Şu sırayı izleyin: `/posts` sayfasını iki kez yükleyin, CMS kaydını güncelleyin, webhook’u çağırın, `/posts` sayfasını bir kez daha yükleyin ve ardından yeniden açın. Güncelleme öncesindeki ikinci yükleme cache’teki veriyi kullanmalı; invalidation sonrasında CMS yeniden çağrılmalı ve sonraki sayfa yanıtı yeni değeri göstermelidir. Başarısız webhook cache’i değiştirmemelidir.

## 🛠️ Adım 7: Modeli Dağıtımınıza Uygulayın

Statik export kullanıyorsanız bu ayrım özellikle önemlidir. `output: 'export'` ile Server Component’ler `next build` sırasında çalışır ve sonuçları statik dosyalara yazılır. İstek kullanan Route Handler’lar, Server Actions ve Incremental Static Regeneration statik export’ta desteklenmez; dolayısıyla yukarıdaki korumalı webhook dışa aktarılmış sitede çalışamaz. Yalnızca statik dosya dağıtıyorsanız değişiklikleri yeniden build ederek yayınlayın veya değişen veriyi ayrı bir istemci erişimli API’den alın. Bu sunucu tarafı invalidation akışına ihtiyacınız varsa Next.js’i Node.js sunucusu ya da uyumlu bir platform runtime’ında çalıştırın. Resmi [statik export rehberine](https://nextjs.org/docs/app/guides/static-exports) bakın.

Kullanıcıya özel verileri paylaşılan cache kayıtlarının dışında tutun. Önbellekli işlevi çağırmadan önce kimlik doğrulama ve yetkilendirme yapın; cache key’e yalnızca güvenli ve bilinçli seçilmiş girdileri verin. Oturum token’ı veya gizli bilgiyi `cacheTag` içine koymayın; etiketler invalidation seçicisidir, erişim denetimi değildir. Kullanıcıya özel yanıtları tüm kullanıcılarla paylaşmayın; paylaşım gerekiyorsa cache key’in veriyi doğru ve güvenli biçimde ayırdığından emin olun.

---

## 🏁 Sonuç

Bu kurulum veri politikasını görünür kılar: `use cache` CMS okuyucusunu önbelleğe alır, `cacheLife` güncellik aralığını belirler; `cacheTag` ve korumalı webhook ise hedefli stale-while-revalidate davranışı sağlar. Üretim için sonraki adım, webhook ve cache davranışını üretimde kullanacağınız Node.js dağıtım adaptörü ve paylaşılan cache topolojisiyle test etmektir.
