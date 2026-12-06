---
title: 'Spring Boot’ta Testcontainers ile PostgreSQL ve Kafka Entegrasyon Testleri'
publishedDate: '2026-11-26'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Spring Boot testlerinde geçici PostgreSQL ve Kafka konteynerleri çalıştırın, adreslerini uygulamaya bağlayın ve gerçek veri yazma ile mesaj teslimini doğrulayın.'
thumbnail: '/images/spring-boot-testcontainers-database-kafka-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
  - id: 'database'
    name: 'Veritabanı'
    color: 'cyan'
---

Mock'lar bir servisin kararlarını doğrulayabilir; ancak uygulamanın test dışında kullanacağı PostgreSQL sürücüsü ve Kafka broker'ıyla gerçekten başlayıp başlamadığını göstermez. Testcontainers bu bağımlılıkları geçici Docker konteynerlerinde çalıştırır; böylece entegrasyon testi geliştiricilerin ortak veritabanına ihtiyaç duymadan gerçek bağlantıları sınar. Bu rehber iki servisi Spring Boot'a bağlayıp veritabanına yazma ve Kafka dinleyicisine mesaj teslimini doğrular.

## 🌟 Bu Test Neyi Kanıtlar?

Test, PostgreSQL ve Kafka'yı test sınıfı boyunca bir kez çalıştırır, çalışma anındaki adreslerini Spring'e kaydeder ve uygulama bağlamını yükler. Ardından `JdbcTemplate` ile bir satır yazıp okur, Kafka'ya kayıt gönderir ve Spring dinleyicisinin bunu almasını bekler. Bu kontroller bağlantı ve protokol entegrasyonunu kapsar; odaklı birim testlerinin veya üretim şeması ve iş kurallarını sınayan testlerin yerini tutmaz.

Spring Boot'un [Testcontainers desteği](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html), desteklenen konteyner türleri için servis bağlantıları sunar. Bu rehber, her iki servis için de `@DynamicPropertySource` kullanır; böylece tüm bağlantı ayarları görünür kalır ve anlaşılır bir başlangıç noktası sağlanır. Aşağıda PostgreSQL için servis bağlantısı alternatifi de gösteriliyor.

## 📋 Gereksinimler

- Normal bağımlılık yönetimi ve bir test kaynak dizini bulunan Spring Boot uygulaması.
- Java, Maven Wrapper (`./mvnw`) ve test sürecinin erişebildiği, çalışır durumda Docker uyumlu bir ortam.
- Testcontainers Kafka modülünün desteklediği bir PostgreSQL imaj başvurusu ve bir Kafka imaj başvurusu. Bunları `TEST_POSTGRES_IMAGE` ve `TEST_KAFKA_IMAGE` değişkenlerine atayın; hareketli `latest` etiketi yerine ekibinizin onayladığı etiketleri veya digest'leri kullanın.
- 3. adımda gösterilen Kafka konusunu oluşturup dinleyiciyi başlatabilen bir test uygulama bağlamı.

## 🛠️ Adım 1: Test Bağımlılıklarını Ekleyin

JDBC ve Kafka'yı sağlayan uygulama bağımlılıklarını koruyun, ardından test kapsamlı modülleri ekleyin. Spring Boot bağımlılık yönetimi BOM'unuz bu bileşenleri yönetiyorsa açık sürüm yazmayın. Aksi durumda mevcut Spring Boot ve Java sürümleriyle uyumlu bir Testcontainers BOM'u içe aktarın; modüllerin bağımsız sürümlerini karıştırmayın.

```xml
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-jdbc</artifactId>
</dependency>
<dependency>
  <groupId>org.postgresql</groupId>
  <artifactId>postgresql</artifactId>
  <scope>runtime</scope>
</dependency>
<dependency>
  <groupId>org.springframework.kafka</groupId>
  <artifactId>spring-kafka</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-test</artifactId>
  <scope>test</scope>
</dependency>
<dependency>
  <groupId>org.testcontainers</groupId>
  <artifactId>junit-jupiter</artifactId>
  <scope>test</scope>
</dependency>
<dependency>
  <groupId>org.testcontainers</groupId>
  <artifactId>postgresql</artifactId>
  <scope>test</scope>
</dependency>
<dependency>
  <groupId>org.testcontainers</groupId>
  <artifactId>kafka</artifactId>
  <scope>test</scope>
</dependency>
```

Testcontainers'ın [JUnit Jupiter](https://java.testcontainers.org/test_framework_integration/junit_5/), [PostgreSQL](https://java.testcontainers.org/modules/databases/postgres/) ve [Kafka](https://java.testcontainers.org/modules/kafka/) kılavuzları modülleri ve konteyner API'lerini açıklar. Spring Boot'un `@ServiceConnection` özelliğini PostgreSQL için kullanmak isterseniz test kapsamına `spring-boot-testcontainers` modülünü de ekleyin.

## 🛠️ Adım 2: Konteynerleri Başlatıp Adreslerini Kaydedin

Spring Boot uygulamanızın bulunduğu test paketinde `InfrastructureIntegrationTest` sınıfını oluşturun. İmaj başvuruları ortam değişkenlerinden gelir; böylece CI bunları merkezi olarak sabitleyebilir. `@Container` alanları statiktir: Testcontainers'ın JUnit eklentisi konteynerleri bu sınıfın testlerinden önce başlatır ve sınıf tamamlanınca durdurur.

```java
@SpringBootTest
@Testcontainers
@Import(InfrastructureIntegrationTest.KafkaTestConfiguration.class)
class InfrastructureIntegrationTest {
  private static DockerImageName image(String variable) {
    return DockerImageName.parse(Objects.requireNonNull(
        System.getenv(variable), variable + " must name a pinned image"));
  }

  @Container
  static final PostgreSQLContainer<?> postgres =
      new PostgreSQLContainer<>(image("TEST_POSTGRES_IMAGE"));

  @Container
  static final KafkaContainer kafka = new KafkaContainer(image("TEST_KAFKA_IMAGE"));

  @DynamicPropertySource
  static void infrastructureProperties(DynamicPropertyRegistry properties) {
    properties.add("spring.datasource.url", postgres::getJdbcUrl);
    properties.add("spring.datasource.username", postgres::getUsername);
    properties.add("spring.datasource.password", postgres::getPassword);
    properties.add("spring.kafka.bootstrap-servers", kafka::getBootstrapServers);
    properties.add("spring.kafka.producer.key-serializer",
        () -> StringSerializer.class.getName());
    properties.add("spring.kafka.producer.value-serializer",
        () -> StringSerializer.class.getName());
    properties.add("spring.kafka.consumer.key-deserializer",
        () -> StringDeserializer.class.getName());
    properties.add("spring.kafka.consumer.value-deserializer",
        () -> StringDeserializer.class.getName());
    properties.add("spring.kafka.consumer.group-id", () -> "integration-tests");
    properties.add("spring.kafka.consumer.auto-offset-reset", () -> "earliest");
  }
```

İki konteyner sınıfı, `DockerImageName`, `@Container`, `@Testcontainers`, `@DynamicPropertySource`, `DynamicPropertyRegistry` ve Kafka'nın metin serileştirici sınıfları için import ekleyin. Konteyner portları çalışma anında eşlendiğinden `localhost:5432` veya Kafka portunu sabitlemeyin. Özellik sağlayıcıları Spring bağlamı oluşturulurken, konteynerler başladıktan sonra değerlendirilir.

Spring Boot'un PostgreSQL bağlantı ayrıntılarını sağlaması için `spring-boot-testcontainers` ekleyin, `@ServiceConnection` import edip PostgreSQL alanını bu anotasyonla işaretleyin:

```java
  @Container
  @ServiceConnection
  static final PostgreSQLContainer<?> postgres =
      new PostgreSQLContainer<>(image("TEST_POSTGRES_IMAGE"));
```

Bu seçenekte üç `spring.datasource.*` kaydını kaldırın; Kafka'yı `@DynamicPropertySource` ile bağlayın. Seçtiğiniz PostgreSQL konteynerini servis bağlantısı olarak tanıyan bir Spring Boot sürümü kullanın.

## 🧪 Adım 3: Test İçin Kafka Konusu ve Dinleyicisi Tanımlayın

Bu üyeleri test sınıfının içine ekleyin. Spring Boot'un Kafka otomatik yapılandırması kayıtlı broker adresini kullanır; `NewTopic` bean'i ise Kafka yönetim bileşeninden konuyu oluşturmasını ister. Dinleyici gelen değerleri bloklayan bir kuyruğa ekler; test böylece keyfi süre beklemek yerine asenkron teslimatı zaman aşımıyla sınayabilir.

```java
  @TestConfiguration
  static class KafkaTestConfiguration {
    @Bean
    NewTopic integrationProbeTopic() {
      return TopicBuilder.name("integration-probe")
          .partitions(1).replicas(1).build();
    }

    @Bean
    ProbeListener probeListener() {
      return new ProbeListener();
    }
  }

  static class ProbeListener {
    private final BlockingQueue<String> messages = new LinkedBlockingQueue<>();

    @KafkaListener(topics = "integration-probe")
    void receive(String value) {
      messages.add(value);
    }
  }
```

`NewTopic`, `TopicBuilder`, `@KafkaListener` ve kuyruk türlerini import edin. Test bağlamında Spring Kafka'nın dinleyici altyapısının bulunduğundan emin olun. Ayrı bir konu ve tüketici grubu örneği izole eder; broker'ı paralel testlerin paylaştığı üretim benzeri testlerde çakışmayacak adlar seçin.

## 🧪 Adım 4: Gerçek PostgreSQL Yazma ve Okuma İşlemini Doğrulayın

Test sınıfına `JdbcTemplate` enjekte edip bu testi ekleyin. Geçici tablo örneği kendi başına çalıştırmayı kolaylaştırır; gerçek uygulamada uygulamanın kullandığı migration ve şemayla çalışan bir repository çağırmak daha anlamlıdır.

```java
  @Autowired
  JdbcTemplate jdbc;

  @Test
  void writesAndReadsFromPostgres() {
    jdbc.execute("create table integration_probe (id bigserial primary key, payload text not null)");
    jdbc.update("insert into integration_probe(payload) values (?)", "stored-by-postgres");

    String stored = jdbc.queryForObject(
        "select payload from integration_probe", String.class);

    assertEquals("stored-by-postgres", stored);
  }
```

Bu assertion Spring'in konteynerden JDBC adresini ve kimlik bilgilerini aldığını, gerçek bağlantı açıp SQL çalıştırdığını ve saklanan değeri okuyabildiğini kanıtlar. Başlangıç başarısız olursa testi bellek içi veritabanına çevirmeden önce konteyner günlüklerini ve JDBC sürücüsü bağımlılığını inceleyin.

## 🧪 Adım 5: Kafka'ya Mesaj Gönderip Teslimatı Doğrulayın

`KafkaTemplate<String, String>` ve `ProbeListener` alanlarını enjekte edin. Gönderim sonucunu bekleyin, ardından dinleyici kuyruğunu sınırlı süreyle yoklayın:

```java
  @Autowired
  KafkaTemplate<String, String> kafkaTemplate;

  @Autowired
  ProbeListener probeListener;

  @Test
  void deliversRecordToSpringKafkaListener() throws Exception {
    String value = UUID.randomUUID().toString();
    kafkaTemplate.send("integration-probe", value).get(10, TimeUnit.SECONDS);

    assertEquals(value, probeListener.messages.poll(10, TimeUnit.SECONDS));
  }
}
```

Gönderim future'ı producer işleminin tamamlandığını; kuyruk assertion'ı ise broker'ın kaydı Spring dinleyicisine ilettiğini ayrı ayrı kanıtlar. Zaman aşımı derlemenin sonsuza kadar beklemesi yerine testi başarısız kılar. Üretimdeki akışınız için test dinleyicisinin yalnızca bir metin aldığını değil, gerçek olayı yayımlayıp tüketici tarafındaki veritabanı güncellemesi gibi sonucu doğrulayın. Spring Kafka'nın [test araçları](https://docs.spring.io/spring-kafka/reference/testing.html) tüketici ve gömülü broker testleri için ek seçenekler sunar.

## 🛠️ Adım 6: Yerelde ve CI'da Çalıştırın

`TEST_POSTGRES_IMAGE` ve `TEST_KAFKA_IMAGE` değişkenlerini CI ortamında kullanılan sabitlenmiş imaj başvurularına ayarlayıp şu komutu çalıştırın:

```bash
./mvnw -Dtest=InfrastructureIntegrationTest test
```

Beklenen sonuç, veritabanı assertion'ının geçmesi ve Kafka dinleyicisinin gönderilen değeri almasıdır. Test sürecinin Docker erişimine ve seçilen imajları indirme iznine ihtiyacı vardır; imajlar önbellekteyse tekrar indirme gerekmez. CI'da Maven başlamadan önce Docker uyumlu ortamı hazırlayın ve erişilemiyorsa işi başarısız sayın; bu entegrasyon testlerini sessizce atlamayın.

Statik `@Container` alanları yalnızca bu test sınıfının yaşam döngüsüne bağlıdır. Birden çok test sınıfı aynı önbelleğe alınmış Spring bağlamını paylaşıyorsa, sınıf kapsamlı konteyner bağlam bağlantı bilgilerini kullanırken kapanabilir. Uçtan uca kontrolleri tek sınıfta tutun veya konteyner ömrünü önbelleğe alınmış bağlamla eşleştirmek için Spring tarafından yönetilen bean'ler ve servis bağlantıları kullanın. Spring Boot'un [`@ServiceConnection` kılavuzu](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html#testing.testcontainers.service-connections), desteklenen konteyner türleri için yönetilen alternatifi açıklar. PostgreSQL konteynerine `@ServiceConnection` eklemek veritabanı bağlantı ayrıntılarını sağlar; Testcontainers modülünüzle daha iyi eşleşiyorsa Kafka'yı `@DynamicPropertySource` üzerinden bağlamaya devam edebilirsiniz.

---

## 🏁 Sonuç

Test artık mock'ların kanıtlayamadığı bağlantıları doğrular: Spring gerçek PostgreSQL'e bağlanır, veriyi saklar ve gerçek Kafka broker'ı üzerinden Spring dinleyicisine kayıt gönderir. Üretime hazırlık için sıradaki adım, örnek tablo ve mesajı gerçek repository migration'ı ve alan olayıyla değiştirmek; ardından testi sabitlenmiş konteyner imajları ve Docker hazır olma kontrolleriyle CI'da çalıştırmaktır.
