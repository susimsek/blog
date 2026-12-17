---
title: 'Docker Compose ile Yerel Geliştirme Ortamı'
publishedDate: '2026-09-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Compose sağlık kontrolleri, kalıcı birimler ve özel servis ağıyla uygulama, PostgreSQL ve Redis içeren yerel bir geliştirme ortamı kurun.'
thumbnail: '/images/docker-compose-local-dev-stack-thumbnail.webp'
readingTime: '5 min read'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'database'
    name: 'Veritabanı'
    color: 'cyan'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Yerel bir uygulamanın çalışması için çoğu zaman kendi çalışma ortamından fazlası gerekir; istekleri karşılamadan önce ilişkisel bir veritabanına ve hızlı bir anahtar-değer deposuna ihtiyaç duyabilir. Docker Compose bu parçaları tek bir tekrarlanabilir yapılandırmada toplar; yeni ekip üyeleri PostgreSQL veya Redis'i bilgisayarlarına kurmadan sistemi başlatabilir. Bu rehber küçük bir HTTP uygulaması kurar ve iki servise de ulaşabildiğini doğrular.

## 🌟 Genel Bakış

Tamamlanan yapıda üç Compose servisi bulunur: Node.js uygulaması, PostgreSQL ve Redis. Compose bunları özel bir ağa alır, veritabanı ve Redis verilerini adlandırılmış birimlerde saklar ve bağımlılıkların sağlık kontrolleri geçmeden uygulamayı başlatmaz. Ana makineye yalnızca uygulamanın HTTP portu açılır.

Örnek, güncel resmi imajların `node:26-alpine`, `postgres:19-alpine` ve `redis:8-alpine` ana sürüm etiketlerini kullanır. Yalnızca ana sürümü belirten etiketler yama sürümleriyle değişebilir; makineler arasında aynı derlemeyi üretmeniz gerekiyorsa imaj digest'lerini sabitleyin. [Resmi Node imaj etiketleri](https://hub.docker.com/_/node), [PostgreSQL imaj etiketleri](https://hub.docker.com/_/postgres) ve [Redis imaj etiketleri](https://hub.docker.com/_/redis) zaman içinde değişir; farklı bir ana sürüm seçmeden önce ekip politikasını kontrol edin.

## 📋 Gereksinimler

- Docker Compose v2 eklentisi bulunan, çalışan ve imajları indirebilen Docker Desktop veya Docker Engine.
- Uygulamanın bağımlılık kilit dosyasını ana makinede oluşturmak için Node.js 22 veya üzeri ve npm. Aşağıdaki çalışma imajı Node 26 kullanır.
- Adım 6'daki kontroller için terminal, tarayıcı ve `curl`.
- Kullanılabilir `3000` ana makine portu. Compose servisleri birbirine servis adıyla ulaşabildiğinden PostgreSQL ve Redis için ana makine portu gerekmez.

## 🛠️ Adım 1: Uygulama İskeletini Oluşturun

Bir proje dizini açın, iki istemci kütüphanesini kurun ve normal çalışma ile izleme modunu başlatacak komutları ekleyin. `npm install`, çözümlenen bağımlılık sürümlerini `package-lock.json` dosyasına yazar; imaj kurulumu bu kilit dosyasından `npm ci` ile yapılır. Node'un yerleşik [izleme modu](https://nodejs.org/api/cli.html#--watch), kaynak dosyaları değiştiğinde süreci yeniden başlatır.

```bash
mkdir -p local-dev-stack/src
cd local-dev-stack
npm init -y
npm install pg redis
npm pkg set type=module scripts.dev="node --watch src/server.js" scripts.start="node src/server.js"
```

`src/server.js` dosyasını oluşturun. PostgreSQL havuzu bağlantıları yeniden kullanır; Redis istemcisi ise bir URL üzerinden bağlanır. `GET /` gerçek bir SQL sorgusu çalıştırıp Redis sayacını artırır; `GET /health` iki bağımlılığı da denetler ve ikisinden birine ulaşılamıyorsa başarılı olmayan bir durum kodu döndürür. [node-postgres havuz kılavuzu](https://node-postgres.com/features/pooling), sık sorgu gönderen uygulamalarda havuz kullanılmasını önerir; Redis de [node-redis bağlantı akışını](https://redis.io/docs/latest/develop/clients/nodejs/) belgeliyor.

```typescript filename="server.js"
import { createServer } from 'node:http';
import pg from 'pg';
import { createClient } from 'redis';

const { Pool } = pg;
const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const redis = createClient({ url: process.env.REDIS_URL });
redis.on('error', error => console.error('Redis client error', error));

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  if (request.url === '/health') {
    try {
      await pool.query('SELECT 1');
      await redis.ping();
      sendJson(response, 200, { status: 'ok' });
    } catch (error) {
      console.error('Dependency health check failed', error);
      sendJson(response, 503, { status: 'unavailable' });
    }
    return;
  }

  if (request.url !== '/') {
    sendJson(response, 404, { error: 'not found' });
    return;
  }

  try {
    const result = await pool.query('SELECT current_database() AS database_name, now() AS database_time');
    const visits = await redis.incr('demo:visits');
    sendJson(response, 200, {
      database: result.rows[0].database_name,
      databaseTime: result.rows[0].database_time,
      visits,
    });
  } catch (error) {
    console.error('Request failed', error);
    sendJson(response, 503, { error: 'dependency unavailable' });
  }
});

async function start() {
  await redis.connect();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`App listening on port ${port}`);
  });
}

start().catch(error => {
  console.error('Unable to start app', error);
  process.exitCode = 1;
});
```

Süreç, konteyner ağından erişilebilmesi için `0.0.0.0` adresini dinler. Bu ayar tek başına portu ana makineye açmaz; ana makine erişimini Compose içindeki `ports` eşlemesi belirler. İstemcide `error` dinleyicisi önemlidir; aksi durumda işlenmeyen bir Redis hatası Node sürecini sonlandırabilir.

## 🛠️ Adım 2: Uygulamayı Geliştirme için Paketleyin

Kısa bir Dockerfile ekleyin. Yalnızca `src/server.js` değiştiğinde bağımlılık kurulumunun önbellekten yararlanması için uygulama kaynak kodundan önce paket manifestini ve kilit dosyasını kopyalayın. Örnekte uygulama root olmayan `node` kullanıcısıyla çalışır; Compose kaynak kodunu `/app/src` üzerine bağlayarak her değişiklikte imajı yeniden oluşturma ihtiyacını kaldırır.

```text filename="Dockerfile"
FROM node:26-alpine

WORKDIR /app
COPY --chown=node:node package*.json ./
RUN npm ci
COPY --chown=node:node src ./src

USER node
EXPOSE 3000
CMD ["npm", "run", "dev"]
```

Yerel bağımlılıkları, Git metaverisini ve kimlik bilgilerini imaj derleme bağlamının dışında tutun:

```text filename=".dockerignore"
node_modules
npm-debug.log*
.git
.env
.env.*
!.env.example
```

`.env.example` gizli değildir ve yeni geliştiricilere örnek olarak kalır. Gerçek `.env` dosyası veritabanı başlatma değerlerini içerir; henüz yoksa projenizin `.gitignore` dosyasına da ekleyin.

## 🛠️ Adım 3: Yerel Ayarları Tanımlayın

`.env.example` dosyasını oluşturup `.env` adıyla kopyalayın. Örnek parola yalnızca yalıtılmış bir bilgisayarda kullanılmalıdır. PostgreSQL imajı `POSTGRES_PASSWORD` ister; `POSTGRES_USER` değeri de ilk yönetici kullanıcıdır. Bu küçük örneği kısa tutar, ancak üretimde uygulama hesabı olarak kullanılmamalıdır. [Resmi imaj başvurusu](https://hub.docker.com/_/postgres) bu başlatma değişkenlerini ve yalnızca boş veri dizininde ilk kurulum yaptıklarını açıklar.

```properties filename=".env.example"
POSTGRES_DB=appdb
POSTGRES_USER=app
POSTGRES_PASSWORD=local-dev-only-change-me
```

```bash
cp .env.example .env
```

Compose, `compose.yaml` içindeki `${...}` değişkenlerini değiştirmek için `.env` dosyasını okur; `env_file` özelliği ise ayarları ayrıca PostgreSQL konteynerine aktarır. Zorunlu değer sözdizimi, bağlantı kuramayan bir uygulama başlatmak yerine eksik ayarı yapılandırma sırasında hata olarak gösterir. Docker'ın [Compose değişken araya ekleme kılavuzu](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/) bu ayrımı ve zorunlu değişken biçimini açıklar.

## 🛠️ Adım 4: Üç Servisi Birbirine Bağlayın

`compose.yaml` dosyasını oluşturun. Uygulama, Compose servis adları oldukları için `db` ve `redis` ana bilgisayar adlarını kullanır; uygulama konteynerinin içindeki `localhost` uygulamanın kendisini gösterir. PostgreSQL 19 resmi imajı `/var/lib/postgresql` yolunu birim hedefi olarak kullanır ve verileri ana sürüme göre adlandırılmış bir alt dizinde saklar. PostgreSQL 17 ve önceki sürümler ise `/var/lib/postgresql/data` gerektirir; [imajın PGDATA notlarını](https://hub.docker.com/_/postgres) kontrol etmeden birim yolunu başka ana sürüme taşımayın.

```yaml filename="compose.yaml" {7-8,12,18-22}
services:
  app:
    build: .
    init: true
    environment:
      PORT: '3000'
      DB_HOST: db
      DB_PORT: '5432'
      DB_NAME: '${POSTGRES_DB:?Copy .env.example to .env first}'
      DB_USER: '${POSTGRES_USER:?Copy .env.example to .env first}'
      DB_PASSWORD: '${POSTGRES_PASSWORD:?Copy .env.example to .env first}'
      REDIS_URL: redis://redis:6379
    ports:
      - '127.0.0.1:3000:3000'
    volumes:
      - ./src:/app/src
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_healthy

  db:
    image: postgres:19-alpine
    env_file:
      - .env
    volumes:
      - postgres_data:/var/lib/postgresql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}']
      interval: 5s
      timeout: 3s
      retries: 10
      start_period: 10s

  redis:
    image: redis:8-alpine
    command: ['redis-server', '--appendonly', 'yes']
    volumes:
      - redis_data:/data
    healthcheck:
      test: ['CMD', 'redis-cli', 'ping']
      interval: 5s
      timeout: 3s
      retries: 10

volumes:
  postgres_data:
  redis_data:
```

```mermaid
flowchart LR
  accTitle: Yerel Compose servis bağlantıları
  accDescr: Host, 3000 portundan uygulamaya ulaşır; uygulama 5432 portundan PostgreSQL'e ve 6379 portundan Redis'e bağlanır.
  Host["Ana makine :3000"] --> App["app :3000"]
  App --> DB["db :5432"]
  App --> Redis["redis :6379"]
```

PostgreSQL sağlık kontrolündeki çift dolar işaretleri, değişkenlerin Compose tarafından değil konteyner kabuğu tarafından açılmasını sağlar. `pg_isready` sunucunun bağlantı kabul edip etmediğini ölçer; uygulamanın `/health` rotası gerçek kimlik bilgilerinin çalışıp çalışmadığını ayrıca sınar. Compose'un [başlangıç sırası belgeleri](https://docs.docker.com/compose/how-tos/startup-order/), `depends_on` özelliğinin tek başına konteynerin başlamasını beklediğini; `condition: service_healthy` seçeneğinin ise tanımlanan sağlık kontrolünü de beklediğini açıklar.

İki veritabanının portları ana makineye açılmaz. Böylece kazara erişim riski ve bilgisayardaki başka servislerle port çakışması azalır. Uygulama portu yalnızca `127.0.0.1` adresine bağlanır; bilgisayarınızdan erişilir ama ağdaki başka makinelerden erişilemez. Redis imajının [resmi rehberi](https://hub.docker.com/_/redis), parolasız Redis sunucusunu güvenilir ortam dışına açmama uyarısı yapar.

`./src:/app/src` bağlaması ana makinedeki düzenlemeleri uygulama konteynerine yansıtır ve imajdaki `/app/node_modules` dizinini gölgelemez. `postgres_data` ve `redis_data`, Compose konteynerleri değiştirip yeniden oluştursa da servis verilerini saklar. Kaynak kodu düzenlemek imajı yeniden kurmayı gerektirmez; bağımlılık manifestini değiştirmek gerektirir.

## 🧪 Adım 5: Yapılandırmayı Doğrulayıp Sistemi Başlatın

Önce Compose'tan dosyayı ve ortam değerlerini çözmesini isteyin. `config --quiet` genişletilmiş yapılandırmayı, dolayısıyla yerel parolanızı yazdırmadan başarı durumunu bildirir. Ardından uygulama imajını oluşturup üç servisi arka planda çalıştırın:

```bash
docker compose config --quiet
docker compose up --build -d
docker compose ps
```

İlk çalıştırmada Compose imaj etiketlerini indirir, `package-lock.json` dosyasını kullanarak Node imajını oluşturur, adlandırılmış birimleri açar ve PostgreSQL'i başlatır. İki sağlık kontrolü de geçtikten sonra uygulama başlar. `docker compose ps` çıktısında `db` ve `redis` servisleri `healthy`, uygulama ise `running` görünmelidir. Compose bu sağlık kontrollü başlangıcı [servis bağımlılığı rehberinde](https://docs.docker.com/compose/how-tos/startup-order/) açıklar.

Doğrulama eksik değişken bildirirse `.env` dosyasının `compose.yaml` ile aynı dizinde olduğunu kontrol edin. Uygulama kapanırsa `docker compose logs app`; veritabanı sağlık kontrolü başarısız olursa `docker compose logs db` veya `docker compose logs redis` çalıştırın. Bağımlılık manifestini değiştirdiğinizde `docker compose up --build -d` ile imajı yeniden oluşturun; `src/` içindeki değişiklikler ise derleme olmadan Node izleme modunu tetiklemelidir.

## 🧪 Adım 6: HTTP, PostgreSQL ve Redis'i Doğrulayın

Önce uygulama sağlık rotasını kontrol edin:

```bash
curl -i http://localhost:3000/health
```

Beklenen yanıt HTTP `200` ve `{"status":"ok"}` içeriğidir. Bir bağımlılık erişilemezse HTTP `503` döner; bu, veri depolarını kullanamayan bir rotanın sağlıklı görünmesinden daha yararlıdır.

Şimdi kök yola iki kez istek gönderin:

```bash
curl -sS http://localhost:3000/
curl -sS http://localhost:3000/
```

Her yanıt `"database":"appdb"` ve bir veritabanı zaman damgası içermelidir. `visits` değeri ilk istekte `1`, ikincide `2` olmalıdır; çünkü artışı Redis yapar. Zaman damgası ve JSON alanlarının sırası değişebilir.

Her bağımlılığı kendi konteynerinden ayrıca doğrulayın:

```bash
docker compose exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT current_database();"'
docker compose exec redis redis-cli PING
docker compose exec redis redis-cli GET demo:visits
```

PostgreSQL `appdb` göstermeli, Redis `PONG` yanıtı vermeli ve son komut iki kök yol isteğinden sonra `2` döndürmelidir. Redis belgeleri `PING` komutunu basit bağlantı kontrolü olarak tanımlar ve [komut başvurusunda](https://redis.io/docs/latest/commands/ping/) beklenen yanıtın `PONG` olduğunu belirtir. Uygulama, veritabanlarına Compose'un iç ağından erişir; ikisi için de ana makine port eşlemesi gerekmez.

## 🛠️ Adım 7: Verileri Koruyun ve Bilinçli Sıfırlayın

`src/` altındaki kaynak değişiklikleri bağlanan dizinden okunur; Node izleme modu uygulamayı yeniden başlatır. `package.json` veya `package-lock.json` değişikliklerinde `npm ci` yeniden çalışsın diye imajı derlemek gerekir. Uygulama çıktısını izlemek için `docker compose logs -f app` komutunu kullanın; `docker compose down`, konteynerleri durdurup kaldırırken iki adlandırılmış birimi korur.

:::warning
`.env` içindeki `POSTGRES_USER`, `POSTGRES_PASSWORD` veya `POSTGRES_DB` değerlerini değiştirmek zaten başlatılmış PostgreSQL veritabanını değiştirmez. İmajın ilk kurulum adımı yalnızca veri dizini boşken çalışır. Bu rehberdeki yerel verileri bilinçli olarak silip baştan kurmak için `docker compose down -v`, ardından `docker compose up --build -d` çalıştırın. `-v` adlandırılmış birimleri siler; veriye ihtiyacınız varsa bunu rutin durdurma komutuna eklemeyin.
:::

---

## 🏁 Sonuç

Artık kaynak değişikliklerini izleyen bir uygulama, özel servis ağı, başlangıç sağlık kontrolleri ve PostgreSQL ile Redis için kalıcı birimler içeren tekrarlanabilir bir yerel sisteminiz var. Bunu ekipler arası veya üretim ortamına uyarlamadan önce demo süper kullanıcısını kısıtlı bir veritabanı rolüyle değiştirin, kimlik bilgilerini uygun bir gizli bilgi deposuna taşıyın ve incelenmiş imaj digest'lerini sabitleyin.
