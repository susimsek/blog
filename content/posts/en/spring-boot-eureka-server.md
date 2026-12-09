---
title: 'Spring Boot Eureka Server'
publishedDate: '2026-06-10'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-10'
summary: 'Learn how to set up and configure a Spring Boot Eureka Server for service discovery in microservices architecture.'
thumbnail: '/images/spring-boot-eureka-server-thumbnail.webp'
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
  - id: 'eureka-server'
    name: 'Eureka Server'
    color: 'blue'
  - id: 'microservice'
    name: 'Microservice'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot Eureka Server is a service registry that enables service discovery in a microservices architecture. It allows microservices to register themselves and discover other services dynamically. This guide will walk you through setting up and configuring a Spring Boot Eureka Server.

---

## 🌟 Why Use Eureka Server?

- Service Discovery: Automatically register and discover microservices.
- Load Balancing: Eureka's registry can be used with Spring Cloud LoadBalancer to select service instances on the client side.
- Failover Support: Services can find alternative instances if one fails.
- Scalability: Easily scale microservices without manual configuration.
- Spring Cloud Integration: Works seamlessly with Spring Boot applications.

---

## 📋 Prerequisites

Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- Two separate Spring Boot projects with a compatible Spring Cloud BOM. For example, Spring Boot 3.5.x uses the 2025.0.x release train; check the [compatibility table](https://spring.io/projects/spring-cloud/) and import the BOM in both projects. Kotlin projects need the Kotlin Spring plugin.

---

## 🛠️ Step 1: Add Dependencies

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-netflix-eureka-server</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.cloud:spring-cloud-starter-netflix-eureka-server'
```

---

## 🛠️ Step 2: Create the Eureka Server Application

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="EurekaServerApplication.java"
package com.example.eurekaserver;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.netflix.eureka.server.EnableEurekaServer;

@SpringBootApplication
@EnableEurekaServer
public class EurekaServerApplication {
    public static void main(String[] args) {
        SpringApplication.run(EurekaServerApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="EurekaServerApplication.kt"
package com.example.eurekaserver

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.cloud.netflix.eureka.server.EnableEurekaServer

@SpringBootApplication
@EnableEurekaServer
class EurekaServerApplication

fun main(args: Array<String>) {
    runApplication<EurekaServerApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 3: Configure the Eureka Server

Create an `application.yml` file for Eureka Server configuration.

```yaml filename="application.yml"
server:
  port: 8761
spring:
  application:
    name: eureka-server
eureka:
  client:
    register-with-eureka: false
    fetch-registry: false
  server:
    wait-time-in-ms-when-sync-empty: 5
```

> Note: The Eureka Server does not register itself.

---

## ▶️ Running the Eureka Server

Start the Eureka Server application:

```bash
./mvnw spring-boot:run
```

or using Gradle:

```bash
gradle bootRun
```

Access the Eureka Server dashboard:

[Open the Eureka dashboard](http://localhost:8761/).

---

## 🛠️ Step 4: Register a Client Application

### Add Dependencies

Add the Eureka Client starter to the separate client project, together with `spring-boot-starter-web` for the sample REST controller. The snippets assume the compatible Spring Cloud BOM is already imported.

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-netflix-eureka-client</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.cloud:spring-cloud-starter-netflix-eureka-client'
```

### Client Application Configuration

In the client's `application.yml`, add the following:

```yaml filename="application.yml"
spring:
  application:
    name: eureka-client
eureka:
  client:
    service-url:
      defaultZone: http://localhost:8761/eureka/
```

### Client Application Code

The sample below provides a minimal client implementation so you can validate registration with the server. It does not demonstrate service-to-service calls or load balancing; those require a separately configured load-balanced client. See the [Spring Cloud Netflix documentation](https://docs.spring.io/spring-cloud-netflix/reference/4.3/spring-cloud-netflix.html) for Eureka integration.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="EurekaClientApplication.java"
package com.example.eurekaclient;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@SpringBootApplication
@RestController
@RequestMapping("/client")
public class EurekaClientApplication {

    @GetMapping
    public String getClientMessage() {
        return "Hello from Eureka Client!";
    }

    public static void main(String[] args) {
        SpringApplication.run(EurekaClientApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="EurekaClientApplication.kt"
package com.example.eurekaclient

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@SpringBootApplication
@RestController
@RequestMapping("/client")
class EurekaClientApplication {

    @GetMapping
    fun getClientMessage(): String {
        return "Hello from Eureka Client!"
    }
}

fun main(args: Array<String>) {
    runApplication<EurekaClientApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## ▶️ Running the Client Application

Run the Eureka Client application:

```bash
./mvnw spring-boot:run
```

or using Gradle:

```bash
gradle bootRun
```

Check if the client has registered with Eureka Server by visiting:

[Open the Eureka dashboard](http://localhost:8761/).

---

## 🏁 Conclusion

The example starts a Eureka registry and registers a client with it. Check the registry after starting both applications to see the registered service.
