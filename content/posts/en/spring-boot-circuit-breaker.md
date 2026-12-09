---
title: 'Spring Boot Circuit Breaker'
publishedDate: '2026-06-11'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-11'
summary: 'Learn how to implement Circuit Breaker in Spring Boot applications for resilient microservices.'
thumbnail: '/images/spring-boot-circuit-breaker-thumbnail.webp'
readingTime: '3 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'spring-cloud'
    name: 'Spring Cloud'
    color: 'pink'
  - id: 'circuit-breaker'
    name: 'Circuit Breaker'
    color: 'blue'
  - id: 'microservice'
    name: 'Microservice'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot Circuit Breaker is a fault-tolerance mechanism used to prevent cascading failures in a microservices architecture. It helps applications handle failures gracefully by detecting failures and stopping excessive requests to unhealthy services. This guide will walk you through implementing Circuit Breaker using Resilience4j in Spring Boot.

---

## 🌟 Why Use Circuit Breaker?

- Prevents cascading failures in microservices.
- Improves application resilience by stopping excessive failed requests.
- Tests recovery through limited half-open calls after the open interval.
- Reduces latency by preventing unnecessary waits for failed services.
- Can be combined with a separately configured retry policy.

---

## 📋 Prerequisites

Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 🌐 A Spring Boot 3.x project; Kotlin examples also need the Kotlin Spring plugin
- 🛠 A REST API to demonstrate Circuit Breaker behavior

---

## 🛠️ Step 1: Add Dependencies

Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-aop</artifactId>
</dependency>
<dependency>
  <groupId>io.github.resilience4j</groupId>
  <artifactId>resilience4j-spring-boot3</artifactId>
  <version>2.2.0</version>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-web'
implementation 'org.springframework.boot:spring-boot-starter-aop'
implementation 'io.github.resilience4j:resilience4j-spring-boot3:2.2.0'
```

These excerpts assume Spring Boot dependency management. The Resilience4j annotation requires its Spring Boot integration and AOP; the Spring Cloud circuit-breaker factory starter alone does not enable this annotation. Calls must enter the service through the Spring proxy, not through self-invocation.

---

## 🛠️ Step 2: Configure Circuit Breaker Properties

Define Circuit Breaker settings in `application.yml`.

```yaml filename="application.yml"
resilience4j:
  circuitbreaker:
    instances:
      externalService:
        failure-rate-threshold: 50
        slow-call-rate-threshold: 50
        slow-call-duration-threshold: 2000ms
        permitted-number-of-calls-in-half-open-state: 3
        sliding-window-size: 10
        minimum-number-of-calls: 5
        wait-duration-in-open-state: 5s
```

Replace `unreliable-service` with a reachable test service or intentionally leave it unavailable to exercise the fallback. A circuit breaker is not a network timeout: configure connection and read timeouts separately before using a real downstream service.

---

## 🛠️ Step 3: Implement Circuit Breaker in a REST Service

### Create a Service to Call an External API

The service calls an external API and defines a fallback for failed calls.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ExternalService.java"
package com.example.circuitbreaker.service;

import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

@Service
public class ExternalService {

    private final RestTemplate restTemplate = new RestTemplate();

    @CircuitBreaker(name = "externalService", fallbackMethod = "fallbackResponse")
    public String callExternalAPI() {
        return restTemplate.getForObject("http://unreliable-service/api/data", String.class);
    }

    public String fallbackResponse(Exception e) {
        return "Fallback response: Service is unavailable!";
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ExternalService.kt"
package com.example.circuitbreaker.service

import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker
import org.springframework.stereotype.Service
import org.springframework.web.client.RestTemplate

@Service
class ExternalService {
    private val restTemplate = RestTemplate()

    @CircuitBreaker(name = "externalService", fallbackMethod = "fallbackResponse")
    fun callExternalAPI(): String {
        return restTemplate.getForObject("http://unreliable-service/api/data", String::class.java) ?: ""
    }

    fun fallbackResponse(e: Exception): String {
        return "Fallback response: Service is unavailable!"
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 4: Create a REST Controller

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="CircuitBreakerController.java"
package com.example.circuitbreaker.controller;

import com.example.circuitbreaker.service.ExternalService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class CircuitBreakerController {

    private final ExternalService externalService;

    public CircuitBreakerController(ExternalService externalService) {
        this.externalService = externalService;
    }

    @GetMapping("/data")
    public String fetchData() {
        return externalService.callExternalAPI();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="CircuitBreakerController.kt"
package com.example.circuitbreaker.controller

import com.example.circuitbreaker.service.ExternalService
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api")
class CircuitBreakerController(private val externalService: ExternalService) {

    @GetMapping("/data")
    fun fetchData(): String {
        return externalService.callExternalAPI()
    }
}
```

</TabItem>

</Tabs>

---

## ▶️ Running the Application

Start the application:

```bash
./mvnw spring-boot:run
```

or using Gradle:

```bash
gradle bootRun
```

## 🧪 Test the Circuit Breaker

Test the Circuit Breaker:

```bash
curl -X GET http://localhost:8080/api/data
```

With the downstream unavailable, the response is the fallback text. After at least five failed calls the circuit can open; calls while open use the fallback without reaching the downstream. After five seconds, up to three half-open calls probe recovery. A fallback response alone does not prove the state transition; inspect breaker metrics or events to verify it.

---

## 🏁 Conclusion

The service wraps an external API call with a Resilience4j circuit breaker and exposes it through a controller. Test the endpoint with the downstream service unavailable to examine the failure path.
