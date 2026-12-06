---
title: 'Spring Boot Integration Tests with Testcontainers for PostgreSQL and Kafka'
publishedDate: '2026-07-29'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Run Spring Boot integration tests against disposable PostgreSQL and Kafka containers, wire their endpoints into the application, and assert real persistence and message delivery.'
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
    name: 'Database'
    color: 'cyan'
---

Mocks can verify a service's decisions, but they cannot tell you whether your application starts against the PostgreSQL driver and Kafka broker it will use outside a unit test. Testcontainers runs those dependencies in disposable Docker containers, so an integration test can exercise real connections without sharing a developer database. This walkthrough connects both services to Spring Boot and checks a database write plus Kafka listener delivery.

## 🌟 What This Test Proves

The test will start PostgreSQL and Kafka once for the test class, register their runtime addresses with Spring, and load the application context. It then writes and reads a row through `JdbcTemplate`, publishes a Kafka record, and waits for a Spring listener to receive it. These checks cover wiring and protocol interactions; they do not replace focused unit tests or tests of your production schema and business rules.

Spring Boot's [Testcontainers support](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html) includes service connections for supported container types. This tutorial uses `@DynamicPropertySource` for both services because it makes every connection setting visible and works as a clear baseline. A service-connection alternative for PostgreSQL is shown below.

## 📋 Prerequisites

- A Spring Boot application with its normal dependency-management setup and a test source set.
- Java, Maven Wrapper (`./mvnw`), and a Docker-compatible runtime that is running and reachable by the test process.
- A PostgreSQL image reference and a Kafka image reference supported by the Testcontainers Kafka module. Set them as `TEST_POSTGRES_IMAGE` and `TEST_KAFKA_IMAGE`; use tags or digests approved by your team rather than a moving `latest` tag.
- A test application context that can create the Kafka topic and start the listener shown in Step 3.

## 🛠️ Step 1: Add the Test Dependencies

Keep the application dependencies that provide JDBC and Kafka, then add the test-scoped modules. If your Spring Boot dependency-management BOM manages these artifacts, omit explicit versions. Otherwise import a Testcontainers BOM compatible with the Spring Boot and Java versions already selected by your project; do not mix independently chosen module versions.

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

The Testcontainers [JUnit Jupiter](https://java.testcontainers.org/test_framework_integration/junit_5/), [PostgreSQL](https://java.testcontainers.org/modules/databases/postgres/), and [Kafka](https://java.testcontainers.org/modules/kafka/) guides document the modules and container APIs. If you want to use Spring Boot's `@ServiceConnection` for PostgreSQL, also add the test-scoped `spring-boot-testcontainers` module.

## 🛠️ Step 2: Start Containers and Register Their Addresses

Create `InfrastructureIntegrationTest` in the test package containing your Spring Boot application. The image references come from the environment so CI can pin them centrally. The `@Container` fields are static: JUnit's Testcontainers extension starts each container before this class's tests and stops them after the class finishes.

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

Add the imports for the two container classes, `DockerImageName`, `@Container`, `@Testcontainers`, `@DynamicPropertySource`, `DynamicPropertyRegistry`, and Kafka's string serializer classes. The container ports are mapped dynamically, so do not hard-code `localhost:5432` or a Kafka port. The property suppliers are evaluated while Spring creates the context, after the containers have started.

To let Spring Boot provide PostgreSQL connection details, add `spring-boot-testcontainers`, import `@ServiceConnection`, and annotate the PostgreSQL field with it:

```java
  @Container
  @ServiceConnection
  static final PostgreSQLContainer<?> postgres =
      new PostgreSQLContainer<>(image("TEST_POSTGRES_IMAGE"));
```

In that variant, remove the three `spring.datasource.*` registrations; keep Kafka on `@DynamicPropertySource`. Use a Spring Boot release whose service-connection support recognizes the selected PostgreSQL container.

## 🧪 Step 3: Configure a Topic and Listener for the Test

Add these members inside the test class. Spring Boot's Kafka auto-configuration uses the registered broker address; the `NewTopic` bean asks Kafka administration to create the topic. The listener places received values in a blocking queue so the test can wait for asynchronous delivery without sleeping for an arbitrary interval.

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

Import `NewTopic`, `TopicBuilder`, `@KafkaListener`, and the queue types. Ensure the application's test context includes Spring Kafka's listener infrastructure. A dedicated topic and consumer group keep this example isolated; production tests should use names that cannot collide with parallel test runs when tests share a broker.

## 🧪 Step 4: Verify a Real PostgreSQL Round Trip

Inject `JdbcTemplate` into the test class and add this test. The temporary table keeps the example self-contained; in a real application, prefer invoking a repository backed by the same migrations and schema used by the application.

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

The assertion proves that Spring resolved the container's JDBC URL and credentials, opened a real connection, executed SQL, and read the persisted value. If startup fails, inspect the container logs and the JDBC driver dependency before changing the test to use an in-memory database.

## 🧪 Step 5: Publish and Assert Kafka Delivery

Inject `KafkaTemplate<String, String>` and the `ProbeListener`. Wait for the send result and then poll the listener queue with a bounded timeout:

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

The send future confirms the producer operation completed; the queue assertion separately proves that the broker delivered the record to the Spring listener. A timeout fails instead of hanging the build. For your production path, publish the actual event and assert its consumer-side effect, such as a database update, rather than only checking that a test listener saw a string. Spring Kafka documents additional [testing utilities](https://docs.spring.io/spring-kafka/reference/testing.html) for consumer and embedded-broker tests.

## 🛠️ Step 6: Run Locally and in CI

Set `TEST_POSTGRES_IMAGE` and `TEST_KAFKA_IMAGE` to the pinned image references used by your CI environment, then run:

```bash
./mvnw -Dtest=InfrastructureIntegrationTest test
```

The expected result is a passing database assertion and a Kafka listener receiving the published value. The test process needs Docker access and permission to pull the selected images unless they are already cached. In CI, provision the Docker-compatible runtime before Maven starts and fail the job if the runtime is unavailable; do not silently skip these integration tests.

Static `@Container` fields are scoped to this test class. If several test classes share one cached Spring context, a class-scoped container can stop while the context still holds its connection details. Keep the end-to-end checks together, or use Spring-managed container beans and service connections so container lifetime follows the cached context. Spring Boot's [`@ServiceConnection` reference](https://docs.spring.io/spring-boot/reference/testing/testcontainers.html#testing.testcontainers.service-connections) describes the managed alternative for supported container types. For PostgreSQL, annotating its container with `@ServiceConnection` supplies database connection details; Kafka can remain on `@DynamicPropertySource` when that better matches the Testcontainers module in your dependency set.

---

## 🏁 Conclusion

The test now validates the wiring that mocks cannot: Spring connects to a real PostgreSQL instance, persists data, and sends a record through a real Kafka broker to a Spring listener. The next production-hardening step is to replace the probe table and message with a real repository migration and domain event, then run the test in CI with pinned container images and Docker readiness checks.
