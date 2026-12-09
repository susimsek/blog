---
title: 'Spring Boot Redis Caching'
publishedDate: '2026-06-01'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-01'
summary: 'Learn how to implement Redis caching in your Spring Boot application to improve performance and efficiency.'
thumbnail: '/images/spring-boot-redis-thumbnail.webp'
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
  - id: 'redis'
    name: 'Redis'
    color: 'orange'
  - id: 'caching'
    name: 'Caching'
    color: 'brown'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Redis is a powerful in-memory data store often used for caching, messaging, and real-time data management. This guide explains how to integrate Redis into a Spring Boot application using both Java and Kotlin.

---

## 🌟 Why Use Redis?

- High Performance: Redis provides extremely low latency for read and write operations.
- Versatile Data Structures: Supports strings, hashes, lists, sets, and more.
- Scalability: Ideal for distributed caching and real-time analytics.
- Integration: Easily integrates with Spring Boot for seamless development.

---

## 📋 Prerequisites

🗈 Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 🔤 A Java IDE (e.g., IntelliJ IDEA, Eclipse)
- 💠 Redis Server installed and running locally or accessible via a network
- A Spring Boot 3.x project with dependency management; for Kotlin, use a project configured with the Kotlin Spring plugin.

---

## 🛠️ Step 1: Add Dependencies

Add these dependencies to your Spring Boot 3.x project. The web starter provides the controller and embedded server, while the cache and Redis starters provide caching and the Redis connection. The Java example uses an explicit constructor, so Lombok is not required.

- Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-cache</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
```

- Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-web'
implementation 'org.springframework.boot:spring-boot-starter-cache'
implementation 'org.springframework.boot:spring-boot-starter-data-redis'
```

---

## 🛠️ Step 2: Configure Redis

Set up the Redis connection in your `application.properties` or `application.yml` file.

### Example Configuration:

Use this configuration as a baseline and adjust values for your local or production environment.

```properties filename="application.properties"
spring.data.redis.host=localhost
spring.data.redis.port=6379
```

For a Redis server configured for password authentication and TLS, add these properties instead of hard-coding a password:

```properties filename="application.properties"
spring.data.redis.password=${REDIS_PASSWORD}
spring.data.redis.ssl.enabled=true
```

Set `REDIS_PASSWORD` in the application's environment and configure the JVM to trust the server certificate. A plain local Redis server without TLS or authentication should use only the host and port settings above.

---

## 🛠️ Step 3: Enable Caching

Add the `@EnableCaching` annotation to your main application class to enable Spring's caching abstraction.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="RedisApplication.java"
package com.example.redis;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cache.annotation.EnableCaching;

@SpringBootApplication
@EnableCaching
public class RedisApplication {
  public static void main(String[] args) {
    SpringApplication.run(RedisApplication.class, args);
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="RedisApplication.kt"
package com.example.redis

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.cache.annotation.EnableCaching

@SpringBootApplication
@EnableCaching
class RedisApplication

fun main(args: Array<String>) {
  runApplication<RedisApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 4: Service Layer Example with Caching

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserService.java"
package com.example.redis.service;

import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

@Service
public class UserService {

  @Cacheable("users")
  public String getUserById(String id) {
    simulateSlowService();
    return "User with ID: " + id;
  }

  private void simulateSlowService() {
    try {
      Thread.sleep(3000L);
    } catch (InterruptedException e) {
      throw new IllegalStateException(e);
    }
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserService.kt"
package com.example.redis.service

import org.springframework.cache.annotation.Cacheable
import org.springframework.stereotype.Service

@Service
class UserService {

  @Cacheable("users")
  fun getUserById(id: String): String {
    simulateSlowService()
    return "User with ID: $id"
  }

  private fun simulateSlowService() {
    Thread.sleep(3000L)
  }
}
```

</TabItem>

</Tabs>

---

### Configuring TTL (Time-To-Live)

Set the cache expiration time in your `application.properties` file:

```properties filename="application.properties"
spring.cache.redis.time-to-live=600000
```

This sets the TTL to 10 minutes (600,000 milliseconds).

---

### Controller Example

Create a REST controller to expose the caching functionality.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserController.java"
package com.example.redis.controller;

import com.example.redis.service.UserService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/users")
public class UserController {

  private final UserService userService;

  public UserController(UserService userService) {
    this.userService = userService;
  }

  @GetMapping("/{id}")
  public String getUser(@PathVariable String id) {
    return userService.getUserById(id);
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserController.kt"
package com.example.redis.controller

import com.example.redis.service.UserService
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/users")
class UserController(
  private val userService: UserService
) {
  @GetMapping("/{id}")
  fun getUser(@PathVariable id: String): String = userService.getUserById(id)
}
```

</TabItem>

</Tabs>

---

## ▶️ Running the Application

Run the application using the following command:

```bash
./mvnw spring-boot:run
```

---

## 🧪 Testing the API

You can test the API using cURL or Postman:

- Fetch a User (cached):

```bash
curl -X GET http://localhost:8080/users/1
```

The response is `User with ID: 1`. The first call should take about three seconds; an immediate repeat should be faster because it uses the cached value. With a local Redis server, `redis-cli TTL 'users::1'` should return a positive number near 600 seconds after the first call. These timings are a local demonstration, not a performance guarantee.

---

## 🏁 Conclusion

The service uses Spring's cache abstraction with Redis and configures a TTL for cached data. Call the endpoint repeatedly and observe the cache behavior.
