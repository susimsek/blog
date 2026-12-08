---
title: 'Spring Boot ile Debezium Change Data Capture'
publishedDate: '2026-12-08'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-08'
summary: "PostgreSQL değişikliklerini Debezium ile yakalayın, Kafka'ya aktarın ve Spring Boot consumer ile snapshot, güncelleme ve silme olaylarını inceleyin."
thumbnail: '/images/spring-boot-change-data-capture-debezium-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
---

Uygulamaların çoğu zaman başka bir servis veritabanı satırını değiştirdiğinde buna tepki vermesi gerekir. Change data capture (CDC), commit edilmiş veritabanı değişikliklerini veritabanı günlüğünden okuyarak bir polling döngüsüne veya istek akışında Kafka'ya ek bir yazma işlemine olan ihtiyacı ortadan kaldırır. Bu yazıda PostgreSQL değişiklikleri Debezium ve Kafka Connect üzerinden bir Spring Boot consumer'a aktarılıyor.

## 🌟 Neler Oluşturacaksınız

Bir `orders` tablosu oluşturacak, PostgreSQL connector'ını kaydedecek ve değişiklik olaylarını bir Kafka listener üzerinden yazdıracaksınız. Örnek, her kaydı bir sipariş olarak ele almak yerine işlemi ve satır görüntülerini görebilmeniz için Debezium olay zarfını korur. Tam bir sipariş işleme sistemini değil, veri aktarımını gösterir.

## 📋 Gereksinimler

- Docker Hub ve Quay üzerinden imaj çekme iznine sahip Docker Engine ve Docker Compose.
- Bağımlılıklar için Maven Central veya yapılandırılmış bir Maven aynasına ağ erişimi.
- `curl` ve bir kabuk. Demoda PostgreSQL, Kafka, Connect, Maven ve Java için container kullanılır.
- Ana makinede kullanılabilir `5432`, `8083` ve `9092` portları.
- Temel PostgreSQL, Kafka ve Java bilgisi.

Bu, yalıtılmış bir yerel demodur. Şifrelenmemiş trafik, bir PostgreSQL superuser hesabı, örnek bir parola, tek bir broker ve kimlik doğrulaması olmayan bir Connect API kullanır. Bu portları güvenilmeyen bir ağa açmayın ve bu ayarları production ortamında kullanmayın. Yazının hazırlandığı ortamda Docker bulunmadığından tüm sistem çalıştırılmadı.

## 🛠️ Adım 1: PostgreSQL, Kafka ve Connect'i Başlatın

Demo için yeni ve boş bir dizin oluşturun. Kullanımda olmayan benzersiz bir Compose proje adı seçin; ayrı bir dizin projeleri tek başına yalıtmaz. Aşağıdaki iki terminalde de aynı adı tanımlayın ve başlatmadan veya temizlemeden önce `docker compose ls --all` ile kontrol edin. Örnek adı kendinize özgü küçük harfli bir adla değiştirin:

```bash
export CDC_PROJECT=cdc-demo-replace-with-unique-name
docker compose ls --all
```

Bu dizinde `compose.yaml` dosyasını oluşturun:

```yaml filename="compose.yaml"
services:
  kafka:
    image: quay.io/debezium/kafka:3.3
    ports:
      - '127.0.0.1:9092:9092'
    environment:
      CLUSTER_ID: oh-sxaDRTcyAr6pFRbXyzA
      NODE_ID: 1
      NODE_ROLE: combined
      KAFKA_CONTROLLER_QUORUM_VOTERS: 1@kafka:9093
      KAFKA_LISTENERS: PLAINTEXT://kafka:9092,CONTROLLER://kafka:9093
      KAFKA_ADVERTISED_LISTENERS: PLAINTEXT://kafka:9092
  postgres:
    image: postgres:16
    command: ['postgres', '-c', 'wal_level=logical']
    ports:
      - '127.0.0.1:5432:5432'
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: appdb
  connect:
    image: quay.io/debezium/connect:3.3
    ports:
      - '127.0.0.1:8083:8083'
    depends_on:
      - kafka
      - postgres
    environment:
      BOOTSTRAP_SERVERS: kafka:9092
      GROUP_ID: cdc-connect
      CONFIG_STORAGE_TOPIC: cdc_connect_configs
      OFFSET_STORAGE_TOPIC: cdc_connect_offsets
      STATUS_STORAGE_TOPIC: cdc_connect_statuses
```

Bu Kafka listener, ana makineden değil yalnızca Compose ağı içinden erişilebilen `kafka:9092` adresini duyurur. Spring uygulaması da bu ağa katılacaktır. Broker yapılandırması [Debezium PostgreSQL örneğini](https://github.com/debezium/debezium-examples/blob/main/tutorial/docker-compose-postgres.yaml) temel alır.

```bash
docker compose -p "$CDC_PROJECT" up -d
curl --fail http://localhost:8083/connectors
```

Connect'in başlaması biraz zaman alabilir. `curl` komutunu boş bir JSON dizisi dönene kadar yeniden deneyin. Hazır hale gelmezse `docker compose -p "$CDC_PROJECT" logs connect kafka postgres` çıktısını kontrol edin.

## 🛠️ Adım 2: Kaynak Tabloyu ve Topic'i Oluşturun

Connector'ı kaydetmeden önce primary key içeren bir tablo ve bir satır oluşturun. Bu satır ilk snapshot'ı gözlemlemenizi sağlar.

```bash
docker compose -p "$CDC_PROJECT" exec -T postgres psql -U postgres -d appdb <<'SQL'
CREATE TABLE public.orders (
  id bigint PRIMARY KEY,
  status text NOT NULL
);
INSERT INTO public.orders (id, status) VALUES (1, 'NEW');
SQL

docker compose -p "$CDC_PROJECT" exec kafka /kafka/bin/kafka-topics.sh \
  --bootstrap-server kafka:9092 --create \
  --topic shop.public.orders --partitions 1 --replication-factor 1
```

SQL komutları `CREATE TABLE` ve `INSERT 0 1` çıktısını, Kafka komutu ise topic'in oluşturulduğunu bildirmelidir. Tek partition kullanmak bu demoyu basit tutar, ancak broker yedekliliği sağlamaz.

## 🛠️ Adım 3: Connector'ı Kaydedin

Demo dizininde `connector.json` dosyasını oluşturun:

```json filename="connector.json"
{
  "name": "orders-connector",
  "config": {
    "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
    "database.hostname": "postgres",
    "database.port": "5432",
    "database.user": "postgres",
    "database.password": "postgres",
    "database.dbname": "appdb",
    "topic.prefix": "shop",
    "table.include.list": "public.orders",
    "plugin.name": "pgoutput",
    "slot.name": "orders_cdc_slot",
    "publication.name": "orders_cdc_publication",
    "publication.autocreate.mode": "filtered",
    "snapshot.mode": "initial",
    "key.converter": "org.apache.kafka.connect.json.JsonConverter",
    "key.converter.schemas.enable": "false",
    "value.converter": "org.apache.kafka.connect.json.JsonConverter",
    "value.converter.schemas.enable": "false"
  }
}
```

`pgoutput`, PostgreSQL'in logical decoding çıktı eklentisidir. Connector önce bir ilk snapshot alır, ardından bir replication slot ve publication kullanarak değişiklikleri akış halinde iletir. Tablo filtresi bu connector'ı `public.orders` ile sınırlar; varsayılan topic adı `shop.public.orders` olur. Burada JSON şemalarının devre dışı bırakılması Connect şema sarmalayıcısını kaldırır; Debezium'un `before`, `after` ve `op` alanlarını içeren zarfını kaldırmaz. Yapılandırma, yetkiler ve snapshot davranışı için [PostgreSQL connector belgelerine](https://debezium.io/documentation/reference/3.3/connectors/postgresql.html) bakın.

```bash
curl --fail -sS -X POST http://localhost:8083/connectors \
  -H 'Content-Type: application/json' --data @connector.json

curl --fail -sS http://localhost:8083/connectors/orders-connector/status
```

İlk istek connector'ı oluşturur. Durum yanıtında hem connector'ın hem de task'in `RUNNING` olduğunu kontrol edin; başlatma tamamlanana kadar yeniden deneyin. Bir task `FAILED` durumundaysa devam etmeden önce bildirilen hata izini ve Connect loglarını inceleyin. Başarılı bir kayıt yanıtı tek başına task'in çalıştığını kanıtlamaz.

## 🛠️ Adım 4: Spring Boot Consumer'ı Oluşturun

Demo dizininde `pom.xml` dosyasını oluşturun:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.7</version>
    <relativePath/>
  </parent>
  <groupId>example</groupId>
  <artifactId>cdc-consumer</artifactId>
  <version>1.0.0</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.kafka</groupId>
      <artifactId>spring-kafka</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-json</artifactId>
    </dependency>
  </dependencies>
  <build>
    <plugins>
      <plugin>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
      </plugin>
    </plugins>
  </build>
</project>
```

`src/main/java/example/CdcApplication.java` dosyasını oluşturun:

```java filename="CdcApplication.java"
package example;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class CdcApplication {
    public static void main(String[] args) {
        SpringApplication.run(CdcApplication.class, args);
    }
}
```

Listener için `src/main/java/example/listener/OrderChangeListener.java` dosyasını oluşturun:

```java filename="OrderChangeListener.java"
package example.listener;

import example.model.OrderChange;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
public class OrderChangeListener {
    @KafkaListener(topics = "shop.public.orders", groupId = "orders-demo")
    public void onChange(ConsumerRecord<String, OrderChange> record) {
        OrderChange change = record.value();
        if (change == null) {
            System.out.printf("key=%s tombstone%n", record.key());
            return;
        }
        System.out.printf("key=%s op=%s before=%s after=%s%n",
                record.key(), change.op(), change.before(), change.after());
    }

}
```

Model dosyalarını `src/main/java/example/model` altında oluşturun:

```java filename="Order.java"
package example.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record Order(Integer id, String status) {}
```

```java filename="OrderChange.java"
package example.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

@JsonIgnoreProperties(ignoreUnknown = true)
public record OrderChange(Order before, Order after, Operation op) {}
```

```java filename="Operation.java"
package example.model;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum Operation {
    @JsonProperty("r") READ,
    @JsonProperty("c") CREATE,
    @JsonProperty("u") UPDATE,
    @JsonProperty("d") DELETE,
    @JsonProperty("t") TRUNCATE,
    @JsonProperty("m") MESSAGE
}
```

`src/main/resources/application.yml` dosyasını oluşturun:

```yaml filename="application.yml"
spring:
  kafka:
    bootstrap-servers: kafka:9092
    consumer:
      auto-offset-reset: earliest
      key-deserializer: org.apache.kafka.common.serialization.StringDeserializer
      value-deserializer: org.springframework.kafka.support.serializer.JsonDeserializer
      properties:
        spring.json.value.default.type: example.model.OrderChange
        spring.json.use.type.headers: false
        spring.json.trusted.packages: example.model
```

Spring Kafka'nın JSON deserializer'ı Debezium zarfını `OrderChange` modeline dönüştürür; `Order` ise bu tablonun sütunlarını temsil eder. `Operation`, truncate ve message dahil Debezium işlem kodlarını okunabilir enum değerlerine eşler. Bilinmeyen bir kod sessizce kabul edilmez, deserialization hatası oluşur; üretimde hata yönetimini ve şema değişikliklerini planlayın. Key JSON metni olarak kalır; `source` gibi kullanılmayan zarf alanları yok sayılır. Bu modeller evrensel Debezium modelleri değil, üretilen şemaya özgüdür. Bkz. [Debezium olay alanları](https://debezium.io/documentation/reference/3.3/connectors/postgresql.html) ve [Spring Kafka JSON serileştirme belgeleri](https://docs.spring.io/spring-kafka/reference/kafka/serdes.html).

İkinci bir terminalde, demo dizininden consumer'ı çalıştırın:

```bash
docker run --rm --network "${CDC_PROJECT}_default" \
  -v "$PWD:/app" -w /app maven:3.9-eclipse-temurin-17 \
  mvn spring-boot:run
```

Bağımlılıklar indirildikten ve listener gruba katıldıktan sonra `op=READ` ve `after=Order[id=1, status=NEW]` görmelisiniz. `READ`, snapshot okumasını belirtir. `earliest` yalnızca grubun geçerli bir commit edilmiş offset'i olmadığında uygulanır; aynı grubun yeniden başlatılması snapshot'ın mutlaka tekrar okunmasını sağlamaz. Yeni bir grup veya bilinçli bir offset sıfırlaması, saklanan kayıtları yeniden okuyabilir.

## 🧪 Adım 5: Güncellemeleri ve Silme İşlemlerini Gözlemleyin

İlk terminalde şu komutu çalıştırın:

```bash
docker compose -p "$CDC_PROJECT" exec -T postgres psql -U postgres -d appdb <<'SQL'
UPDATE public.orders SET status = 'PAID' WHERE id = 1;
DELETE FROM public.orders WHERE id = 1;
SQL
```

Consumer, `op=UPDATE` içeren bir güncelleme ve `op=DELETE` içeren bir silme kaydı, ardından aynı key ile ayrı bir `tombstone` kaydı yazdırmalıdır. Listener hem key'i hem de null değeri inceleyebilmek için doğrudan `ConsumerRecord` kabul eder; bkz. [Spring Kafka tombstone belgeleri](https://docs.spring.io/spring-kafka/reference/kafka/tombstones.html). PostgreSQL'in varsayılan replica identity ayarı, silme işleminin `before` görüntüsünde normalde yalnızca key'i sağlar; kullanım senaryonuz diğer eski sütun değerlerini gerektiriyorsa `REPLICA IDENTITY FULL` yapılandırmasını değerlendirin ve uygulayın.

Yeni bir satır için `INSERT INTO public.orders VALUES (2, 'NEW');` komutu `op=CREATE` olan bir kayıt üretir. Rollback, consumer için commit edilmiş bir satır değişikliği üretmez. Gerçek bir consumer olayları doğrulamalı, deserialization hatalarını ve şema değişikliklerini ele almalı ve iş mantığını açıkça uygulamalıdır.

## 🛠️ Adım 6: Kurtarmayı Anlayın ve Temizlik Yapın

CDC, iş işlemlerinin otomatik olarak exactly-once işlenmesini sağlamaz. Bir connector veya consumer, hatalardan ya da offset sıfırlamalarından sonra kayıtları yeniden işleyebilir; snapshot'lar da bilinçli olarak yeniden başlatıldıklarında mevcut satırları tekrar üretebilir. Bu akışa güvenmeden önce sonraki işlemlerin etkilerini idempotent hale getirin; offset yönetimini, saklama süresini ve kurtarmayı planlayın. Kafka sıralamayı tüm partition'lar arasında değil, bir partition içinde korur.

Bir PostgreSQL replication slot, connector'ın ihtiyaç duyduğu WAL verisini tutar. Connector durursa veya geride kalırsa tutulan WAL verisi veritabanı diskini doldurabilir; slot gecikmesini, disk kullanımını, connector sağlığını ve Kafka consumer gecikmesini izleyin. Bir slot'un kaldırılması kurtarma için gereken konumu kaybettirebilir; bu nedenle açık bir yeniden snapshot alma ve kurtarma planı izleyin. Bkz. [PostgreSQL replication slot belgeleri](https://www.postgresql.org/docs/16/warm-standby.html#STREAMING-REPLICATION-SLOTS).

Production için en az yetkiye sahip, bu işe ayrılmış bir replication hesabı ve uygun kapsamda bir publication kullanın; bağlantıları şifreleyip kimlik doğrulaması uygulayın, Connect API erişimini kısıtlayın, gizli bilgileri koruyun ve broker replikasyonu ile kalıcı depolamayı planlayın. CDC olayları hassas satır verileri içerebilir; erişim kontrollerini ve saklama süresini buna göre belirleyin.

Consumer'ı `Ctrl+C` ile durdurun, ardından demo container'larını ve verilerini kaldırın:

```bash
docker compose -p "$CDC_PROJECT" down -v
```

Bu işlem demo veritabanını, connector durumunu ve Kafka verilerini siler. Saklamanız gereken veriler içeren bir projede çalıştırmayın.

---

## 🏁 Sonuç

PostgreSQL'in logical replication günlüğünden bir Spring Kafka listener'a uzanan, snapshot, güncelleme, silme ve tombstone kayıtlarını içeren yerel bir akış oluşturdunuz. Bu yaklaşımı iş işlemlerinde kullanmadan önce kalıcı bir altyapı ve idempotent bir consumer ile kurtarma ve yeniden işlemeyi test edin.
