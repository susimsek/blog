---
title: 'Redis ile Atomik Sayaç Kullanarak API Rate Limiting'
publishedDate: '2026-11-10'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Redis ve Node.js ile istemci başına paylaşılan API rate limit oluşturun, Retry-After ile HTTP 429 döndürün ve hata ile güvenlik sınırlarını inceleyin.'
thumbnail: '/images/redis-api-rate-limiting-thumbnail.webp'
topics:
  - id: 'redis'
    name: 'Redis'
    color: 'orange'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

Bellek içindeki bir API limiti tek bir sürece özeldir. İstekler birden fazla instance'a ulaştığında her biri kendi kotasını verebilir. Paylaşılan Redis sayacı, instance'ların aynı politika durumunu kullanmasını sağlar.

Bu eğitimde istemci başına on saniyelik pencerede beş isteğe izin veren bir Node.js HTTP API oluşturacağız. Politikanın hata ve güven sınırlarını da inceleyeceğiz.

## 🌟 Pencere Nasıl Çalışır?

İlk istek bir sayaç oluşturur ve on saniyelik sona erme süresini başlatır. Reddedilenler dahil her istek sayacı artırır. İlk beş istek geçer; anahtarın süresi dolana kadar sonraki isteklere HTTP 429 döner. Bu, ilk istekle başlayan sabit penceredir; kayan pencere veya token bucket değildir. Süre dolmadan hemen önce beş, hemen sonra da beş istek kısa bir aralıkta geçebilir.

Lua script'i sayaç artışını, sona erme süresinin ayarlanmasını ve TTL okumasını Redis primary üzerinde atomik olarak çalıştırır. Ayrı `INCR` ve `PEXPIRE` çağrıları arasında süreç durursa sayaç kalıcı kalabilir. Script çalışırken diğer komutlar beklediği için script'i kısa tutun. Resmi [script rehberine](https://redis.io/docs/latest/develop/programmability/eval-intro/) ve [INCR örneğine](https://redis.io/docs/latest/commands/incr/) bakın.

## 📋 Gereksinimler

- Node.js 20 veya üzeri, npm, Redis 6 veya üzeri, `redis-cli` ve `curl`.
- Redis için boş `16379`, API için boş `3000` loopback portu. Örneği yeni ve geçici bir dizinde çalıştırın.
- Temel JavaScript ve HTTP bilgisi. Örnek [node-redis](https://github.com/redis/node-redis) istemcisini `6.4.0` sürümüne sabitler ve tek bir bağımsız Redis primary kullanır.

:::warning
Yerel Redis sunucusunda kimlik doğrulama ve TLS yoktur. Yalnızca loopback adresine bağlayın ve ağa açmayın. Verileri geçicidir.
:::

## 🛠️ Adım 1: Redis'i ve Projeyi Hazırlayın

Bir terminalde geçici Redis sunucusunu başlatın:

```bash
redis-server --bind 127.0.0.1 --port 16379 --save '' --appendonly no
```

Başka bir terminalde bağlantıyı kontrol edin ve istemciyi kurun:

```bash
redis-cli -h 127.0.0.1 -p 16379 ping
mkdir redis-rate-limit-demo
cd redis-rate-limit-demo
npm init -y
npm install --save-exact redis@6.4.0
```

Ping yanıtı `PONG` olmalıdır. Sonraki komutlarda ikinci terminalin `redis-rate-limit-demo` dizininde kaldığı varsayılır.

## 🛠️ Adım 2: Limit Denetleyicisini Yazın

Proje dizininde `limiter.mjs` oluşturun. Kimlik Redis anahtarına eklenmeden önce kısıtlanır. Eksik sona erme süresi, istemcinin kalıcı olarak engellenmesini önlemek için düzeltilir; bu durumda sayaç için yeni bir süre başlar.

```javascript filename="limiter.mjs"
const SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl == -1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = redis.call('PTTL', KEYS[1])
end
return {count, ttl}
`;

export async function checkLimit(client, id, limit = 5, windowMs = 10000) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    throw new Error('Invalid client ID');
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || !Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new Error('Invalid rate limit configuration');
  }
  const [count, ttl] = await client.eval(SCRIPT, {
    keys: [`rate-limit:demo:${id}`],
    arguments: [String(windowMs)],
  });
  if (!Number.isSafeInteger(count) || !Number.isSafeInteger(ttl) || ttl < 0) {
    throw new Error('Unexpected Redis response');
  }
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    retryAfter: Math.max(1, Math.ceil(ttl / 1000)),
  };
}
```

Script tek anahtar kullanır; aynı primary üzerindeki eşzamanlı istekler aynı sayaç değerini alamaz. `retryAfter`, kalan TTL'yi yukarı yuvarlayarak en az bir saniye döndürür. Bu değer tahmindir; sonraki istek için yer ayırmaz.

## ▶️ Adım 3: API'yi Çalıştırın

`server.mjs` oluşturun. Yalnızca gösterim amacıyla istemciler `X-Demo-Client` değerini kendileri seçer; bu, kimlik doğrulama değildir. Sadece `GET /api/demo` sınırlanır. Redis hatasında trafik sessizce geçirilmez, 503 döner.

```javascript filename="server.mjs"
import http from 'node:http';
import { createClient } from 'redis';
import { checkLimit } from './limiter.mjs';

const redis = createClient({
  url: 'redis://127.0.0.1:16379',
  disableOfflineQueue: true,
});
redis.on('error', error => console.error('Redis error:', error.message));
await redis.connect();

const server = http.createServer(async (req, res) => {
  function send(status, body, headers = {}) {
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...headers,
    });
    res.end(JSON.stringify(body));
  }
  if (req.method !== 'GET' || req.url !== '/api/demo') {
    send(404, { error: 'Not found' });
    return;
  }
  const id = req.headers['x-demo-client'];
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    send(400, { error: 'Provide a valid X-Demo-Client header' });
    return;
  }
  try {
    const result = await checkLimit(redis, id);
    if (!result.allowed) {
      send(
        429,
        { error: 'Rate limit exceeded' },
        {
          'Retry-After': String(result.retryAfter),
        },
      );
      return;
    }
    send(200, { message: 'Allowed', remaining: result.remaining });
  } catch (error) {
    console.error('Rate limit check failed:', error.message);
    send(503, { error: 'Rate limiter unavailable' });
  }
});

server.listen(3000, '127.0.0.1', () => console.log('Listening on 127.0.0.1:3000'));
```

Proje terminalinde başlatın:

```bash
node server.mjs
```

Kontroller için başka bir terminal kullanın. API ve Redis yalnızca loopback üzerinde dinlemeye devam eder.

## 🧪 Adım 4: Doğrulayın ve Temizleyin

Aynı kimlikle hızlıca altı istek gönderin:

```bash
for i in 1 2 3 4 5 6; do
  curl -sS -i -H 'X-Demo-Client: alice' http://127.0.0.1:3000/api/demo
done
```

İlk beş yanıt 200 olmalı ve `remaining` sıfıra düşmelidir. Altıncı yanıt, pozitif `Retry-After` başlığıyla 429 olmalıdır. Önceki deneme pencereyi tükettiyse yeni bir kimlik kullanın; döngü on saniyeyi aşarsa yeni pencerenin başlayabileceğini unutmayın.

Kimliklerin ayrılmasını ve sürenin dolmasını kontrol edin:

```bash
curl -sS -i -H 'X-Demo-Client: bob' http://127.0.0.1:3000/api/demo
sleep 11
curl -sS -i -H 'X-Demo-Client: alice' http://127.0.0.1:3000/api/demo
```

İkisi de 200 dönmelidir. 400 yanıtını görmek için başlığı kaldırın. API çalışırken Redis'i durdurup tekrar istek gönderin: bağlantının koptuğu algılandıktan sonra API 503 dönmelidir. Tekrar denemeden önce Redis'i başlatın ve istemcinin yeniden bağlanmasını bekleyin; Redis yanıtı kaybolan bir istek kotayı tüketmiş olabilir.

API'yi ve Redis'i kendi terminallerinde Ctrl+C ile durdurun. Geçici Redis verisi kaybolur; paylaşılan bir test sunucusunda demo anahtarlarının süresi kendiliğinden dolar. İşiniz bitince geçici proje dizinini kaldırın.

## 🛠️ Adım 5: Politikayı Güvenli Uygulayın

Demo başlığını kimlik doğrulama ile belirlenmiş bir kimlikle değiştirin; anahtarları gerektiğinde tenant ve rota veya politikaya göre kapsamlandırın. Rastgele `X-Forwarded-For` değerine güvenmeyin: yalnızca yapılandırılmış güvenilir proxy zincirinden elde edilen adresi kullanın. IP limitleri NAT arkasındaki kullanıcıları da gruplar ve kimlik doğrulama ya da yetkilendirmenin yerini tutmaz.

Dağıtımda Redis kimlik doğrulaması, TLS, en az ayrıcalıklı ACL, ağ yalıtımı ve gizli bilgi yönetimi kullanın. Kimlik sayısını sınırlayın; anahtar sayısını, belleği, 429 ve 503 yanıtlarını ve Redis gecikmesini izleyin. Sınırsız kimlik oluşturabilen saldırganlar belleği tüketebilir. Kesintide buradaki gibi kapalı kalmayı, trafiği geçirmeyi veya acil durum politikası kullanmayı açıkça seçin. Bağlantı ve komut süre sınırlarını, backpressure ve kurtarmayı yapılandırın; çevrimdışı kuyruğu kapatmak tek başına gönderilmiş bir komutun süresini sınırlamaz. Sonucu belirsiz yazmaları körlemesine tekrar denemeyin: zaman aşımına uğrayan artış gerçekleşmiş olabilir.

Tüm API instance'ları aynı politikayı ve yetkili Redis primary sunucusunu kullanmalıdır. Eviction, yeniden başlatma, replikasyon gecikmesi veya failover sayaçları kaybedip geçici olarak ek isteklere izin verebilir; bu olaylarda kesin kota sağlanmaz. Dağıtımdan önce kendi topolojinizde eşzamanlı trafiği, pencere sınırlarını ve hataları test edin. Herhangi bir throughput veya gecikme iddiasında bulunulmamaktadır.

---

## 🏁 Sonuç

Atomik Redis sayacı, 429 yanıtı ve açık 503 hata politikası kullanan paylaşımlı bir sabit pencere limiti oluşturdunuz. Daha dengeli trafik veya daha güçlü kotalar için gereksinimlerinize uygun başka bir algoritma ve depolama topolojisi değerlendirin.
