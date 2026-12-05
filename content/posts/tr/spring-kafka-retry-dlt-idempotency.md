---
title: 'Güvenilir Spring Kafka Consumer’ları: Retry, Dead Letter Topic ve Idempotency'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Sınırlı retry, izlenen bir dead-letter topic ve tekrar teslimatı güvenli kılan veritabanı inbox’ı ile Spring Kafka consumer’ı kurun.'
thumbnail: '/images/spring-kafka-retry-dlt-idempotency-thumbnail.webp'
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

Bir consumer kaydı aldıktan sonra hata verebilir; consumer yeniden başladığında veya offset commit edilmediğinde Kafka aynı kaydı tekrar teslim edebilir. Güvenilir bir tasarım hangi hataların yeniden deneneceğine, denemeleri tükenen kayıtların nereye gönderileceğine ve yinelenen teslimatın iş etkilerini nasıl tekrarlamayacağına karar verir. Bu eğitimde bu parçaları Spring Kafka record listener’ı etrafında kuracağız.

## 🌟 Genel Bakış

JSON sipariş olaylarını tüketecek, geçici hataları iki kez yeniden deneyecek ve hâlâ başarısız olan kayıtları `orders.events-dlt` topic’ine yayımlayacağız. PostgreSQL inbox tablosu, her olayın kimliğini faturalandırma yazımıyla aynı veritabanı transaction’ında saklayacak. Böylece veritabanı commit edildikten sonra consumer Kafka offset’ini commit edemeden dursa bile tekrar teslimat zararsız kalacak.

Örnekte blocking retry kullanılıyor: consumer thread’i bekleme sırasında durur; bu yüzden başarısız kaydın partition’ındaki sonraki kayıtlar ilerleyemez. Aynı thread’e atanmış diğer partition’lar da gecikebilir. Uzun gecikmelerde Spring Kafka, `@RetryableTopic` ile non-blocking retry topic’lerini destekler; bu topic’ler aynı key’e ait olayların işlenme sırasını değiştirebilir. Bkz. [Spring Kafka retry topic referansı](https://docs.spring.io/spring-kafka/reference/retrytopic.html).

## 📋 Gereksinimler

- `spring-kafka`, Spring JDBC, PostgreSQL sürücüsü ve Jackson içeren bir Spring Boot uygulaması. Uyumlu kütüphane sürümlerini ayrıca sabitlemek yerine Spring Boot dependency management kullanın.
- `localhost:9092` adresinden erişilebilen Kafka ve veritabanı ile uygulama kimlik bilgilerine sahip PostgreSQL.
- `orders.events` ve `orders.events-dlt` topic’leri. Varsayılan dead-letter hedefinde Spring kaynak partition’ını koruduğu için DLT, kaynak topic kadar partition’a sahip olmalıdır.
- Java record’ları, SQL transaction’ları, Kafka consumer group’ları ve projenizin standart test komutunu kullanma bilgisi.

Spring Boot, Kafka ayarlarını `spring.kafka.*` altında bağlar ve bir `CommonErrorHandler` bean’ini otomatik yapılandırdığı listener factory’ye ekler. [Spring Boot Kafka referansı](https://docs.spring.io/spring-boot/reference/messaging/kafka.html) bu davranışları açıklar.

## 🛠️ Adım 1: Consumer ve Producer Temellerini Ayarlayın

Bu küçük örnekte hem JSON payload hem de key için string kullanın. Kafka client’ının otomatik offset commit etmesini kapatın; zamanlayıcıya bağlı client yerine offset commit’lerini listener container yönetsin. Listener içindeki veritabanı transaction’ı, listener dönmeden önce tamamlanmalıdır.

```properties filename="application.properties"
spring.kafka.bootstrap-servers=localhost:9092
spring.kafka.consumer.group-id=billing-v1
spring.kafka.consumer.enable-auto-commit=false
spring.kafka.consumer.key-deserializer=org.apache.kafka.common.serialization.StringDeserializer
spring.kafka.consumer.value-deserializer=org.apache.kafka.common.serialization.StringDeserializer
spring.kafka.producer.key-serializer=org.apache.kafka.common.serialization.StringSerializer
spring.kafka.producer.value-serializer=org.apache.kafka.common.serialization.StringSerializer
```

Üretim broker adreslerini ve kimlik bilgilerini dağıtım yapılandırması veya secret manager üzerinden verin. Tutarlı yönlendirme için key olarak sipariş ya da aggregate kimliğini kullanın; key tek başına işlemeyi idempotent yapmaz.

## 🛠️ Adım 2: Retry Sayısını Sınırlandırın ve Recovery Yapılandırın

`DefaultErrorHandler` bean’ini Boot tarafından yönetilen listener container’a bağlayın. `FixedBackOff(1_000L, 2L)`, ilk teslimattan sonra iki retry, yani toplam üç listener denemesi demektir. Burada `IllegalArgumentException` ile gösterilen geçersiz payload yeniden denenmez; aynı byte’ları tekrar işlemek sorunu düzeltemez.

```java filename="KafkaErrorConfiguration.java"
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.FixedBackOff;

@Configuration
public class KafkaErrorConfiguration {
    @Bean
    DefaultErrorHandler kafkaErrorHandler(KafkaTemplate<Object, Object> template) {
        DeadLetterPublishingRecoverer recoverer =
                new DeadLetterPublishingRecoverer(template);
        recoverer.setFailIfSendResultIsError(true);

        DefaultErrorHandler handler =
                new DefaultErrorHandler(recoverer, new FixedBackOff(1_000L, 2L));
        handler.addNotRetryableExceptions(IllegalArgumentException.class);
        return handler;
    }
}
```

Recoverer, `<kaynak-topic>-dlt` hedefine yayımlar ve varsayılan olarak özgün partition’ı kullanır. Gönderim sonucunun başarılı olmasını zorunlu kılmak önemlidir: DLT’ye gönderim başarısız olursa recovery de başarısız sayılmalı; kaynak kayıt sessizce ilerlemek yerine yeniden teslim edilmeye uygun kalmalıdır. Spring Kafka, özgün kaydın header’larını ve hata ayrıntılarını dead-letter kaydına ekler. Bu header’ları inceleyin ve hassas payload’ları herkese açık log’lara yazmaktan kaçının. [Hata işleme referansı](https://docs.spring.io/spring-kafka/reference/kafka/annotation-error-handling.html) retry sınıflandırmasını ve DLT gönderimini açıklar. Buradaki gönderim sonucu kontrolü Spring Kafka 2.7’den beri kullanılabilir; daha eski ve Boot tarafından yönetilen bir sürümde eşdeğer davranışı doğrulayın.

Geçici veritabanı kesintisi gibi hatalar yapılandırılmış retry’ları kullanabilir. Kalıcı iş reddini, bozuk girdiyi veya eksik zorunlu alanı yeniden denemeyin. Her istisnayı geçici olarak sınıflandırmak yerine bu durumlar için ayrı exception sınıfları tanımlayın. Blocking bekleme uzarsa aynı partition’daki başarısız kaydın arkasındaki kayıtlar da bekler.

## 🛠️ Adım 3: Inbox ile İş Etkisini Aynı Transaction’da Commit Edin

Producer tarafından üretilen ve olay yeniden yayımlandığında ya da replay edildiğinde korunan kararlı bir `eventId` kullanın. Inbox satırı ve iş yazımı tek bir PostgreSQL transaction’ında olmalıdır. Yazımlardan biri başarısız olursa ikisi de rollback edilir ve Kafka kaydı güvenle tekrar teslim edebilir.

```sql filename="schema.sql"
CREATE TABLE processed_event (
  event_id UUID PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE billing_entry (
  event_id UUID PRIMARY KEY REFERENCES processed_event(event_id),
  order_id UUID NOT NULL,
  amount_cents BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Aşağıdaki listener önce olay kimliğini ekler. PostgreSQL’de `ON CONFLICT DO NOTHING`, tekrar teslimatta update count olarak sıfır döndürür; bu durumda faturalandırma yazımını atlayın. Bu örnekte transaction sınırını açıkça göstermek için `TransactionTemplate` kullanılıyor.

```java filename="OrderEventListener.java"
import java.util.UUID;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
public class OrderEventListener {
    private final ObjectMapper objectMapper;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactionTemplate;

    public OrderEventListener(ObjectMapper objectMapper, JdbcTemplate jdbc,
                              TransactionTemplate transactionTemplate) {
        this.objectMapper = objectMapper;
        this.jdbc = jdbc;
        this.transactionTemplate = transactionTemplate;
    }

    @KafkaListener(topics = "orders.events")
    public void onMessage(String payload) {
        OrderCreated event;
        try {
            event = objectMapper.readValue(payload, OrderCreated.class);
        } catch (JsonProcessingException exception) {
            throw new IllegalArgumentException("Invalid OrderCreated payload", exception);
        }

        transactionTemplate.executeWithoutResult(status -> {
            int inserted = jdbc.update("""
                INSERT INTO processed_event(event_id) VALUES (?)
                ON CONFLICT DO NOTHING
                """, event.eventId());
            if (inserted == 1) {
                jdbc.update("""
                    INSERT INTO billing_entry(event_id, order_id, amount_cents)
                    VALUES (?, ?, ?)
                    """, event.eventId(), event.orderId(), event.amountCents());
            }
        });
    }

    public record OrderCreated(UUID eventId, UUID orderId, long amountCents) {}
}
```

SQL, JSON property adları ve record alanları producer’ın olay sözleşmesiyle aynı olmalıdır. Birden çok servis olaya bağımlı hâle gelmeden önce şema doğrulaması ve sürümlü bir envelope ekleyin. Bu transaction yalnızca aynı PostgreSQL veritabanındaki yazımları korur. İşleme harici bir ödeme ya da HTTP servisini çağırmak zorundaysa kararlı olay kimliğini o servise idempotency key olarak gönderin veya aynı transaction’da başka bir outbox kaydı yazın.

## 🧪 Adım 4: Hata Durumlarını Doğrulayın

Listener’ı container üzerinden veya gerçek Kafka broker’ı kullanan bir entegrasyon testiyle doğrulayın. `onMessage` için doğrudan birim testi inbox davranışını sınar; ancak container retry sayısını, DLT yönlendirmesini ya da offset işleyişini kanıtlamaz.

- Geçici bir veritabanı işlemini iki kez başarısız, sonra başarılı yapın. Üç teslimat, bir `processed_event` satırı, bir `billing_entry` satırı ve DLT kaydı olmamasını bekleyin.
- Her denemede retry edilebilir bir runtime exception fırlatın. Üç teslimattan sonra `orders.events-dlt` üzerinde özgün event ID, key, payload ve tanılama header’larını içeren tek kayıt bekleyin.
- Bozuk JSON gönderin. `IllegalArgumentException` hâline geldiği için retry gecikmesini atlamasını ve ardından DLT’ye ulaşmasını bekleyin.
- Veritabanı transaction’ı commit edildikten sonra, Kafka offset’i commit edilmeden consumer’ı durdurun. Yeniden başlatınca tekrar teslimat olmalı, fakat ikinci bir billing kaydı oluşmamalıdır.
- DLT gönderimini başarısız kılın. Recovery başarılı sayılmamalı; kaynak kaydın sessizce onaylanmadığını doğrulayın.

Yalnızca uygulama log’larını değil, veritabanını ve DLT’yi de inceleyin. Idempotency ancak yinelenen teslimat iş satırı sayısını değiştirmiyorsa doğrulanmış olur. Ayrıca ikinci SQL ifadesi başarısız olduğunda inbox eklemesinin rollback edildiğini kontrol edin; aksi durumda sonraki teslimat yanlış biçimde elenebilir.

## 🧪 Adım 5: DLT’yi Bilinçli İşletin ve Replay Edin

DLT’ye gelen kayıtlar, en eski DLT kaydı, retry sayıları, consumer lag ve başarısız recovery gönderimleri için alarm kurun. DLT bir karantina ve inceleme kuyruğudur; iş olayının işlendiğinin kanıtı değildir. Her DLT’nin sahibini, saklama süresini ve hangi verilerin replay edilebileceğini belirleyin.

Replay öncesinde özgün topic, partition, offset, key, event ID, payload ve exception header’larını inceleyin. Temel nedeni giderin ve ardından denetim kaydı tutan bir operatör veya replay job’ı üzerinden yeniden yayımlayın. Amaç aynı iş olayını yeniden yürütmekse event ID’yi koruyun; inbox böylece commit edilmiş etkileri bastırır. Payload’ın düzeltilmesi gerekiyorsa yeni bir ID ile yeni olay oluşturun ve başarısız olaya açık bir bağlantı ekleyin. Hatalı bir kaydı retry sınırı olmadan kaynak topic ile DLT arasında tekrar tekrar taşımayın.

Blocking retry, kayıt tekrar denenirken kaynak partition’ını beklettiği için o partition’daki işleme sırasını korur; ancak throughput’u düşürür. Recovery insan müdahalesi veya uzun bekleme gerektiriyorsa retry topic’leri kullanın ve sıralama davranışını belgeleyin ya da açık sıra denetimleri olan ayrı bir workflow kurun. Tek veritabanı transaction’ının ötesinde teslimat garantileri için outbox veya başka bir kalıcı devir mekanizması kullanın; Kafka teslimat ayarları veritabanı ile uzak servisin atomik commit etmesini sağlayamaz. Apache Kafka’nın [teslimat semantiği kılavuzu](https://kafka.apache.org/documentation/#semantics), broker seviyesindeki garantileri ve sınırlarını açıklar.

---

## 🏁 Sonuç

Sınırlı retry geçici hatalara düzelme fırsatı verir, DLT müdahale gerektiren kayıtları korur ve transaction’lı inbox yerel veritabanı etkileri için Kafka tekrar teslimatını güvenli kılar. Üretime geçmeden önce DLT gönderim hatasını ve veritabanı commit’i sonrasındaki consumer çökmesini test edin; ardından sahipliği, alarmları, saklama süresini ve incelemeli replay prosedürünü belgeleyin.
