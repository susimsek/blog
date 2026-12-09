---
title: 'Spring Boot Application Events with EventListener'
publishedDate: '2026-12-04'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Publish and handle a custom application event in Spring Boot, then observe synchronous delivery and listener failures.'
thumbnail: '/images/spring-boot-application-events-eventlistener-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Application events let components communicate without the publisher calling each listener directly. This tutorial builds a local command-line example that publishes an order event and shows what happens when its listener fails.

## 🌟 How Application Events Work

`ApplicationEventPublisher` publishes an object to matching Spring-managed listeners. A method annotated with `@EventListener` receives the event by its parameter type; the payload can be a plain Java record. With the default multicaster, listeners run synchronously on the publishing thread, so their work and unchecked exceptions affect the caller.

:::warning
These events stay in the application context: they are not a durable queue, a cross-process message, or an automatic retry mechanism. The [Spring Framework event documentation](https://docs.spring.io/spring-framework/reference/core/beans/context-introduction.html#context-functionality-events) explains the programming model and listener options.
:::

## 📋 Prerequisites

- JDK 17 and Maven 3.6.3 or later; check with `java -version` and `mvn -version`.
- A terminal and network access to Maven Central for the first dependency download.
- An empty working directory. The example pins Spring Boot `3.5.9`; its parent manages the Spring and logging dependency versions. No database or network port is required.

## 🛠️ Step 1: Create the Maven Project

Create `pom.xml` in the working directory:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.9</version>
    <relativePath/>
  </parent>
  <groupId>example</groupId>
  <artifactId>application-events</artifactId>
  <version>1.0.0</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter</artifactId>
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

The [Spring Boot Maven guide](https://docs.spring.io/spring-boot/3.5/maven-plugin/using.html) describes the parent and plugin.

## 🛠️ Step 2: Publish and Listen

Create `src/main/java/example/events/EventsApplication.java`. The application validates one command-line option, publishes a record, and logs only after the listener returns:

```java filename="EventsApplication.java"
package example.events;

import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@SpringBootApplication
public class EventsApplication {
  public static void main(String[] args) {
    SpringApplication.run(EventsApplication.class, args);
  }
}

record OrderCreated(String orderId) {}

@Component
class OrderRunner implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(OrderRunner.class);
  private final ApplicationEventPublisher publisher;

  OrderRunner(ApplicationEventPublisher publisher) {
    this.publisher = publisher;
  }

  @Override
  public void run(ApplicationArguments args) {
    List<String> values = args.getOptionValues("orderId");
    if (values == null || values.size() != 1 ||
        !values.get(0).matches("[A-Za-z0-9-]{1,32}")) {
      throw new IllegalArgumentException("Provide one --orderId with 1-32 letters, digits or hyphens");
    }
    String id = values.get(0);
    publisher.publishEvent(new OrderCreated(id));
    log.info("Publisher completed for {}", id);
  }
}

@Component
class OrderListener {
  private static final Logger log = LoggerFactory.getLogger(OrderListener.class);

  @EventListener
  public void onOrderCreated(OrderCreated event) {
    if (event.orderId().equals("FAIL")) {
      throw new IllegalStateException("Simulated listener failure");
    }
    log.info("Listener received {}", event.orderId());
  }
}
```

Component scanning discovers the runner and listener because they share the application package. `OrderCreated` represents an in-memory notification, not a saved order.

## ▶️ Step 3: Run and Inspect Delivery

From the directory containing `pom.xml`, run:

```bash
mvn -q spring-boot:run -Dspring-boot.run.arguments=--orderId=order-123
```

Among the startup logs, expect these messages in this order (timestamps and prefixes vary):

```text
Listener received order-123
Publisher completed for order-123
```

The listener completes before `publishEvent` returns. There is no need to stop a server: this non-web application exits after the runner finishes.

## 🧪 Step 4: Check Failure Paths

Run each command separately:

```bash
mvn -q spring-boot:run
mvn -q spring-boot:run -Dspring-boot.run.arguments=--orderId=FAIL
```

The first run exits nonzero with the validation message. The second exits nonzero with `Simulated listener failure`; it does not log `Publisher completed for FAIL`. Spring Boot reports the failure in its startup error output. In the default synchronous configuration, an unchecked listener failure propagates to the publisher and may prevent later listeners from running; a custom executor or error handler changes this behavior.

For automated checks, assert both the event and failure behavior in integration tests. If work must run after a database commit, consider `@TransactionalEventListener` and test rollback and transaction boundaries; without an active transaction it does not run by default. For asynchronous work, configure and test an executor, exception handling, and shutdown explicitly. Neither option makes events durable; use a transactional outbox and a broker when delivery must survive process failure.

## 🛠️ Step 5: Security and Cleanup

This demo has no authentication or authorization and accepts only a restricted, non-sensitive identifier for logging. Do not publish passwords, tokens, personal data, or untrusted input in events or logs. An application exposing this behavior externally needs authentication, authorization, input limits, and a threat review; in-process events do not create a security boundary.

Delete the example working directory when finished. Maven may retain downloaded dependencies in its local cache; remove only entries you no longer need. No persistent order or service was created.

---

## 🏁 Conclusion

You published a plain Java event, handled it with `@EventListener`, and observed that a synchronous listener failure reaches the caller. Choose an explicit persistence and delivery strategy before using events for critical work.
