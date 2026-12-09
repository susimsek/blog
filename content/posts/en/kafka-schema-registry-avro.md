---
title: 'Kafka Schema Registry and Avro Schema Evolution'
publishedDate: '2026-10-20'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Publish Avro events with Kafka and Schema Registry, test compatible schema changes, and understand how readers handle older records.'
thumbnail: '/images/kafka-schema-registry-avro-thumbnail.webp'
topics:
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Kafka retains events after the application that produced them has changed. An event contract therefore needs to work not only between today's producer and consumer, but also when a consumer replays older data. Avro and Confluent Schema Registry provide a way to encode those contracts and check changes before registration.

## 🌟 What We Will Build

We will run a single-node Kafka broker and Schema Registry, register an Avro schema, and send and read a record with a Java client. Then we will test a compatible and an incompatible change, including a local test that reads old bytes with a new reader schema.

Schema Registry is a separate Confluent service, not a Kafka broker feature. By default, Confluent's value serializer uses the subject `<topic>-value`; compatibility is checked within that subject. Its usual wire format puts a magic byte and a four-byte schema ID ahead of the Avro payload. The ID identifies a registered schema, while a subject version identifies its place in a subject's history; neither is a business event version. See the [serializer documentation](https://docs.confluent.io/platform/current/schema-registry/fundamentals/serdes-develop/index.html).

## 📋 Prerequisites

- Docker with Compose, Java 17 or later, Maven 3.9+, `curl`, and `jq`. Ports 9092 and 8081 must be free.
- Basic knowledge of Kafka topics, producers, consumers, and JSON. Commands run from a new, empty working directory on the Docker host.
- Network access to the Docker image registries, Maven Central, and `https://packages.confluent.io/maven/`.

:::warning
The single-node setup below is disposable and unauthenticated. Its host ports bind to loopback, but the broker and Registry communicate without encryption inside the Docker network. Do not expose this configuration to a shared network or use real customer data.
:::

## 🛠️ Step 1: Start Kafka and Schema Registry

Create `compose.yaml` in the working directory. The two broker listeners matter: containers reach `broker:29092`, while the Java process on the host receives `localhost:9092` in Kafka metadata. The cluster ID is fixed for this disposable example; use a unique ID for a separate cluster. This combined broker/controller mode is for local experiments, not a supported production topology.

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

Start the services, wait until the Registry responds, and create a one-partition topic. Startup can take a minute; if the Registry exits, inspect `docker compose logs registry` and restart it after the broker is ready.

```bash
docker compose up -d
until curl -fsS http://localhost:8081/subjects >/dev/null; do sleep 2; done
docker compose exec broker kafka-topics --bootstrap-server broker:29092 \
  --create --if-not-exists --topic orders --partitions 1 --replication-factor 1
```

The readiness loop has no timeout; interrupt it with Ctrl+C if startup fails. The [Confluent Docker configuration reference](https://docs.confluent.io/platform/current/installation/docker/config-reference.html) explains KRaft and Registry settings.

## 🛠️ Step 2: Define and Register the First Schema

Create `order-v1.avsc` in the working directory. The namespace and record name are part of the contract, not just comments.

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

Set a subject-specific policy and register the schema. `jq --rawfile` turns the file into the escaped JSON string expected by the Registry API. The second command returns an `id`; its exact number depends on Registry history.

```bash
curl -fsS -X PUT -H 'Content-Type: application/vnd.schemaregistry.v1+json' \
  --data '{"compatibility":"BACKWARD_TRANSITIVE"}' \
  http://localhost:8081/config/orders-value
jq -n --rawfile schema order-v1.avsc '{schema: $schema}' | \
  curl -fsS -X POST -H 'Content-Type: application/vnd.schemaregistry.v1+json' \
    --data-binary @- http://localhost:8081/subjects/orders-value/versions
curl -fsS http://localhost:8081/subjects/orders-value/versions
```

The final response is `[1]` in a fresh Registry. `BACKWARD_TRANSITIVE` checks that a new reader can read data written with every earlier registered schema, not just the immediately preceding version. It does not promise old readers can read new data, enforce business semantics, or validate arbitrary Kafka messages. See [schema evolution and compatibility](https://docs.confluent.io/platform/current/schema-registry/fundamentals/schema-evolution.html).

## 🛠️ Step 3: Send and Read an Avro Record

Create this Maven project file as `pom.xml`. The Confluent serializer is fetched from Confluent's Maven repository; the Kafka client is explicit and the Avro library is supplied transitively by the serializer. JUnit and Surefire run the schema-resolution test later.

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

Create `src/main/java/example/OrderDemo.java`. The producer disables automatic registration, so Step 2 must succeed first. A random key makes repeated runs distinguishable. The consumer assigns the only partition directly and reads from the beginning; it is a bounded demo, not a consumer-group or offset-management example.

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

Run it from the directory containing `pom.xml` and `order-v1.avsc`:

```bash
mvn -q compile exec:java -Dexec.mainClass=example.OrderDemo
```

Expect `Received:` followed by an `orderId` UUID and `amountCents` of `1250`. The successful send waits for the broker acknowledgment; the matching read independently checks deserialization. The generic deserializer normally returns a record using the writer schema. It does not automatically add the fields of a newer reader schema merely because that schema is registered. A tombstone has a null value, so real consumers must handle it separately.

## 🧪 Step 4: Check and Test Schema Evolution

Create `order-v2.avsc`. Adding `note` with a null default allows a v2 reader to supply a value when reading v1 data. The union permits null; the default supplies it for a field missing from the writer's schema. A v2 writer still encodes the field, even when its value is null.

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

Test the candidate against the subject history, then register it only when the response says `is_compatible: true`:

```bash
jq -n --rawfile schema order-v2.avsc '{schema: $schema}' | \
  curl -fsS -X POST -H 'Content-Type: application/vnd.schemaregistry.v1+json' \
    --data-binary @- 'http://localhost:8081/compatibility/subjects/orders-value/versions?verbose=true'
jq -n --rawfile schema order-v2.avsc '{schema: $schema}' | \
  curl -fsS -X POST -H 'Content-Type: application/vnd.schemaregistry.v1+json' \
    --data-binary @- http://localhost:8081/subjects/orders-value/versions
curl -fsS http://localhost:8081/subjects/orders-value/versions
```

On a fresh run the versions are `[1,2]`. For a negative check, remove the `default` from `note`, save that candidate as `order-invalid.avsc`, and send it to the same compatibility endpoint. It returns `is_compatible: false`; attempting to register it returns HTTP 409. A successful HTTP response from the compatibility endpoint alone is not a passing check: CI must inspect the boolean. The check and subsequent registration are separate operations, so registration must also handle a concurrent change or rejection.

Now create `src/test/java/example/SchemaEvolutionTest.java` to exercise actual Avro writer/reader resolution without Kafka:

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

Expect one passing test. This test explicitly supplies both schemas; it does not prove that the Kafka consumer above projects records into v2. Avro's [schema resolution rules](https://avro.apache.org/docs/current/specification/#schema-resolution) describe defaults and writer/reader matching. For applications that need a particular reader schema, configure or implement that reader path deliberately and test it end to end.

## ▶️ Step 5: Operate and Clean Up

In CI, version schema files with the code, query the target subject's policy, check compatibility, register through a controlled deployment identity, and fail on API errors or a false result. Deploy backward-compatible readers before producers when adopting `BACKWARD` rules; use a full compatibility policy if both rollout directions must work, and test real consumer behavior and replay. Changes to field meaning can break applications even when a schema check passes.

For production, use TLS and authentication for both Kafka and Registry, restrict topic and subject permissions, manage credentials outside source control, protect sensitive payloads in logs, and monitor registration failures and Registry availability. Clients cache schemas, but a cache miss or new schema may need Registry access. Preserve schema history and Kafka retention together: deleting schemas needed to decode retained records can break replay. Registry compatibility checks are not broker-side payload validation.

:::warning
This is destructive for the Compose project's local Kafka and Registry data. Do not run it against a shared deployment.
:::

When finished, remove this example's containers and their data from the working directory:

```bash
docker compose down -v
```

---

## 🏁 Conclusion

You registered a versioned Avro contract, sent and read a Kafka event, and tested how a new reader resolves old data. The next step is to run the same compatibility and replay checks against your application's actual schemas and consumer implementation.
