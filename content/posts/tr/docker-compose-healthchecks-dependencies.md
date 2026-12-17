---
title: 'Docker Compose ile Healthcheck ve Servis Bağımlılıkları'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'PostgreSQL başlangıcını, şema adımını ve kesintilerden toparlanan bir worker servisini Compose sağlık kontrolleri ve bağımlılık koşullarıyla yönetin.'
thumbnail: '/images/docker-compose-healthchecks-dependencies-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Çalışan bir konteyner her zaman iş kabul etmeye hazır değildir. İstemci başladığında veritabanı hâlâ başlatılıyor olabilir; veritabanı bağlantıları kabul etse bile şema henüz oluşmamış olabilir. Compose ilk başlangıç sırasını düzenleyebilir, ancak uygulamanızın sonraki hataları da ele alması gerekir.

## 🌟 Genel Bakış

PostgreSQL'i başlatacak, sağlık kontrolünü bekleyecek, tekrarlanabilir bir şema adımı çalıştıracak ve ardından tabloyu sorgulayan bir worker başlatacağız. Veritabanına ulaşılamadığında worker yeniden deneyecek. Üç servis de resmi PostgreSQL imajını kullanır; uygulama imajı derlemek veya ana makineye veritabanı kurmak gerekmez.

Compose üç yararlı bağımlılık koşulu sunar: `service_started` konteynerin başlamasını, `service_healthy` sağlık kontrolünün başarılı olmasını, `service_completed_successfully` ise tek seferlik servisin sıfır çıkış koduyla tamamlanmasını bekler. Docker'ın [başlangıç sırası dokümantasyonuna](https://docs.docker.com/compose/how-tos/startup-order/) bakabilirsiniz.

```mermaid
flowchart LR
  accTitle: Compose başlatma sırası
  accDescr: PostgreSQL sağlıklı olduktan sonra şema adımı çalışır; bu adım başarıyla tamamlanınca worker başlar.
  DB[PostgreSQL] -->|sağlıklı| Migrate[Şema adımı]
  Migrate -->|başarıyla tamamlandı| Worker[Worker]
```

## 📋 Gereksinimler

- Docker Compose eklentisiyle çalışan Docker Engine veya Docker Desktop ve `postgres:17-alpine` imajını çekmek için erişim.
- Bir terminal ve yeni, boş bir çalışma dizini. Ana makineye port açılmaz ve PostgreSQL istemcisi kurulması gerekmez.
- Bu, yalıtılmış bir yerel örnektir. Aşağıdaki parola herkese açık örnek verisidir; üretim sırrı değildir. İmaj etiketleri değişebilir; tekrarlanabilir dağıtımlar için onaylı bir digest sabitleyin.

## 🛠️ Adım 1: Servisleri Tanımlayın

Bir dizin oluşturup içine geçin ve aşağıdaki içeriği `compose.yaml` olarak kaydedin:

```bash
mkdir compose-health-demo
cd compose-health-demo
```

```yaml filename="compose.yaml"
services:
  db:
    image: postgres:17-alpine
    environment:
      POSTGRES_USER: demo
      POSTGRES_PASSWORD: local-demo-only
      POSTGRES_DB: demo
    volumes:
      - db-data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -U $${POSTGRES_USER} -d $${POSTGRES_DB}']
      interval: 5s
      timeout: 3s
      retries: 5
      start_period: 20s

  migrate:
    image: postgres:17-alpine
    environment:
      PGHOST: db
      PGUSER: demo
      PGPASSWORD: local-demo-only
      PGDATABASE: demo
      PGCONNECT_TIMEOUT: '3'
    volumes:
      - ./schema.sql:/schema.sql:ro
    command: ['psql', '-v', 'ON_ERROR_STOP=1', '-f', '/schema.sql']
    restart: 'no'
    depends_on:
      db:
        condition: service_healthy

  worker:
    image: postgres:17-alpine
    environment:
      PGHOST: db
      PGUSER: demo
      PGPASSWORD: local-demo-only
      PGDATABASE: demo
      PGCONNECT_TIMEOUT: '3'
    entrypoint: ['/bin/sh', '-c']
    command:
      - |
        while :; do
          if psql -v ON_ERROR_STOP=1 -c 'SELECT * FROM demo_status;'; then
            echo 'query succeeded'
          else
            echo 'database unavailable or query failed; retrying in 5 seconds' >&2
          fi
          sleep 5
        done
    depends_on:
      migrate:
        condition: service_completed_successfully

volumes:
  db-data:
```

Adlandırılmış volume, normal yeniden başlatmalarda veriyi korur. Compose'un varsayılan ağında veritabanına `db` adıyla ulaşılır; veritabanının ana makineye açılmış bir portu yoktur. `PGCONNECT_TIMEOUT` bağlantı girişimini sınırlar, olası tüm sorgu gecikmelerini değil. Worker bilerek basit tutulmuştur: gerçek istemciler uygun sorgu zaman aşımları, sınırlı bekleme artışı ve yeniden bağlantı mantığı da kullanmalıdır.

Sağlık kontrolü `db` içinde çalışır. `pg_isready`, PostgreSQL'in bağlantı kabul edip etmediğini denetler; uygulama kimlik bilgilerinin doğru olduğunu veya tablonun varlığını kanıtlamaz. Ayrı migration ve worker sorguları bunları da sınar. `$$`, Compose üzerinden düz bir `$` geçirir; böylece konteynerin kabuğu veritabanı ortam değişkenlerini açar. TCP adresi, yalnızca başlatma sırasında kullanılan geçici soket sunucusunun nihai veritabanı sunucusu sanılmasını önler.

`interval` kontrol aralığını, `timeout` kontrolün süre sınırını, `retries` ise sağlıksız durum için gereken ardışık hata sayısını belirler. `start_period`, başlatma sırasında başarısız kontrollere bir tolerans süresi tanır; bu sırada kontroller yine çalışır ve başarılı bir kontrol bu tolerans davranışını sona erdirir. Bu değerler örnektir, her ortam için süre garantisi değildir. [Compose servis referansına](https://docs.docker.com/reference/compose-file/services/#healthcheck) bakabilirsiniz.

## 🛠️ Adım 2: Şemayı Ekleyin

`schema.sql` dosyasını `compose.yaml` ile aynı dizine kaydedin:

```sql filename="schema.sql"
CREATE TABLE IF NOT EXISTS demo_status (
  id integer PRIMARY KEY,
  message text NOT NULL
);

INSERT INTO demo_status (id, message)
VALUES (1, 'database ready')
ON CONFLICT (id) DO NOTHING;
```

Salt okunur bind mount bu dosyayı `migrate` servisine sunar. `ON_ERROR_STOP=1`, SQL hatalarında sıfır olmayan çıkış kodu üretir; böylece şema adımı başarısız olduğunda Compose worker'ı başlatmaz. Bu küçük ve tekrarlanabilir betik, sürümlü bir migration sisteminin yerini tutmaz.

## ▶️ Adım 3: Başlatın ve İnceleyin

Her iki dosyanın bulunduğu dizinde yapılandırmayı doğrulayın ve servisleri başlatın:

```bash
docker compose config --quiet
docker compose up -d
docker compose ps -a
docker compose logs migrate
docker compose logs --tail=20 worker
```

Başlatma için zaman tanıyın. Veritabanı sağlıklı duruma geçmeli, `migrate` `0` koduyla tamamlanmalı ve worker günlüklerinde `database ready` ile `query succeeded` görünmelidir. Tek seferlik servisin durmuş görünmesi beklenir. Başlangıç başarısızsa `docker compose logs db migrate worker` ile günlükleri inceleyin; rastgele bir bekleme eklemek yerine imaj erişimini, sağlık durumunu ve SQL hatalarını kontrol edin.

## 🧪 Adım 4: Sonraki Bir Kesintiyi Sınayın

Yalnızca veritabanını durdurun, başarısız worker sorgularını gözlemleyin, ardından veritabanını tekrar başlatıp toparlanmayı izleyin:

```bash
docker compose stop db
sleep 7
docker compose logs --tail=20 worker
docker compose start db
docker compose logs --follow worker
```

Veritabanını durdurduktan ve başlattıktan sonra en az bir worker aralığı bekleyin. Günlük akışından Ctrl+C ile çıkın. Veritabanı yeniden bağlantı kabul ettiğinde başarısız sorguları başarılı sorguların izlediğini görmelisiniz. Worker bu sırada çalışmaya devam eder: `depends_on` sürekli bağımlılık izleme değil, başlangıç koşuludur. Yalnızca sağlıksız duruma geçmek bir konteyneri otomatik olarak yeniden başlatmaz. Bağımlılık düzeyindeki `restart: true`, her çalışma zamanı çökmesine değil, Compose tarafından açıkça yapılan bağımlılık güncelleme veya yeniden başlatma işlemlerine uygulanır; burada yapılandırılmamıştır. [Docker başlangıç sırası rehberine](https://docs.docker.com/compose/how-tos/startup-order/) bakabilirsiniz.

## 🛠️ Adım 5: Temizleyin

Veritabanı volume'ünü koruyarak konteynerleri ve ağı kaldırın:

```bash
docker compose down
```

Örneğin adlandırılmış volume'ünü de kaldırmak için aynı dizinde aşağıdaki komutu çalıştırın. Bu işlem veritabanı verisini kalıcı olarak siler:

```bash
docker compose down --volumes
```

Gerçek dağıtımlarda kimlik bilgilerini Compose dosyasına yazmak veya depoya eklemek yerine yönetilen sırlar kullanın; ortam değişkenleri ve yapılandırma çıktısı değerleri açığa çıkarabilir. Veritabanı yetkilerini ve ağ erişimini sınırlandırın, trafik güven sınırlarını aştığında kimlik doğrulamalı TLS kullanın. Örnekteki veritabanı kullanıcısı ilk PostgreSQL süper kullanıcısıdır ve yalnızca bu yerel örnek için uygundur.

---

## 🏁 Sonuç

Sıralı bir veritabanı, şema ve worker başlangıç akışı kurdunuz ve başlangıç sonrası toparlanmayı sınadınız. Sağlık kontrolleri ilk koordinasyonu iyileştirir; uygulama düzeyinde yeniden deneme, doğru kimlik bilgileri ve bir migration stratejisi yine gereklidir.
