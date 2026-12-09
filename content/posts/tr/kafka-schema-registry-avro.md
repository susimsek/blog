---
title: 'Kafka Schema Registry ile Avro Şema Yönetimi'
publishedDate: '2026-10-20'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'Kafka ve Schema Registry ile Avro olayları yayınlayın, uyumlu şema değişikliklerini test edin ve okuyucuların eski kayıtları nasıl işlediğini öğrenin.'
thumbnail: '/images/kafka-schema-registry-avro-thumbnail.webp'
topics:
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Kafka, olayları üreten uygulama değiştikten sonra da saklar. Bu nedenle olay sözleşmesi yalnızca güncel üretici ve tüketici arasında değil, tüketici eski verileri yeniden okuduğunda da çalışmalıdır. Avro ve Confluent Schema Registry, bu sözleşmeleri kodlamayı ve değişiklikleri kaydetmeden önce kontrol etmeyi sağlar.

## 🌟 Neler Yapacağız?

Tek düğümlü bir Kafka broker ve Schema Registry çalıştıracak, bir Avro şeması kaydedecek ve Java istemcisiyle bir kayıt gönderip okuyacağız. Ardından uyumlu ve uyumsuz değişiklikleri kontrol edeceğiz; eski baytları yeni okuyucu şemasıyla okuyan yerel bir test de yazacağız.

Schema Registry, Kafka broker özelliği değil, ayrı bir Confluent servisidir. Confluent değer serileştiricisi varsayılan olarak `<topic>-value` subject adını kullanır; uyumluluk o subject içinde kontrol edilir. Yaygın tel biçiminde Avro verisinin önünde bir magic byte ve dört baytlık şema ID'si bulunur. ID kayıtlı şemayı, subject sürümü ise şemanın subject geçmişindeki yerini belirtir; ikisi de iş olayının sürümü değildir. Ayrıntılar için [serileştirici belgelerine](https://docs.confluent.io/platform/current/schema-registry/fundamentals/serdes-develop/index.html) bakın.

## 📋 Gereksinimler

- Compose destekli Docker, Java 17 veya üzeri, Maven 3.9+, `curl` ve `jq`. 9092 ve 8081 portları boş olmalıdır.
- Kafka topic, üretici ve tüketici kavramları ile temel JSON bilgisi. Komutları Docker ana makinesinde yeni ve boş bir çalışma dizininden çalıştırın.
- Docker imaj kayıtlarına, Maven Central'a ve `https://packages.confluent.io/maven/` adresine ağ erişimi.

:::warning
Aşağıdaki tek düğümlü kurulum geçicidir ve kimlik doğrulaması kullanmaz. Ana makine portları loopback adresine bağlıdır; ancak broker ile Registry Docker ağı içinde şifresiz iletişim kurar. Bu yapılandırmayı paylaşılan bir ağa açmayın ve gerçek müşteri verisi kullanmayın.
:::

## 🛠️ Adım 1: Kafka ve Schema Registry Servislerini Başlatın

Çalışma dizininde `compose.yaml` oluşturun. İki broker listener önemlidir: container'lar `broker:29092` adresine erişirken ana makinedeki Java süreci Kafka metadata içinde `localhost:9092` adresini alır. Bu geçici örnekte küme ID'si sabittir; ayrı bir küme için benzersiz bir ID kullanın. Birleşik broker/controller modu yerel deneyler içindir, desteklenen bir üretim topolojisi değildir.

```yaml filename="compose.yaml"
services:
  broker:
    image: confluentinc/cp-kafka:7.9.1
    hostname: broker
    ports:
      - '127.0.0.1:9092:9092'
    environment:
      CLUSTER_ID: 'MkU3OEVBNTcwNTJENDM2Qk'
      KAFKA_NODE_ID: 1
      KAFKA_PROCESS_ROLES: 'broker,controller'
      KAFKA_CONTROLLER_QUORUM_VOTERS: '1@broker:29093'
      KAFKA_LISTENERS: 'INTERNAL://0.0.0.0:29092,HOST://0.0.0.0:9092,CONTROLLER://0.0.0.0:29093'
      KAFKA_ADVERTISED_LISTENERS: 'INTERNAL://broker:29092,HOST://localhost:9092'
      KAFKA_LISTENER_SECURITY_PROTOCOL_MAP: 'INTERNAL:PLAINTEXT,HOST:PLAINTEXT,CONTROLLER:PLAINTEXT'
      KAFKA_INTER_BROKER_LISTENER_NAME: 'INTERNAL'
      KAFKA_CONTROLLER_LISTENER_NAMES: 'CONTROLLER'
      KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR: 1
      KAFKA_TRANSACTION_STATE_LOG_REPLICATION_FACTOR: 1
      KAFKA_TRANSACTION_STATE_LOG_MIN_ISR: 1
  registry:
    image: confluentinc/cp-schema-registry:7.9.1
    hostname: registry
    depends_on:
      - broker
    ports:
      - '127.0.0.1:8081:8081'
    environment:
      SCHEMA_REGISTRY_HOST_NAME: registry
      SCHEMA_REGISTRY_LISTENERS: 'http://0.0.0.0:8081'
      SCHEMA_REGISTRY_KAFKASTORE_BOOTSTRAP_SERVERS: 'PLAINTEXT://broker:29092'
```

Servisleri başlatın, Registry yanıt verene kadar bekleyin ve tek partition'lı bir topic oluşturun. Başlangıç bir dakika sürebilir; Registry durursa `docker compose logs registry` çıktısını inceleyip broker hazır olduktan sonra Registry'yi yeniden başlatın.

```bash
docker compose up -d
until curl -fsS http://localhost:8081/subjects >/dev/null; do sleep 2; done
docker compose exec broker kafka-topics --bootstrap-server broker:29092 \
  --create --if-not-exists --topic orders --partitions 1 --replication-factor 1
```

Hazır olma döngüsünün zaman aşımı yoktur; başlangıç başarısızsa Ctrl+C ile durdurun. [Confluent Docker yapılandırma referansı](https://docs.confluent.io/platform/current/installation/docker/config-reference.html) KRaft ve Registry ayarlarını açıklar.

## 🛠️ Adım 2: İlk Şemayı Tanımlayın ve Kaydedin

Çalışma dizininde `order-v1.avsc` oluşturun. Namespace ve kayıt adı yalnızca açıklama değil, sözleşmenin bir parçasıdır.

```json filename="order-v1.avsc"
{
  "type": "record",
  "name": "OrderCreated",
  "namespace": "example.orders",
  "fields": [
    { "name": "orderId", "type": "string" },
    { "name": "amountCents", "type": "long" }
  ]
}
```

Subject'e özel bir politika belirleyin ve şemayı kaydedin. `jq --rawfile`, dosyayı Registry API'sinin beklediği kaçış karakterleri eklenmiş JSON dizesine dönüştürür. İkinci komut bir `id` döndürür; kesin değer Registry geçmişine bağlıdır.

```bash
curl -fsS -X PUT -H 'Content-Type: application/vnd.schemaregistry.v1+json' \
  --data '{"compatibility":"BACKWARD_TRANSITIVE"}' \
  http://localhost:8081/config/orders-value
jq -n --rawfile schema order-v1.avsc '{schema: $schema}' | \
  curl -fsS -X POST -H 'Content-Type: application/vnd.schemaregistry.v1+json' \
    --data-binary @- http://localhost:8081/subjects/orders-value/versions
curl -fsS http://localhost:8081/subjects/orders-value/versions
```

Yeni bir Registry'de son yanıt `[1]` olur. `BACKWARD_TRANSITIVE`, yeni okuyucunun yalnızca bir önceki sürümle değil, daha önce kayıtlı bütün şemalarla yazılmış verileri okuyabilmesini kontrol eder. Eski okuyucuların yeni verileri okuyacağını garanti etmez; iş kurallarını veya Kafka'ya gönderilen rastgele mesajları doğrulamaz. Bkz. [şema evrimi ve uyumluluk](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html).

## 🛠️ Adım 3: Avro Kaydını Gönderin ve Okuyun

Bu Maven proje dosyasını `pom.xml` olarak oluşturun. Confluent serileştiricisi Confluent Maven deposundan indirilir; Kafka istemcisi açıkça tanımlanır ve Avro kütüphanesi serileştiricinin transitif bağımlılığıdır. JUnit ve Surefire birazdan şema çözümleme testini çalıştırır.

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <groupId>example</groupId>
  <artifactId>kafka-avro-demo</artifactId>
  <version>1.0.0</version>
  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <repositories>
    <repository><id>confluent</id><url>https://packages.confluent.io/maven/</url></repository>
  </repositories>
  <dependencies>
    <dependency><groupId>io.confluent</groupId><artifactId>kafka-avro-serializer</artifactId><version>7.9.1</version></dependency>
    <dependency><groupId>org.apache.kafka</groupId><artifactId>kafka-clients</artifactId><version>3.9.0</version></dependency>
    <dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.11.4</version><scope>test</scope></dependency>
  </dependencies>
  <build><plugins>
    <plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-compiler-plugin</artifactId><version>3.13.0</version></plugin>
    <plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-surefire-plugin</artifactId><version>3.5.2</version></plugin>
    <plugin><groupId>org.codehaus.mojo</groupId><artifactId>exec-maven-plugin</artifactId><version>3.5.0</version></plugin>
  </plugins></build>
</project>
```

`src/main/java/example/OrderDemo.java` dosyasını oluşturun. Üreticide otomatik kayıt kapalıdır; dolayısıyla önce Adım 2 başarılı olmalıdır. Rastgele anahtar, tekrar çalıştırmalardaki kayıtları ayırt etmeyi sağlar. Tüketici tek partition'ı doğrudan atayıp baştan okur; bu, consumer group veya offset yönetimi örneği değil, sınırlı bir demodur.

```java filename="OrderDemo.java"
package example;

import io.confluent.kafka.serializers.KafkaAvroDeserializer;
import io.confluent.kafka.serializers.KafkaAvroSerializer;
import java.io.File;
import java.time.Duration;
import java.util.List;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.apache.avro.Schema;
import org.apache.avro.generic.GenericData;
import org.apache.avro.generic.GenericRecord;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;

public class OrderDemo {
  public static void main(String[] args) throws Exception {
    Schema schema = new Schema.Parser().parse(new File("order-v1.avsc"));
    String id = UUID.randomUUID().toString();
    GenericRecord order = new GenericData.Record(schema);
    order.put("orderId", id);
    order.put("amountCents", 1250L);

    Properties producerProps = new Properties();
    producerProps.put("bootstrap.servers", "localhost:9092");
    producerProps.put("key.serializer", StringSerializer.class);
    producerProps.put("value.serializer", KafkaAvroSerializer.class);
    producerProps.put("schema.registry.url", "http://localhost:8081");
    producerProps.put("auto.register.schemas", false);
    try (KafkaProducer<String, GenericRecord> producer = new KafkaProducer<>(producerProps)) {
      producer.send(new ProducerRecord<>("orders", id, order)).get(30, TimeUnit.SECONDS);
    }

    Properties consumerProps = new Properties();
    consumerProps.put("bootstrap.servers", "localhost:9092");
    consumerProps.put("key.deserializer", StringDeserializer.class);
    consumerProps.put("value.deserializer", KafkaAvroDeserializer.class);
    consumerProps.put("schema.registry.url", "http://localhost:8081");
    consumerProps.put("enable.auto.commit", false);
    TopicPartition partition = new TopicPartition("orders", 0);
    try (KafkaConsumer<String, GenericRecord> consumer = new KafkaConsumer<>(consumerProps)) {
      consumer.assign(List.of(partition));
      consumer.seekToBeginning(List.of(partition));
      long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
      while (System.nanoTime() < deadline) {
        for (ConsumerRecord<String, GenericRecord> record : consumer.poll(Duration.ofMillis(500))) {
          if (id.equals(record.key())) {
            System.out.println("Received: " + record.value());
            return;
          }
        }
      }
      throw new IllegalStateException("Record not received within 30 seconds");
    }
  }
}
```

Komutu `pom.xml` ve `order-v1.avsc` dosyalarını içeren dizinden çalıştırın:

```bash
mvn -q compile exec:java -Dexec.mainClass=example.OrderDemo
```

Çıktıda `Received:` ardından bir `orderId` UUID'si ve `1250` değerinde `amountCents` görmelisiniz. Başarılı gönderim broker onayını bekler; eşleşen okuma ise deserileştirmeyi ayrıca kontrol eder. Generic deserileştirici normalde kayıtları yazar şemasıyla döndürür. Daha yeni bir okuyucu şeması kaydedildi diye alanları otomatik olarak eklemez. Tombstone kaydının değeri null olduğundan gerçek tüketiciler bunu ayrıca ele almalıdır.

## 🧪 Adım 4: Şema Evrimini Kontrol Edin ve Test Edin

`order-v2.avsc` oluşturun. Varsayılan değeri null olan `note` alanı eklemek, v2 okuyucusunun v1 verisinde bulunmayan alan için değer kullanmasını sağlar. Union null'a izin verir; yazar şemasında bulunmayan alanın değerini sağlayan ise varsayılandır. Bir v2 yazarı, değeri null olsa bile alanı kodlar.

```json filename="order-v2.avsc"
{
  "type": "record",
  "name": "OrderCreated",
  "namespace": "example.orders",
  "fields": [
    { "name": "orderId", "type": "string" },
    { "name": "amountCents", "type": "long" },
    { "name": "note", "type": ["null", "string"], "default": null }
  ]
}
```

Adayı subject geçmişine karşı test edin ve yalnızca yanıtta `is_compatible: true` yazıyorsa kaydedin:

```bash
jq -n --rawfile schema order-v2.avsc '{schema: $schema}' | \
  curl -fsS -X POST -H 'Content-Type: application/vnd.schemaregistry.v1+json' \
    --data-binary @- 'http://localhost:8081/compatibility/subjects/orders-value/versions?verbose=true'
jq -n --rawfile schema order-v2.avsc '{schema: $schema}' | \
  curl -fsS -X POST -H 'Content-Type: application/vnd.schemaregistry.v1+json' \
    --data-binary @- http://localhost:8081/subjects/orders-value/versions
curl -fsS http://localhost:8081/subjects/orders-value/versions
```

Yeni bir kurulumda sürümler `[1,2]` olur. Olumsuz kontrol için `note` alanından `default` özelliğini çıkarın, adayı `order-invalid.avsc` olarak kaydedin ve aynı uyumluluk endpoint'ine gönderin. Yanıt `is_compatible: false` olur; kaydetme girişimi HTTP 409 döndürür. Uyumluluk endpoint'inden başarılı HTTP yanıtı almak tek başına testin geçtiği anlamına gelmez: CI boolean değeri incelemelidir. Kontrol ve sonraki kayıt ayrı işlemlerdir; kayıt aşaması da eş zamanlı değişiklikleri veya reddedilmeyi ele almalıdır.

Şimdi Kafka kullanmadan gerçek Avro yazar/okuyucu çözümlemesini sınamak için `src/test/java/example/SchemaEvolutionTest.java` oluşturun:

```java filename="SchemaEvolutionTest.java"
package example;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import java.io.ByteArrayOutputStream;
import java.io.File;
import org.apache.avro.Schema;
import org.apache.avro.generic.GenericData;
import org.apache.avro.generic.GenericDatumReader;
import org.apache.avro.generic.GenericDatumWriter;
import org.apache.avro.generic.GenericRecord;
import org.apache.avro.io.DecoderFactory;
import org.apache.avro.io.EncoderFactory;
import org.junit.jupiter.api.Test;

class SchemaEvolutionTest {
  @Test
  void newReaderSuppliesDefaultForOldBytes() throws Exception {
    Schema writer = new Schema.Parser().parse(new File("order-v1.avsc"));
    Schema reader = new Schema.Parser().parse(new File("order-v2.avsc"));
    GenericRecord original = new GenericData.Record(writer);
    original.put("orderId", "order-1");
    original.put("amountCents", 1250L);
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    var encoder = EncoderFactory.get().binaryEncoder(bytes, null);
    new GenericDatumWriter<GenericRecord>(writer).write(original, encoder);
    encoder.flush();
    var decoder = DecoderFactory.get().binaryDecoder(bytes.toByteArray(), null);
    GenericRecord resolved = new GenericDatumReader<GenericRecord>(writer, reader).read(null, decoder);
    assertEquals("order-1", resolved.get("orderId").toString());
    assertEquals(1250L, resolved.get("amountCents"));
    assertNull(resolved.get("note"));
  }
}
```

```bash
mvn test
```

Bir testin başarılı olması beklenir. Bu test her iki şemayı açıkça sağlar; yukarıdaki Kafka tüketicisinin kayıtları v2 şemasına dönüştürdüğünü kanıtlamaz. Avro'nun [şema çözümleme kuralları](https://avro.apache.org/docs/current/specification/#schema-resolution) varsayılanları ve yazar/okuyucu eşleşmesini açıklar. Belirli bir okuyucu şeması gereken uygulamalarda bu okuma yolunu bilinçli olarak yapılandırın veya uygulayın ve uçtan uca test edin.

## ▶️ Adım 5: İşletim ve Temizlik

CI sürecinde şema dosyalarını kodla birlikte sürümleyin, hedef subject politikasını sorgulayın, uyumluluğu kontrol edin, kontrollü bir dağıtım kimliğiyle kayıt yapın ve API hatalarında veya false sonucunda işi başarısız sayın. `BACKWARD` kurallarında geriye uyumlu okuyucuları üreticilerden önce dağıtın; iki dağıtım yönü de çalışmalıysa tam uyumluluk politikası kullanın ve gerçek tüketici davranışı ile yeniden okumayı test edin. Şema kontrolü başarılı olsa bile alanların anlamındaki değişiklikler uygulamaları bozabilir.

Üretimde hem Kafka hem Registry için TLS ve kimlik doğrulaması kullanın, topic ve subject izinlerini sınırlayın, kimlik bilgilerini kaynak kod dışında yönetin, loglardaki hassas verileri koruyun ve kayıt hataları ile Registry erişilebilirliğini izleyin. İstemciler şemaları önbelleğe alır, ancak önbellekte bulunmayan veya yeni bir şema için Registry erişimi gerekebilir. Şema geçmişini ve Kafka saklama süresini birlikte koruyun: saklanan kayıtları çözmek için gereken şemaların silinmesi yeniden okumayı bozabilir. Registry uyumluluk kontrolleri broker tarafında mesaj içeriği doğrulaması değildir.

:::warning
Bu işlem Compose projesinin yerel Kafka ve Registry verilerini siler. Paylaşılan bir ortamda çalıştırmayın.
:::

İşiniz bitince örneğin container'larını ve verilerini çalışma dizininden kaldırın:

```bash
docker compose down -v
```

---

## 🏁 Sonuç

Sürümlü bir Avro sözleşmesi kaydettiniz, Kafka olayı gönderip okudunuz ve yeni okuyucunun eski veriyi nasıl çözümlediğini test ettiniz. Sonraki adım, aynı uyumluluk ve yeniden okuma kontrollerini uygulamanızın gerçek şemaları ve tüketici koduyla çalıştırmaktır.
