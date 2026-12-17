---
title: 'Distributed Tracing in Spring Boot with OpenTelemetry'
publishedDate: '2026-09-03'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Instrument two Spring Boot services with OpenTelemetry, propagate one trace through an HTTP call, export it over OTLP, and verify the span tree in Jaeger.'
thumbnail: '/images/spring-boot-opentelemetry-tracing-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'cyan'
  - id: 'opentelemetry'
    name: 'OpenTelemetry'
    color: 'purple'
---

A request that crosses service boundaries is difficult to debug when each service has only its own logs and timings. This tutorial instruments a small Spring Boot checkout-to-inventory flow, exports one distributed trace, and checks that both services appear under the same trace ID.

## 🌟 Overview

A trace is the end-to-end record of one operation. Its spans describe work at each boundary: the incoming request to `checkout-api`, the HTTP call it makes, and the request received by `inventory-api`. A shared trace context connects those spans, so the slow or failed part is visible without guessing from timestamps.

```mermaid
flowchart LR
  accTitle: Distributed tracing request flow
  accDescr: A client calls checkout-api, which calls inventory-api with trace context. Both services send OTLP traces to Jaeger.
  Client[Client] --> Checkout[checkout-api]
  Checkout -->|HTTP with trace context| Inventory[inventory-api]
  Checkout -.->|OTLP traces| Jaeger[Jaeger]
  Inventory -.->|OTLP traces| Jaeger
```

This example uses Spring Boot 4.2.0's OpenTelemetry starter and OTLP/HTTP. Spring creates the server observations and configures trace propagation for an auto-configured `RestClient.Builder`; the application does not manually create spans or copy `traceparent` headers. The relevant behavior is described in the official [Spring Boot tracing reference](https://docs.spring.io/spring-boot/reference/actuator/tracing.html) and [OpenTelemetry configuration reference](https://docs.spring.io/spring-boot/reference/actuator/observability.html). Boot 4.2.0 is the release used here; when working on another Boot line, check its starter names and tracing properties in that release's reference.

## 📋 Prerequisites

- Java 17 or newer and Maven 3.6.3 or newer.
- Docker with permission to publish local ports.
- A Spring Boot 4.2.0 Maven project, or the ability to create the project shown below.
- Basic familiarity with Spring MVC, HTTP, and environment variables.

The demo runs two instances of one application, each with a different role and service name. Jaeger 2.23.0 is used as a local trace backend; its all-in-one image keeps data in memory, so it is for development and verification, not durable production storage.

## 🛠️ Step 1: Add Spring Boot and OpenTelemetry Dependencies

Use the Spring Boot parent to manage dependency versions. The `spring-boot-starter-opentelemetry` starter wires Spring's tracing support to OpenTelemetry and OTLP; `spring-boot-starter-webmvc` supplies the servlet-based HTTP endpoints. The separate `spring-boot-starter-restclient` supplies the auto-configured `RestClient.Builder` used by checkout. The Spring Boot [4.2.0 release notes](https://spring.io/blog/2026/11/19/spring-boot-4-2-0-available-now) and [tracing guide](https://docs.spring.io/spring-boot/reference/actuator/tracing.html) document this setup.

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.2.0</version>
    <relativePath/>
  </parent>
  <groupId>dev.example</groupId>
  <artifactId>trace-demo</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-webmvc</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-restclient</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-opentelemetry</artifactId>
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

## 🛠️ Step 2: Create Two Service Roles

Both instances use the same executable. `APP_ROLE` determines which controller is registered, while the checkout role calls the inventory URL. This keeps the tutorial small without pretending that two different spans in one process prove distributed propagation. Place the four Java files in `src/main/java/dev/example/tracing/` and the configuration from Step 3 in `src/main/resources/application.yaml`.

```java filename="TraceDemoApplication.java"
package dev.example.tracing;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class TraceDemoApplication {

    public static void main(String[] args) {
        SpringApplication.run(TraceDemoApplication.class, args);
    }
}
```

Build the client with Spring's injected builder. This detail matters: Spring Boot instruments the auto-configured builder for trace propagation; creating a separate client with `RestClient.create()` bypasses that setup. The official [tracing guide](https://docs.spring.io/spring-boot/reference/actuator/tracing.html#actuator.micrometer-tracing.propagating-traces) calls out this requirement.

```java filename="CheckoutClientConfiguration.java"
package dev.example.tracing;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.client.RestClient;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "app.role", havingValue = "checkout")
class CheckoutClientConfiguration {

    @Bean
    RestClient inventoryClient(
            RestClient.Builder builder,
            @Value("${inventory.base-url}") String inventoryBaseUrl) {
        return builder.baseUrl(inventoryBaseUrl).build();
    }
}
```

The checkout controller performs one downstream request and returns its result. `RestClient` is synchronous, which makes the parent-child call sequence easy to follow in this focused example.

```java filename="CheckoutController.java"
package dev.example.tracing;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;

@RestController
@ConditionalOnProperty(name = "app.role", havingValue = "checkout")
class CheckoutController {

    private final RestClient inventoryClient;

    CheckoutController(RestClient inventoryClient) {
        this.inventoryClient = inventoryClient;
    }

    @GetMapping("/checkout/{sku}")
    String checkout(@PathVariable String sku) {
        String stock = inventoryClient.get()
                .uri("/stock/{sku}", sku)
                .retrieve()
                .body(String.class);
        return "checkout=" + sku + ", " + stock;
    }
}
```

The inventory role handles the incoming call. Its server span will be a child in the checkout trace when the propagated context reaches this endpoint.

```java filename="InventoryController.java"
package dev.example.tracing;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(name = "app.role", havingValue = "inventory")
class InventoryController {

    @GetMapping("/stock/{sku}")
    String stock(@PathVariable String sku) {
        return "available:" + sku;
    }
}
```

## 🛠️ Step 3: Set the Service Names and OTLP Endpoint

Give each process a stable `service.name`; otherwise, traces from both roles can be hard to distinguish in the backend. The sample sets the resource attribute through Spring Boot and configures a trace-specific OTLP/HTTP endpoint. The `/v1/traces` path is part of this signal-specific endpoint.

```yaml filename="application.yaml"
app:
  role: ${APP_ROLE:checkout}
server:
  port: ${SERVER_PORT:8080}
inventory:
  base-url: ${INVENTORY_BASE_URL:http://localhost:8081}
management:
  otlp:
    metrics:
      export:
        enabled: false
  tracing:
    sampling:
      probability: 1.0
  opentelemetry:
    resource-attributes:
      service.name: ${SERVICE_NAME:trace-demo}
    tracing:
      export:
        otlp:
          endpoint: ${OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:http://localhost:4318/v1/traces}
```

A sampling probability of `1.0` makes every request visible while validating the demo; it is not a production default. The demo disables the separate OTLP metrics exporter because this Jaeger setup is used only for traces; this does not disable trace export. Spring Boot's tracing guide documents the sampling property, and its [OpenTelemetry environment-variable mapping](https://docs.spring.io/spring-boot/reference/actuator/observability.html#actuator.micrometer-observation.opentelemetry) explains how OTLP endpoints map to Boot properties. Keep trace and service naming consistent across replicas of the same service, but different between distinct services.

## ▶️ Step 4: Start Jaeger and the Applications

Start Jaeger in a terminal. Its official [2.23 getting-started guide](https://www.jaegertracing.io/docs/2.23/getting-started/) lists the OTLP ports and UI port used here.

```bash
docker run --rm --name jaeger \
  -p 16686:16686 \
  -p 4317:4317 \
  -p 4318:4318 \
  cr.jaegertracing.io/jaegertracing/jaeger:2.23.0
```

Build the executable jar:

```bash
mvn clean package
```

In a second terminal, start the inventory instance. In a third terminal, start checkout. The explicit endpoint can be overridden for another local collector; keep the HTTP `/v1/traces` suffix when using this signal-specific property.

```bash
APP_ROLE=inventory SERVICE_NAME=inventory-api SERVER_PORT=8081 \
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4318/v1/traces \
java -jar target/trace-demo-0.0.1-SNAPSHOT.jar
```

```bash
APP_ROLE=checkout SERVICE_NAME=checkout-api SERVER_PORT=8080 \
INVENTORY_BASE_URL=http://localhost:8081 \
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4318/v1/traces \
java -jar target/trace-demo-0.0.1-SNAPSHOT.jar
```

Wait for both startup messages before sending a request. A connection-refused error at this point usually means the inventory process is not listening yet or the configured base URL points to the wrong port.

## 🧪 Step 5: Send a Request and Check the Trace

Call the checkout endpoint:

```bash
curl -i http://localhost:8080/checkout/SKU-42
```

The response should be HTTP 200 with this body:

```text
checkout=SKU-42, available:SKU-42
```

Open [Jaeger's local UI](http://localhost:16686), select `checkout-api` as the service, and search recent traces. Export is asynchronous, so wait a few seconds and refresh if the first search is empty. Open the trace for `GET /checkout/{sku}`. The exact operation label can vary with instrumentation versions, but the trace should contain a checkout server span, an HTTP client span for the inventory call, and an inventory server span. All three share one trace ID, and the inventory server span is nested under the client call.

This verifies more than successful HTTP responses: it confirms the backend received spans and that propagation joined the work across the network. The [W3C Trace Context specification](https://www.w3.org/TR/trace-context/) defines the interoperable context carried by headers such as `traceparent`; Boot's configured client handles that propagation here.

## 🛠️ Step 6: Diagnose Missing or Fragmented Traces

When Jaeger shows no result, check the endpoint first. The application must reach port `4318`, and the trace-specific URL must end in `/v1/traces`. Confirm Jaeger started successfully, both Java processes logged no exporter connection errors, and the request reached the application. If the app is deployed in a container, `localhost` refers to that container, not the Jaeger container; use the collector's service DNS name instead.

If the checkout and inventory spans appear under separate trace IDs, inspect the client configuration. The bean must receive Spring's `RestClient.Builder`; a manually created client or a client built in a different process without instrumentation will not carry the current context. Also verify the inventory request arrives through the same application instance you are querying.

If traces appear intermittently, check sampling. The demo sets probability to `1.0`; production sampling may intentionally discard most root requests. During production rollout, use a deliberate parent-based sampling policy and verify that downstream services respect the sampled decision. Do not solve missing telemetry by keeping every request sampled indefinitely.

---

## 🏁 Conclusion

The OpenTelemetry starter records Spring's incoming requests, while the auto-configured `RestClient.Builder` carries the trace context into the inventory service and OTLP delivers the connected spans to Jaeger. The next production step is to route OTLP through a managed Collector, replace always-on sampling with a workload-appropriate policy, and review span attributes for secrets, personal data, and unbounded identifiers.
