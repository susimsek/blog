---
title: 'Spring Boot ve Kafka ile Transactional Outbox: Güvenilir Olay Yayını'
publishedDate: '2026-08-08'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'İş verisiyle olayları birlikte kaydeden, Kafka’ya yeniden deneyerek yayın yapan ve yinelenen teslimatı güvenle işleyen bir Spring Boot outbox rölesi kurun.'
thumbnail: '/images/spring-boot-kafka-transactional-outbox-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
  - id: 'messaging'
    name: 'Mesajlaşma'
    color: 'brown'
---

Bir siparişi veritabanına yazmak ve olayını Kafka’ya yayımlamak iki ayrı işlemdir. Veritabanı commit ederken Kafka erişilemiyorsa diğer servisler siparişi öğrenemez; önce Kafka’ya yazmak ise sonradan geri alınan bir işlem için olay yayımlayabilir. Transactional outbox, olayı iş değişikliğiyle aynı veritabanı transaction’ında saklar ve ardından bir röleyle asenkron yayımlar.

## 🌟 Ne Oluşturacaksınız?

Örnekte Spring Boot, PostgreSQL ve Kafka kullanacağız. Bir transaction hem siparişi hem de outbox satırını ekleyecek. Röle bekleyen satırları alacak, her olayı aggregate kimliğini Kafka anahtarı olarak kullanarak yayımlayacak ve yalnızca broker onayından sonra satırı yayımlandı olarak işaretleyecek. Tüketici, kendi veritabanı etkisiyle birlikte olay kimliklerini inbox tablosuna kaydederek yeniden teslimatı zararsız hâle getirecek. Bu, en az bir kez teslimat tasarımıdır: commit edilmiş olayların kaybolmasını önler ancak uçtan uca tam olarak bir kez işleme garantisi vermez.

```mermaid
flowchart LR
  accTitle: Transactional outbox ve inbox akışı
  accDescr: Sipariş ve outbox kaydı tek veritabanı işleminde yazılır. Relay olayı Kafka'ya yayınlar; consumer inbox kaydı ve iş etkisini başka bir işlemde kaydeder.
  A[Sipariş isteği] --> B[Sipariş ve outbox satırı tek veritabanı transactionında]
  B --> C[Röle olayı alır ve yayımlar]
  C --> D[Kafka]
  D --> E[Tüketici]
  E --> F[Inbox kaydı ve iş etkisi tek veritabanı transactionında]
```

## 📋 Gereksinimler

- Java 17 veya üzeri; Spring Boot bağımlılıklarını parent veya BOM ile yöneten, Spring JDBC, Spring Kafka ve PostgreSQL sürücüsü eklenmiş bir uygulama.
- Yerel ortamda erişilebilir PostgreSQL ve Kafka ile `orders.events` adlı bir topic.
- Uygulama ve outbox tablolarını oluşturup güncelleyebilen bir veritabanı kullanıcısı.
- `@Transactional` ve Kafka consumer group kavramlarına aşinalık.

Spring’in transaction belgeleri, proxy tabanlı `@Transactional` sınırını açıklar. Metodu Spring tarafından yönetilen bir servis bean’inde tutup bu bean üzerinden çağırın; aynı sınıftan self-invocation kullanmayın. Ayrıntı için [Spring transaction yönetimi](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative.html) belgesine bakın.

## 🛠️ Adım 1: Veritabanını ve Producer’ı Yapılandırın

Uyumlu bağımlılık sürümlerini Spring Boot’un yönetmesine izin verin. Bağlantıyı ve dayanıklı producer onayını yapılandırın. Producer idempotence, producer yeniden denemelerinin oluşturduğu bazı kopyaları azaltabilir; ancak outbox veya tüketici tarafındaki tekilleştirmenin yerini tutmaz.

```properties filename="application.properties"
spring.datasource.url=jdbc:postgresql://localhost:5432/orders
spring.datasource.username=app
spring.datasource.password=change-me
spring.kafka.bootstrap-servers=localhost:9092
spring.kafka.producer.acks=all
spring.kafka.producer.properties.enable.idempotence=true
spring.kafka.producer.key-serializer=org.apache.kafka.common.serialization.StringSerializer
spring.kafka.producer.value-serializer=org.apache.kafka.common.serialization.StringSerializer
spring.kafka.consumer.group-id=billing
spring.kafka.consumer.enable-auto-commit=false
spring.kafka.consumer.key-deserializer=org.apache.kafka.common.serialization.StringDeserializer
spring.kafka.consumer.value-deserializer=org.apache.kafka.common.serialization.StringDeserializer
spring.kafka.listener.ack-mode=record
```

`KafkaTemplate.send` asenkrondur ve bir future döndürür; aşağıdaki röle, outbox’ı güncellemeden önce bu sonucu bekler. Bkz. [Spring Kafka mesaj gönderme belgeleri](https://docs.spring.io/spring-kafka/reference/kafka/sending-messages.html).

## 🛠️ Adım 2: İş Değişikliğiyle Olayı Birlikte Kaydedin

Outbox satırını siparişle aynı veritabanı transaction’ında oluşturun. Tüketicilerin tekilleştirme ve sıra boşluklarını tespit edebilmesi için kararlı bir olay kimliği ve aggregate sıra numarası saklayın.

```sql
CREATE TABLE orders (
  id UUID PRIMARY KEY,
  customer_id UUID NOT NULL,
  sku TEXT NOT NULL
);

CREATE TABLE outbox_event (
  event_id UUID PRIMARY KEY,
  aggregate_id UUID NOT NULL,
  aggregate_sequence BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ,
  lease_id UUID,
  UNIQUE (aggregate_id, aggregate_sequence)
);
```

Serviste `eventId`, `aggregateId`, `sequence`, `type` ve `data` alanlarını içeren olayı serileştirin; ardından `JdbcTemplate` ile iki kaydı da ekleyin. Bu bir kod parçasıdır: `EventEnvelope`, `toJson` ve enjekte edilen `jdbc` alanını uygulamanız için tanımlayın.

```java
@Transactional
public UUID placeOrder(UUID customerId, String sku) {
    UUID orderId = UUID.randomUUID();
    jdbc.update("INSERT INTO orders(id, customer_id, sku) VALUES (?, ?, ?)",
            orderId, customerId, sku);

    UUID eventId = UUID.randomUUID();
    String payload = toJson(new EventEnvelope(
            eventId, orderId, 1, "OrderPlaced", Map.of("sku", sku)));
    jdbc.update("""
        INSERT INTO outbox_event(event_id, aggregate_id, aggregate_sequence,
                                 event_type, payload)
        VALUES (?, ?, 1, 'OrderPlaced', CAST(? AS jsonb))
        """, eventId, orderId, payload);
    return orderId;
}
```

Sonraki olaylarda `1` değerini sabitlemek yerine domain modelinizde saklanan sürümü kullanın. Ekleme işlemlerinden biri başarısız olursa transaction ikisini de geri alır. Bu transaction içinde Kafka çağrısı yapılmaz.

## 🛠️ Adım 3: Olayları Lease ve Yeniden Denemelerle Röle Edin

Zamanlanmış bir worker ile kayıtları tarayın. Her claim için yeni bir UUID üretin. Kısa bir veritabanı transaction’ında uygun bir satırı alın, lease süresini ve token’ı ayarlayın ve Kafka’ya bağlanmadan önce transaction’ı commit edin. UUID’yi sorgu parametresine bağlayın. Aşağıdaki PostgreSQL sorgusu, aynı aggregate’in sonraki yayımlanmamış olaylarının öne geçmesini engellerken uygun ilk satırı atomik olarak claim eder:

```sql
WITH candidate AS (
  SELECT o.event_id
  FROM outbox_event o
  WHERE o.published_at IS NULL
    AND o.next_attempt_at <= now()
    AND (o.locked_until IS NULL OR o.locked_until < now())
    AND NOT EXISTS (
      SELECT 1 FROM outbox_event earlier
      WHERE earlier.aggregate_id = o.aggregate_id
        AND earlier.published_at IS NULL
        AND earlier.aggregate_sequence < o.aggregate_sequence
    )
  ORDER BY o.created_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED
)
UPDATE outbox_event o
SET locked_until = now() + interval '30 seconds', lease_id = ?
FROM candidate c
WHERE o.event_id = c.event_id
RETURNING o.*;
```

Bu sorguyu kısa bir transaction içinde çalıştırın ve Kafka’ya bağlanmadan önce lease’i commit edin. Lease, sınırlandırılmış gönderim zaman aşımından uzun olmalı; uzun işlerde güncel token koşuluyla yenilenmelidir. PostgreSQL’in [`SELECT` belgeleri](https://www.postgresql.org/docs/current/sql-select.html) satır kilitleme seçeneklerini açıklar.

Alınan payload’ı aggregate kimliğini key yaparak gönderin, ardından yeni bir veritabanı transaction’ında satırı yayımlandı olarak işaretleyin:

```java
kafkaTemplate.send("orders.events", event.aggregateId().toString(), event.payload())
        .get(10, TimeUnit.SECONDS);
int updated = outboxRepository.markPublished(event.eventId(), event.leaseId());
if (updated == 0) {
    throw new IllegalStateException("outbox lease lost after send");
}
```

`markPublished` metodunu koşullu güncellemeyle uygulayın ve etkilenen satır sayısını kontrol edin. Sırasıyla olay kimliğini ve claim UUID’sini bağlayın:

```sql
UPDATE outbox_event
SET published_at = now(), locked_until = NULL, lease_id = NULL
WHERE event_id = ? AND lease_id = ? AND published_at IS NULL;
```

Zaman aşımında veya gönderim hatasında satırı yayımlanmadı durumda bırakın; `attempts`, `next_attempt_at` ve lease alanlarını aynı olay kimliği ve lease token koşuluyla güncelleyin ve üst sınırı olan üstel geri çekilme kullanın. Sıfır satır, claim’in başka bir worker’a geçtiğini veya tamamlandığını gösterir; eski worker yeni durumu değiştirmemelidir. Başarısız gönderimi yayımlanmış olarak işaretlemeyin. Kafka kaydı kabul ettiği hâlde röle veritabanı güncellemesinden önce çökerse aynı olayı yeniden gönderir; bu beklenen bir tekrardır. İşlenemeyen bir olay kendi aggregate’inin sonraki olaylarını bloke eder. Sessizce atlamak yerine alarm verin, olayı düzeltin veya açıkça yeniden oynatın. Spring Kafka’nın [hata işleme belgelerinde](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html) listener hata işleyicileri ve geri çekilme seçenekleri açıklanır.

## 🧪 Adım 4: Tüketiciyi İdempotent Yapın ve Sırayı Koruyun

Olay kimliğini benzersiz kılan bir inbox tablosu oluşturun. Tüketici tarafındaki tek bir veritabanı transaction’ında önce kimliği ekleyin; yalnızca ekleme başarılıysa yerel iş etkisini uygulayın. Çakışan tekrar no-op olur.

```sql
CREATE TABLE processed_event (
  event_id UUID PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

```java
@KafkaListener(topics = "orders.events", groupId = "billing")
public void onEvent(String json) throws JsonProcessingException {
    EventEnvelope event = objectMapper.readValue(json, EventEnvelope.class);
    transactionTemplate.executeWithoutResult(status -> {
        int inserted = jdbc.update("""
            INSERT INTO processed_event(event_id) VALUES (?)
            ON CONFLICT DO NOTHING
            """, event.eventId());
        if (inserted == 1) billingService.apply(event);
    });
}
```

Inbox eklemesi ve iş etkisi aynı veritabanı transaction’ında olmalıdır. Record acknowledgement yapılandırmasıyla listener yalnızca transaction commit edildikten sonra dönmeli; handler veya commit hatasında offset onaylanmamalıdır. Yinelenen olay kimliği iş etkisini atlar. Aggregate kimliğini Kafka record key’i yapın: aynı key’e sahip kayıtlar aynı partition’a gider ve Kafka bu partition’daki eklenme sırasını korur. Aggregate başına aynı anda tek röle olayı işleyin ve sıra numarasını doğrulayın; boşluk varsa sonraki olayı erteleyin. Lease, lease süresini aşan eski bir gönderimi tek başına engelleyemez. Bu nedenle röle devretmelerinde sıkı sıralama için sahiplik fencing’i veya sabit, tek-yayıncılı shard’lar da gerekir. Topic partition sayısını değiştirmek key’leri farklı partition’lara yönlendirebilir. Kafka’nın [teslimat semantiği belgeleri](https://kafka.apache.org/documentation/#semantics), broker garantileriyle uygulama seviyesinde işlemeyi birbirinden ayırır.

## 🧪 Adım 5: Hata Durumlarını Doğrulayın ve Outbox’ı İşletin

Bu parçalar tam bir uygulama değildir: önce envelope, repository, zamanlanmış röle, yeniden deneme güncellemeleri ve tüketicinin iş etkisini kendi projenizde uygulayın. Ardından o uygulamanın testlerini `./mvnw test` (veya `./gradlew test`) ile çalıştırın. Başarısız sipariş transaction’ının iki kaydı da bırakmadığını; Kafka kapalıyken commit edilmiş siparişlerin yayımlanmamış outbox satırları olarak kaldığını; Kafka açılınca rölenin bunları yayımladığını ve broker onayından sonra rölenin kapatılması tekrar oluştursa da inbox’ın iş etkisini bir kez uyguladığını kontrol edin. Ayrıca bir lease’in süresini doldurup satırı yeni token ile alın; eski token’ın güncellemesinin sıfır satır etkilediğini, yeni sahibin ise kaydı yayımlandı olarak işaretleyebildiğini doğrulayın. Her sonuç için test çıktısını ve veritabanı kayıtlarını inceleyin.

En eski yayımlanmamış satırın yaşını, yeniden deneme sayılarını, lease süre aşımlarını ve consumer lag değerini izleyin. Yayımlanmış satırları yalnızca replay ve denetim saklama süreniz sona erdikten sonra silin; uzun kilitlerden kaçınmak için küçük gruplar kullanın. Örneğin saklama sınırından eski en fazla 1.000 satırı CTE ile seçip bu kimlikleri silin ve hiç satır kalmayana kadar tekrarlayın. Olay payload’larını sürümleyin ve şema değişikliklerinin çalışan tüketiciler tarafından okunabildiğinden emin olun.

---

## 🏁 Sonuç

Outbox, iş durumunu ve olay kaydını birlikte commit ederek veritabanı-Kafka çift yazma boşluğunu kapatır; lease kullanan bir röle, kararlı aggregate key’i ve transaction’lı inbox tekrarları yönetilebilir kılar, ancak uçtan uca tam olarak bir kez teslimat vaat etmez. Üretime almadan önce metrik ve alarmlar ekleyin, röle devretme ve işlenemeyen olay kurtarmasını test edin, olay saklama ve yeniden oynatma politikasını belgeleyin.
