---
title: 'Next.js Route Handler ile Backend for Frontend Geliştirin'
publishedDate: '2026-11-12'
category:
  id: programming
  name: Programlama
summary: 'İstekleri doğrulayan, bir üst servis API’sini çağıran ve arayüze özel küçük bir yanıt döndüren Next.js Route Handler geliştirin.'
thumbnail: '/images/nextjs-route-handlers-bff-thumbnail.webp'
topics:
  - id: 'nextjs'
    name: 'Next.js'
    color: 'red'
  - id: 'typescript'
    name: 'TypeScript'
    color: 'yellow'
---

Tarayıcı çoğu zaman üst servisin sunduğundan daha küçük ve kararlı bir yanıta ihtiyaç duyar. Backend for frontend (BFF), tarayıcı girdisini doğrulayıp üst servisi sunucuda çağırabilir ve arayüze uygun bir sözleşme döndürebilir.

Bu yazıda Next.js Route Handler ile salt okunur bir BFF uç noktası geliştiriyoruz. Herkese açık bir örnek API kullandığımız için kimlik bilgisi yapılandırmak gerekmiyor; üst servis hatalarını da iç hata ayrıntılarını döndürmeden ele alıyoruz.

## 🌟 Route Handler Nerede Çalışır?

İstek tarayıcıdan `GET /api/todo` adresine, oradan Next.js sunucusu üzerinden JSONPlaceholder'a gider. Handler yalnızca `id`, `title` ve `completed` alanlarını döndürür. Hem sorgu parametresini hem de üst servis yanıtını doğrular; TypeScript tipleri ağdan gelen veriyi tek başına doğrulamaz.

:::warning
Bu depo `output: 'export'` kullanır. Statik dışa aktarmada istek anında çalışan bir Next.js sunucusu bulunmadığından aşağıdaki dinamik handler bu blogda olduğu gibi dağıtılamaz. Statik dışa aktarma derleme sırasında statik `GET` yanıtları üretebilir, ancak gelen isteği çalışma zamanında inceleyemez veya vekilleyemez. Örneği sunucu çalıştırabilen bir ortama dağıtılan ayrı bir Next.js uygulamasında çalıştırın ya da BFF'yi ayrı dağıtılan bir backend içinde geliştirin. Blogun geliştirme ortamındaki yönlendirmeleri üretim için bir BFF sağlamaz.
:::

## 📋 Gereksinimler

- Node.js 20.9 veya üzeri ve npm; örnek Next.js 16 ve TypeScript kullanır.
- npm'e ve `https://jsonplaceholder.typicode.com` adresine ağ erişimi olan bir terminal.
- HTTP, TypeScript ve Next.js App Router hakkında temel bilgi.

## 🛠️ Adım 1: Ayrı Bir Uygulama Oluşturun

Bu komutları blog deposunun dışında çalıştırın. Oluşturucu Next.js, React ve TypeScript bağımlılıklarını yükler; handler için ek paket gerekmez. Belirtilen seçenekler `app` dizinini proje köküne yerleştirir ve bu örnekte Cache Components özelliğini kapatır.

```bash
npx create-next-app@16 next-bff-demo --ts --eslint --app --no-src-dir --no-cache-components --use-npm --yes
cd next-bff-demo
mkdir -p app/api/todo
```

Oluşturulan `next.config.ts` dosyasında `output: 'export'` kullanmayın. Örnek varsayılan Node.js çalışma ortamını kullanır ve hem üst servis isteğinde hem de dışarı dönen yanıtlarda önbelleği açıkça devre dışı bırakır.

## 🛠️ Adım 2: BFF Uç Noktasını Geliştirin

`app/api/todo/route.ts` dosyasını oluşturun:

```typescript filename="route.ts"
const upstreamOrigin = 'https://jsonplaceholder.typicode.com';

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function isTodo(value: unknown): value is {
  id: number;
  title: string;
  completed: boolean;
} {
  if (typeof value !== 'object' || value === null) return false;
  const todo = value as Record<string, unknown>;
  return Number.isSafeInteger(todo.id) && typeof todo.title === 'string' && typeof todo.completed === 'boolean';
}

export async function GET(request: Request): Promise<Response> {
  const ids = new URL(request.url).searchParams.getAll('id');
  if (ids.length !== 1 || !/^[1-9]\d{0,2}$/.test(ids[0])) {
    return json({ error: 'id must be an integer from 1 to 200' }, 400);
  }

  const id = Number(ids[0]);
  if (id > 200) {
    return json({ error: 'id must be an integer from 1 to 200' }, 400);
  }

  try {
    const response = await fetch(`${upstreamOrigin}/todos/${id}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 404) return json({ error: 'Todo not found' }, 404);
    if (!response.ok) return json({ error: 'Upstream unavailable' }, 502);

    const todo: unknown = await response.json();
    if (!isTodo(todo) || todo.id !== id) {
      return json({ error: 'Invalid upstream response' }, 502);
    }

    return json({ id: todo.id, title: todo.title, completed: todo.completed });
  } catch {
    return json({ error: 'Upstream unavailable' }, 502);
  }
}
```

Üst servis adresi sabittir ve kabul edilen kimlik örnek veri kümesi aralığındaki bir tam sayıdır; bu nedenle istemciler rastgele bir üst servis URL'si veremez. Tekrarlanan veya hatalı `id` parametreleri `400` döndürür; üst servisten gelen `404` korunur, diğer üst servis hataları, geçersiz JSON ve zaman aşımı ise `502` döndürür. Beş saniyelik zaman aşımı hem isteği hem de yanıt gövdesinin okunmasını kapsar. `no-store` fetch seçeneği ile yanıt başlığı farklı önbellekleri hedefler: sırasıyla sunucunun fetch davranışını ve sonraki HTTP önbelleklerini.

## ▶️ Adım 3: Çalıştırın ve Doğrulayın

Ayrı uygulamayı başlatın:

```bash
npm run dev
```

Başka bir terminalde şu komutları çalıştırın:

```bash
curl -i 'http://localhost:3000/api/todo?id=1'
curl -i 'http://localhost:3000/api/todo?id=201'
curl -i 'http://localhost:3000/api/todo?id=1&id=2'
```

İlk istek `200`, `Cache-Control: no-store` ve `id`, `title`, `completed` alanlarını içeren bir JSON döndürür; üst servisteki `userId` alanı yanıtta bulunmaz. Diğer istekler hata nesnesiyle birlikte `400` döndürür. Aynı origin üzerindeki `/api/todo?id=1` adresini tarayıcıda açmak aynı uç noktayı kullanır. Üst servise erişilemezse veya servis geçersiz veri döndürürse handler, servis yanıtını sızdırmak yerine `502` döndürür.

## 🧪 Adım 4: Üretim Sınırını Değerlendirin

Bu uç nokta bilerek herkese açık ve salt okunur tutuldu: kullanıcı kimlik doğrulaması, yetkilendirme, özel veri veya veri değiştirme işlemi içermez. Korunan veriler için sunucuda her isteğin kimliğini doğrulayıp yetkisini denetleyin, üst servis kimlik bilgilerini yalnızca sunucuya ait ortam değişkenlerinde saklayın ve HTTPS kullanın. Gizli bilgileri `NEXT_PUBLIC_` değişkenleriyle veya tarayıcıya dönen yanıtlarda açığa çıkarmayın. Çerezle doğrulanan veri değiştirme istekleri için CSRF savunması belirleyin, kabul edilen metotları ve origin'leri gerektiği gibi sınırlayın, istek gövdelerini ve boyutlarını doğrulayın ve güvenilir bir katmanda hız sınırı uygulayın.

Örnek, küçük yanıtlar döndüren güvenilir bir üst servis varsayar; üretim kodunda üst servis yanıt boyutunu da sınırlayın, gizli bilgileri günlüğe yazmadan gözlemlenebilirliği yapılandırın ve gerçek servise uygun zaman aşımı, yeniden deneme ve önbellek politikalarını seçin. BFF ek bir ağ adımıdır; iyileşme varsaymak yerine gecikmeyi ve erişilebilirliği kendi ortamınızda ölçün.

## 🛠️ Adım 5: Temizlik

Geliştirme sunucusunu `Ctrl+C` ile durdurun. Üst dizinden, yolunu doğruladıktan sonra yalnızca örnek uygulamayı silin:

```bash
cd ..
rm -rf ./next-bff-demo
```

## 📋 Kaynaklar

- [Next.js backend-for-frontend rehberi](https://nextjs.org/docs/app/guides/backend-for-frontend)
- [Next.js Route Handler dokümantasyonu](https://nextjs.org/docs/app/api-reference/file-conventions/route)
- [Next.js statik dışa aktarma](https://nextjs.org/docs/app/guides/static-exports)
- [JSONPlaceholder rehberi](https://jsonplaceholder.typicode.com/guide/)

---

## 🏁 Sonuç

Sorguyu doğrulayan, üst servis yanıtını alıp kontrol eden ve hataları açıkça ele alarak daha küçük bir sözleşme döndüren salt okunur bir BFF geliştirdiniz. Bunu Next.js çalışma ortamıyla dağıtın veya handler'ı ayrı bir backend'e taşıyın; statik dışa aktarılan blog, handler'ı istek anında çalıştıramaz.
