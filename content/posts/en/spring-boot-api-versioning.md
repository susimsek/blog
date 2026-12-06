---
title: 'API Versioning with Spring Boot'
publishedDate: '2026-11-30'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Build and test two versions of a Spring MVC endpoint using a request header, and understand version errors, caching, and security boundaries.'
thumbnail: '/images/spring-boot-api-versioning-thumbnail.webp'
topics:
  - id: spring-boot
    name: Spring Boot
    color: green
  - id: java
    name: Java
    color: red
---

An API can evolve without forcing every client to migrate on the same day. This tutorial exposes two representations at one URL and makes the client select a version explicitly.

## 🌟 What You Will Build

You will run a small Spring MVC service with an `API-Version` header and two fixed mappings. Version `1.0` returns a name; `2.0` adds a currency. Missing or unsupported versions are rejected. This example targets Spring Boot `4.0.3`, which manages Spring Framework `7.0.5`; the `version` mapping attribute and `configureApiVersioning` shown here are Framework 7 features, not a drop-in solution for Spring Boot 3 or earlier.

## 📋 Prerequisites

- JDK 25, Maven 3.6.3 or newer, and `curl`. Spring Boot 4.0.3 requires at least Java 17; check compatibility before choosing a different JDK.
- Network access to Maven Central for the first build and a free local port `18080`.
- A terminal with a POSIX shell. The sample needs no database or credentials.

## 🛠️ Step 1: Create the Project

Create an empty directory named `api-versioning` and add `pom.xml` at its root. The parent pins Spring Boot to `4.0.3` and manages the versions of the MVC starter and plugin.

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.0.3</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>api-versioning</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-webmvc</artifactId>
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

## 🛠️ Step 2: Configure Versioning and the Controller

Create `src/main/java/com/example/versioning/VersioningApplication.java`. The header resolver enables MVC versioning; supported versions are detected from the controller mappings. The mappings below are fixed: `1.0` does not automatically match `2.0`.

```java filename="VersioningApplication.java"
package com.example.versioning;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.config.annotation.ApiVersionConfigurer;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@SpringBootApplication
public class VersioningApplication {
    public static void main(String[] args) {
        SpringApplication.run(VersioningApplication.class, args);
    }
}

@Configuration
class WebConfiguration implements WebMvcConfigurer {
    @Override
    public void configureApiVersioning(ApiVersionConfigurer configurer) {
        configurer.useRequestHeader("API-Version");
    }
}

@RestController
@RequestMapping("/products/42")
class ProductController {
    record ProductV1(long id, String name) {}
    record ProductV2(long id, String name, String currency) {}

    @GetMapping(version = "1.0")
    ResponseEntity<ProductV1> v1() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new ProductV1(42, "Notebook"));
    }

    @GetMapping(version = "2.0")
    ResponseEntity<ProductV2> v2() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new ProductV2(42, "Notebook", "USD"));
    }
}
```

The `1.0` and `2.0` representations are intentionally different. A baseline mapping such as `1.0+` has different matching rules and still requires the requested version to be supported. See the [Spring MVC versioning reference](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-config/api-version.html) and [mapping reference](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html).

## ▶️ Step 3: Run Locally

From the project root, start the service bound only to loopback:

```bash
mvn spring-boot:run -Dspring-boot.run.arguments='--server.address=127.0.0.1 --server.port=18080'
```

Wait for the startup message. If Maven cannot resolve dependencies, check network access; if the port is in use, choose another port and update the commands below. Leave this terminal running.

## 🧪 Step 4: Verify Versions and Errors

In another terminal, request each version:

```bash
curl -i -H 'API-Version: 1.0' http://127.0.0.1:18080/products/42
curl -i -H 'API-Version: 2.0' http://127.0.0.1:18080/products/42
```

Both responses have status `200` and `Cache-Control: no-store`. Their JSON bodies are respectively:

```json
{ "id": 42, "name": "Notebook" }
```

```json
{ "id": 42, "name": "Notebook", "currency": "USD" }
```

Check rejection paths and a different URL:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18080/products/42
curl -s -o /dev/null -w '%{http_code}\n' -H 'API-Version: 3.0' http://127.0.0.1:18080/products/42
curl -s -o /dev/null -w '%{http_code}\n' -H 'API-Version: 1.0' http://127.0.0.1:18080/missing
```

The expected statuses are `400`, `400`, and `404`, respectively. A missing header and an unsupported version are different failures even though both return `400`; do not depend on the default error body as a stable public contract. Add explicit error handling and integration tests if clients need a documented error format.

## 🛠️ Step 5: Plan Client Migration and Cleanup

Publish both response schemas, announce a retirement date for `1.0`, observe version usage, and migrate clients before removing it. Path and media-type versioning are alternatives; choose one contract and test it through your actual gateway. Header-based selection needs cache awareness: this sample sends `no-store` on successful responses. If caching is enabled later, configure every relevant cache to distinguish `API-Version` and send an appropriate `Vary: API-Version`; verify error responses and intermediary behavior too.

The sample has no authentication, authorization, TLS, rate limiting, or input-backed data. Loopback binding limits this local run, but versioning is not a security boundary. Add and test those controls for the real deployment, protect both versions consistently, and do not expose this demo to an untrusted network. The commands above were tested locally on Java 25; other JDKs, gateways, caches, and production security controls were not tested. Stop the process with `Ctrl+C`; delete the `api-versioning` directory when finished. No remote resources are created.

---

## 🏁 Conclusion

You built two explicit Spring MVC API versions and checked the success and error paths. Before adopting this contract, test it with your clients and infrastructure and define a deprecation policy for older versions.
