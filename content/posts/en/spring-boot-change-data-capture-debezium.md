---
title: 'Spring Boot Change Data Capture with Debezium'
publishedDate: '2026-12-08'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-08'
summary: 'Capture PostgreSQL changes with Debezium, publish them to Kafka, and inspect snapshots, updates, and deletes in a Spring Boot consumer.'
thumbnail: '/images/spring-boot-change-data-capture-debezium-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
---

Applications often need to react when another service changes a database row. Change data capture (CDC) reads committed database changes from the database log, avoiding a polling loop or an additional write to Kafka in the request path. This tutorial sends PostgreSQL changes through Debezium and Kafka Connect to a Spring Boot consumer.

## 🌟 What You Will Build

You will create an `orders` table, register a PostgreSQL connector, and print its change events from a Kafka listener. The example keeps Debezium's event envelope so you can see the operation and row images rather than treating every record as an order. It demonstrates transport, not a complete order-processing system.

## 📋 Prerequisites

- Docker Engine and Docker Compose, with permission to pull images from Docker Hub and Quay.
- Network access to Maven Central or a configured Maven mirror for dependencies.
- `curl` and a shell. The demo uses containers for PostgreSQL, Kafka, Connect, Maven, and Java.
- Ports `5432`, `8083`, and `9092` available on the host.
- Basic knowledge of PostgreSQL, Kafka, and Java.

This is an isolated local demo. It uses plaintext traffic, a PostgreSQL superuser, a sample password, a single broker, and an unauthenticated Connect API. Do not expose these ports to an untrusted network or use these settings in production. The complete stack was not run for this article because Docker was unavailable in the authoring environment.

## 🛠️ Step 1: Start PostgreSQL, Kafka, and Connect

Create a new empty directory. Select a unique Compose project name that is not already in use: a separate directory alone does not isolate projects. Set the same name in both terminals used below and check `docker compose ls --all` before starting or cleaning up. Replace the example with your own unique lowercase name:

```bash
export CDC_PROJECT=cdc-demo-replace-with-unique-name
docker compose ls --all
```

In that directory, create `compose.yaml`:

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

This Kafka listener advertises `kafka:9092`, a name available inside the Compose network, not from the host. The Spring application will join that network too. The broker configuration follows the [Debezium PostgreSQL example](https://github.com/debezium/debezium-examples/blob/main/tutorial/docker-compose-postgres.yaml).

```bash
docker compose -p "$CDC_PROJECT" up -d
curl --fail http://localhost:8083/connectors
```

Connect can take a little time to start. Retry the `curl` command until it returns an empty JSON array. Check `docker compose -p "$CDC_PROJECT" logs connect kafka postgres` if it does not become ready.

## 🛠️ Step 2: Create the Source Table and Topic

Create a table with a primary key and one row before registering the connector. The row lets you observe the initial snapshot.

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

The SQL commands should report `CREATE TABLE` and `INSERT 0 1`; the Kafka command should report a created topic. Using one partition keeps this demonstration simple, but does not provide broker redundancy.

## 🛠️ Step 3: Register the Connector

Create `connector.json` in the demo directory:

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

`pgoutput` is PostgreSQL's logical decoding output plugin. The connector takes an initial snapshot, then streams changes using a replication slot and publication. The table filter limits this connector to `public.orders`; the default topic name is `shop.public.orders`. Disabling JSON schemas here removes the Connect schema wrapper, not Debezium's `before`, `after`, and `op` envelope. See the [PostgreSQL connector documentation](https://debezium.io/documentation/reference/3.3/connectors/postgresql.html) for configuration, privileges, and snapshot behavior.

```bash
curl --fail -sS -X POST http://localhost:8083/connectors \
  -H 'Content-Type: application/json' --data @connector.json

curl --fail -sS http://localhost:8083/connectors/orders-connector/status
```

The first request creates the connector. In the status response, check that both the connector and its task are `RUNNING`; retry while startup completes. If a task is `FAILED`, inspect its reported trace and the Connect logs before continuing. A successful registration response alone does not prove that the task is running.

## 🛠️ Step 4: Create the Spring Boot Consumer

Create `pom.xml` in the demo directory:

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

Create `src/main/java/example/CdcApplication.java`:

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

Create the listener in `src/main/java/example/listener/OrderChangeListener.java`:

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

Create the model files in `src/main/java/example/model`:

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

Create `src/main/resources/application.yml`:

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

Spring Kafka's JSON deserializer maps the Debezium envelope to `OrderChange`; `Order` models this table's columns. `Operation` maps Debezium's wire codes to readable enum constants, including truncate and message events. An unknown code fails deserialization instead of being silently accepted; plan error handling and schema evolution for production. The key remains JSON text, and unknown envelope fields such as `source` are ignored. These models are specific to the emitted schema, not universal Debezium models. See [Debezium's event fields](https://debezium.io/documentation/reference/3.3/connectors/postgresql.html) and [Spring Kafka JSON serialization](https://docs.spring.io/spring-kafka/reference/kafka/serdes.html).

Run the consumer in a second terminal, from the demo directory:

```bash
docker run --rm --network "${CDC_PROJECT}_default" \
  -v "$PWD:/app" -w /app maven:3.9-eclipse-temurin-17 \
  mvn spring-boot:run
```

After dependencies download and the listener joins the group, expect `op=READ` and `after=Order[id=1, status=NEW]`. `READ` represents a snapshot read. `earliest` applies only when the group has no valid committed offset; restarting the same group does not necessarily replay the snapshot. A fresh group or an intentional offset reset can replay retained records.

## 🧪 Step 5: Observe Updates and Deletes

In the first terminal, run:

```bash
docker compose -p "$CDC_PROJECT" exec -T postgres psql -U postgres -d appdb <<'SQL'
UPDATE public.orders SET status = 'PAID' WHERE id = 1;
DELETE FROM public.orders WHERE id = 1;
SQL
```

The consumer should print an update with `op=UPDATE` and a delete with `op=DELETE`, followed by a separate `tombstone` record with the same key. The listener accepts `ConsumerRecord` directly so it can inspect both key and null value; see [Spring Kafka's tombstone documentation](https://docs.spring.io/spring-kafka/reference/kafka/tombstones.html). PostgreSQL's default replica identity normally supplies only the key in the delete's `before` image; configure and evaluate `REPLICA IDENTITY FULL` if your use case requires other old column values.

For a new row, `INSERT INTO public.orders VALUES (2, 'NEW');` produces `op=CREATE`. A rollback does not produce a committed row change for the consumer. A real consumer should validate events, handle deserialization errors and schema changes, and apply its business logic explicitly.

## 🛠️ Step 6: Understand Recovery and Clean Up

CDC is not automatically exactly-once business processing. A connector or consumer can replay records after failures or offset resets; snapshots can also emit existing rows again when deliberately reinitialized. Make downstream effects idempotent and plan offset management, retention, and recovery before relying on this stream. Kafka preserves order within a partition, not across all partitions.

A PostgreSQL replication slot retains WAL needed by the connector. If the connector stops or falls behind, retained WAL can fill the database disk; monitor slot lag, disk usage, connector health, and Kafka consumer lag. Removing a slot can discard the position needed for recovery, so follow an explicit resnapshot and recovery plan. See [PostgreSQL's replication slot documentation](https://www.postgresql.org/docs/16/warm-standby.html#STREAMING-REPLICATION-SLOTS).

For production, use a dedicated least-privilege replication account and appropriately scoped publication, encrypt and authenticate connections, restrict the Connect API, protect secrets, and plan broker replication and persistent storage. CDC events may contain sensitive row data; set access controls and retention accordingly.

Stop the consumer with `Ctrl+C`, then remove the demo containers and their data:

```bash
docker compose -p "$CDC_PROJECT" down -v
```

This destroys the demo database, connector state, and Kafka data. Do not run it against a project containing data you need to keep.

---

## 🏁 Conclusion

You have a local path from PostgreSQL's logical replication log to a Spring Kafka listener, including snapshot, update, delete, and tombstone records. Before using the pattern for business effects, test recovery and replay with persistent infrastructure and an idempotent consumer.
