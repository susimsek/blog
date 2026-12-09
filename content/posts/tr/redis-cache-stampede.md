---
title: 'Redis Cache Stampede Nasıl Önlenir?'
publishedDate: '2026-10-19'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Redis lease, sınırlı yeniden deneme ve sahiplik denetimli yazma ile eşzamanlı cache miss yükünü azaltın; yarışları gerçek sunucuda test edin.'
thumbnail: '/images/redis-cache-stampede-thumbnail.webp'
topics:
  - id: 'redis'
    name: 'Redis'
    color: 'orange'
  - id: 'caching'
    name: 'Önbellekleme'
    color: 'brown'
---

Çok kullanılan bir önbellek kaydının süresi dolduğunda birçok istek aynı anda veritabanından aynı kaydı isteyebilir. Bu ani yük artışına cache stampede denir. Önbellek tek başına cache miss yaşayan istekleri koordine etmez.

Bu eğitimde Node.js ile küçük bir cache-aside okuyucusu oluşturacağız. Redis lease mekanizması diğerleri kısa süre beklerken bir çağrının kaynağı okumasını sağlar; sahiplik denetimi ise süresi dolmuş lease sahibinin daha yeni bir önbellek değerini ezmesini engeller.

## 🌟 Lease Ne Sağlar?

Okuyucu Redis'i kontrol eder, kayıt yoksa `SET lock token NX PX leaseMs` ile lease almaya çalışır. Kazanan, kaynağı çağırmadan önce önbelleği tekrar kontrol eder: ilk okuma ile kilidi alma arasında başka bir çağrı değeri yazmış olabilir. Kazanan yalnızca token hâlâ kilidin sahibiyse sonucu yayımlar. Diğer çağrılar rastgele aralıklarla kontrol eder ve bekleme süreleri dolana kadar kilidi yeniden almaya çalışır.

:::warning
Lease, yük azaltma aracıdır; işlemin tam bir kez çalışacağını garanti etmez. Kaynak okuması lease süresini aşarsa başka bir çağrı aynı işi başlatabilir. Token denetimli yazma, aynı Redis primary üzerinde eski sahibin sahipliği kaybettikten sonra önbelleğe yazmasını engeller; ancak kaynaktaki yan etkileri geri alamaz. Yalnızca okuma yapan bir loader kullanın ve yazma işlemlerini ayrıca güvenli hâle getirin.
:::

## 📋 Gereksinimler

- Node.js 20 veya üzeri ve npm; örnek `redis` 6.4.0 sürümüne sabitlenmiştir.
- Redis 6 veya üzeri ve `redis-cli`. Örnekte tek bir bağımsız Redis primary kullanılır ve veritabanı sunucusu gerekmez; testlerde kaynak taklit edilir.
- Terminal ve JavaScript promise'leri hakkında temel bilgi. Komutları yeni ve geçici bir dizinde çalıştırın.

Aşağıdaki yerel sunucuda kimlik doğrulama ve TLS yoktur; yalnızca loopback adresinde dinlemelidir. Ağa açmayın. Var olan bir sunucu kullanacaksanız yalıtılmış bir örnek seçin: testler `stampede-test:` ile başlayan anahtarları oluşturur ve siler.

## 🛠️ Adım 1: Redis'i Başlatın ve İstemciyi Kurun

Ayrı bir terminalde geçici bir sunucu başlatın. `16379` portu boş olmalıdır; temizlik sırasında işlemi Ctrl+C ile durdurun.

```bash
redis-server --bind 127.0.0.1 --port 16379 --save '' --appendonly no
```

Başka bir terminalde bağlantıyı kontrol edin ve bir proje oluşturun:

```bash
redis-cli -h 127.0.0.1 -p 16379 ping
mkdir redis-stampede-demo
cd redis-stampede-demo
npm init -y
npm install --save-exact redis@6.4.0
```

`PING` yanıtı `PONG` olmalıdır. Sunucu bilerek geçici yapılandırılmıştır; durduğunda verileri kaybolur.

## 🛠️ Adım 2: Cache-Aside Okuyucusunu Yazın

Proje dizininde `cache.mjs` dosyasını oluşturun. Anahtarlar, Redis Cluster hash tag içinde kısıtlanmış bir kimlik taşır; böylece ileride cluster uyumlu bir istemci script'in kullandığı iki anahtarı aynı slot'a yönlendirebilir. Bu eğitimdeki istemci bağımsız bir sunucuya bağlanır.

```javascript filename="cache.mjs"
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

const PUBLISH = `
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[2], ARGV[2], 'PX', ARGV[3])
redis.call('DEL', KEYS[1])
return 1
`;

const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export function keysFor(id, prefix = 'stampede') {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
    throw new Error('Invalid cache identifier');
  }
  return {
    value: `${prefix}:{${id}}:value`,
    lock: `${prefix}:{${id}}:lock`,
  };
}

export async function getOrLoad(client, id, load, options = {}) {
  const { prefix = 'stampede', leaseMs = 2000, waitMs = 3000, ttlMs = 60000 } = options;
  const keys = keysFor(id, prefix);
  const deadline = performance.now() + waitMs;

  while (true) {
    const cached = await client.get(keys.value);
    if (cached !== null) return cached;
    if (performance.now() >= deadline) throw new Error('Cache wait timeout');

    const token = randomUUID();
    const acquired = await client.set(keys.lock, token, { NX: true, PX: leaseMs });
    if (acquired) {
      try {
        const rechecked = await client.get(keys.value);
        if (rechecked !== null) return rechecked;

        const value = await load(id);
        if (typeof value !== 'string') throw new Error('Loader must return a string');
        const published = await client.eval(PUBLISH, {
          keys: [keys.lock, keys.value],
          arguments: [token, value, String(ttlMs)],
        });
        if (published === 1) return value;
      } finally {
        await client.eval(RELEASE, { keys: [keys.lock], arguments: [token] });
      }
    }

    const remaining = deadline - performance.now();
    if (remaining <= 0) throw new Error('Cache wait timeout');
    await sleep(Math.min(remaining, 20 + Math.random() * 30));
  }
}
```

Yayımlama script'i token'ı kontrol eder, değeri TTL ile yazar ve kilidi tek bir atomik Redis işlemi içinde siler. `finally` script'i, loader hata verdiğinde de yalnızca çağrının kendi token'ını siler. Boş string geçerli bir önbellek değeridir; `null` ise cache miss anlamına gelir. Loader bir string döndürmelidir; bulunamayan kayıtları önbellekleyecekseniz açık bir negatif önbellek gösterimi ve uygun kısa bir TTL seçin.

Bekleme bütçesi, devam eden Redis komutunun veya loader'ın süresini değil, yeniden denemeleri sınırlar. Gerçek bir serviste kaynak ve bağlantı için ayrı zaman aşımı tanımlayın. Lease'ini kaybeden loader sonucunu atar ve yeniden dener; olası eski sonucu önbellek yanıtı olarak döndürmez. Redis ve loader hataları çağırana iletilir; örnek sessizce sınırsız veritabanı çağrısına dönmez.

## 🧪 Adım 3: Eşzamanlı Cache Miss ve Hata Durumlarını Test Edin

`cache.test.mjs` dosyasını oluşturun. Bu entegrasyon testleri rastgele bir ad alanı kullanır ve yalnızca kendi anahtarlarını siler. İlk test 20 okuyucuyu aynı anda çalıştırır; diğerleri kaybedilen lease'i, zaman aşımını ve kaynak hatasından sonraki temizliği kontrol eder.

```javascript filename="cache.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from 'redis';
import { getOrLoad, keysFor } from './cache.mjs';

test('cache stampede integration', async t => {
  const client = createClient({
    url: process.env.REDIS_URL ?? 'redis://127.0.0.1:16379',
    socket: { connectTimeout: 1000, reconnectStrategy: false },
    disableOfflineQueue: true,
  });
  client.on('error', error => console.error('Redis:', error.message));
  await client.connect();
  t.after(() => client.destroy());

  async function withKey(run) {
    const prefix = `stampede-test:${randomUUID()}`;
    const id = 'product-1';
    const keys = keysFor(id, prefix);
    try {
      await run({ prefix, id, keys });
    } finally {
      await client.del([keys.value, keys.lock]);
    }
  }

  await t.test('one load for overlapping misses and a later hit', () =>
    withKey(async ({ prefix, id }) => {
      let calls = 0;
      const load = async () => {
        calls++;
        await sleep(150);
        return 'product';
      };
      const values = await Promise.all(Array.from({ length: 20 }, () => getOrLoad(client, id, load, { prefix })));
      assert.deepEqual(values, Array(20).fill('product'));
      assert.equal(await getOrLoad(client, id, load, { prefix }), 'product');
      assert.equal(calls, 1);
    }),
  );

  await t.test('old owner cannot publish or delete a new lease', () =>
    withKey(async ({ prefix, id, keys }) => {
      const result = await getOrLoad(
        client,
        id,
        async () => {
          await client.del(keys.lock);
          await client.set(keys.lock, 'new-owner', { PX: 5000 });
          await client.set(keys.value, 'new-value', { PX: 5000 });
          return 'old-value';
        },
        { prefix },
      );
      assert.equal(result, 'new-value');
      assert.equal(await client.get(keys.value), 'new-value');
      assert.equal(await client.get(keys.lock), 'new-owner');
    }),
  );

  await t.test('waiters time out without calling the source', () =>
    withKey(async ({ prefix, id, keys }) => {
      await client.set(keys.lock, 'busy', { PX: 5000 });
      let calls = 0;
      await assert.rejects(
        getOrLoad(
          client,
          id,
          async () => {
            calls++;
            return 'x';
          },
          { prefix, waitMs: 100 },
        ),
        /Cache wait timeout/,
      );
      assert.equal(calls, 0);
    }),
  );

  await t.test('source error releases the lease', () =>
    withKey(async ({ prefix, id, keys }) => {
      await assert.rejects(
        getOrLoad(
          client,
          id,
          async () => {
            throw new Error('source failed');
          },
          { prefix },
        ),
        /source failed/,
      );
      assert.equal(await client.get(keys.lock), null);
    }),
  );
});
```

Testleri çalıştırın:

```bash
node --test cache.test.mjs
```

Dört alt testin başarılı olması beklenir. Süre ve test özeti makineye göre değişir. Eski sahip testi yarışı incelemek için token'ı özellikle değiştirir; ağ bölünmesi veya Redis failover davranışını kanıtlamaz.

## 🛠️ Adım 4: Üretim Politikalarını Belirleyin

- Lease süresini gözlenen kaynak gecikmesinin üzerine, zamanlama ve ağ payı ekleyerek belirleyin. Uzun lease yinelenen işi azaltır ancak çökme sonrası toparlanmayı geciktirir. Yenileme karmaşıklık ekler ve yine sahiplik denetimi gerektirir.
- Farklı anahtarlardaki toplam kaynak eşzamanlılığını da sınırlayın. Çok sayıda anahtarın süre dolumunu dağıtmak için cache TTL değerlerine jitter ekleyin; tek başına jitter, tek bir yoğun anahtardaki stampede'i önlemez. Stale-while-revalidate yaklaşımını yalnızca eski veri kabul edilebiliyorsa değerlendirin ve azami eski veri yaşını tanımlayın.
- Cache hit/miss oranlarını, kaynak çağrılarını ve gecikmesini, lease alma başarısızlıklarını, süresi dolan sahibin yayımlama denemelerini, bekleme zaman aşımlarını ve Redis hatalarını izleyin. Kaynak doygunluğuna alarm kurun ve değerleri ölçümlere göre ayarlayın.
- Redis replikasyonu ve failover sırasında yakın zamanda yazılmış bir kilit kaybolabilir; birden fazla istemci kendini lease sahibi sanabilir. Bu örnek geri alınamaz yazmaları veya kesin karşılıklı dışlamayı korumaya uygun değildir. Daha güçlü doğruluk gerekiyorsa fencing veya işlemsel sürüm kontrolünü uygulayan bir kaynak ve uygun bir koordinasyon sistemi kullanın.
- Cache-aside tek başına invalidation yarışlarını çözmez: loader eski bir değeri okurken veritabanı güncellenebilir. Eski yazmalar kabul edilmiyorsa sürümlü kayıt veya başka bir koordineli invalidation stratejisi kullanın. Gerektiğinde tenant ve yetkilendirme bağlamını anahtara ekleyin; hassas veriyi uygun saklama ve erişim politikası olmadan önbelleklemeyin.
- Üretimde özel ağ, en az yetkili Redis ACL'leri, TLS ve yönetilen sırlar kullanın; istemci ve kaynak zaman aşımlarını, circuit breaker'ı ve açık bir aşırı yük yanıtını yapılandırın. Anahtar ve veri boyutlarını sınırlayın. Kimlik bilgilerini veya önbellekteki hassas değerleri loglamayın.

Redis belgelerinde [`SET`](https://redis.io/docs/latest/commands/set/), [dağıtık kilitlerin sınırları](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/) ve [sunucu tarafı script'leri](https://redis.io/docs/latest/develop/programmability/eval-intro/) açıklanır. [node-redis istemcisi](https://github.com/redis/node-redis) bağlantı ve komut seçeneklerini belgeler.

## 🛠️ Adım 5: Temizlik Yapın

Geçici Redis işlemini kendi terminalinde Ctrl+C ile durdurun. İhtiyaç kalmadığında `redis-stampede-demo` dizinini kaldırın. Paylaşılan bir sunucuda `FLUSHALL` çalıştırmayın.

---

## 🏁 Sonuç

Okuyucu eşzamanlı cache miss durumlarını kısa bir Redis lease ile koordine eder, önbelleği tekrar kontrol eder ve yalnızca token'ın sahibi olduğu sürece değer yazar. Normal koşullarda yinelenen okumaları azaltır; ancak failover, uzun süren yüklemeler ve invalidation yarışları için serviste ayrıca politika belirlemek gerekir.
