---
title: 'Spring Boot Async Tasks with Virtual Thread'
publishedDate: '2026-06-15'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-15'
summary: 'Learn how to run asynchronous tasks with `@Async` on JDK 21 virtual threads in Spring Boot.'
thumbnail: '/images/spring-boot-async-virtual-thumbnail.webp'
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
  - id: 'async-tasks'
    name: 'Async Tasks'
    color: 'blue'
  - id: 'virtual-thread'
    name: 'Virtual Thread'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot 3.2+ lets you combine the simplicity of `@Async` with JDK 21 virtual threads for ultra-lightweight concurrency. Offload work to isolated virtual threads without complex pool configs.

---

## 🌟 Why Use Virtual Thread in Spring Boot?

- Lightweight: Virtual threads can reduce the cost of many waiting tasks.
- Asynchronous dispatch: `@Async` moves work to an executor; the work itself may still block.
- Capacity: Database connections, remote services, and CPU remain finite resources.
- Simple default: Enable the Boot-managed executor with one property when no custom executor overrides it.

---

## 📋 Prerequisites

- ☕ Java Development Kit (JDK) 21 or higher
- 📦 Spring Boot 3.2+
- 🔤 IDE (IntelliJ IDEA, Eclipse)
- Kotlin examples require the Kotlin Spring compiler plugin so Spring can proxy the service.

---

## 🛠️ Step 1: Add Dependencies

To enable async processing, include spring-boot-starter-web in your `pom.xml` or `build.gradle` file.

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-web'
```

---

## 🛠️ Step 2: Enable Virtual Threads

Add to `application.yml` or `application.properties`:

```yaml filename="application.yml"
spring:
  threads:
    virtual:
      enabled: true
```

```properties filename="application.properties"
spring.threads.virtual.enabled=true
```

When applicable and not overridden by custom configuration, this setting affects the following:

- `applicationTaskExecutor` for `@Async` support
- Task scheduler for `@Scheduled` methods
- Servlet container thread pools (Tomcat/Jetty) to use virtual threads

The default proxy mode only intercepts calls from another bean. A call from one method to another on the same service bypasses `@Async`. Virtual threads do not make blocking operations non-blocking or remove downstream concurrency limits.

---

## 🛠️ Step 3: Enable Async Support

Annotate your main application class in Java or Kotlin:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="AsyncVirtualApplication.java"
package com.example.async;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableAsync;

@SpringBootApplication
@EnableAsync
public class AsyncVirtualApplication {
    public static void main(String[] args) {
        SpringApplication.run(AsyncVirtualApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="AsyncVirtualApplication.kt"
package com.example.async

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.scheduling.annotation.EnableAsync

@SpringBootApplication
@EnableAsync
class AsyncVirtualApplication

fun main(args: Array<String>) {
    runApplication<AsyncVirtualApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 4: Define an Async Service

Create a service with `@Async`. It will run each call on a new virtual thread.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="AsyncVirtualService.java"
package com.example.async;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.time.LocalTime;
import java.util.concurrent.CompletableFuture;

@Service
public class AsyncVirtualService {
  private static final Logger log = LoggerFactory.getLogger(AsyncVirtualService.class);

  @Async
  public void runTask() {
    log.info("[{}] Async start on {}", LocalTime.now(), Thread.currentThread());
    try {
      Thread.sleep(1000);
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      return;
    }
    log.info("[{}] Async end on {}", LocalTime.now(), Thread.currentThread());
  }

  @Async
  public CompletableFuture<String> runAndReturn() {
    try {
      Thread.sleep(500);
      return CompletableFuture.completedFuture("Completed");
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      return CompletableFuture.failedFuture(interrupted);
    }
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="AsyncVirtualService.kt"
package com.example.async

import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Service

import java.time.LocalTime
import java.util.concurrent.CompletableFuture

@Service
class AsyncVirtualService {
  private val log = LoggerFactory.getLogger(AsyncVirtualService::class.java)

  @Async
  fun runTask() {
    log.info("[{}] Async start on {}", LocalTime.now(), Thread.currentThread())
    try {
      Thread.sleep(1000)
    } catch (interrupted: InterruptedException) {
      Thread.currentThread().interrupt()
      return
    }
    log.info("[{}] Async end on {}", LocalTime.now(), Thread.currentThread())
  }

  @Async
  fun runAndReturn(): CompletableFuture<String> {
    return try {
      Thread.sleep(500)
      CompletableFuture.completedFuture("Completed")
    } catch (interrupted: InterruptedException) {
      Thread.currentThread().interrupt()
      CompletableFuture.failedFuture(interrupted)
    }
  }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 5: Trigger via REST Controller

Expose endpoints to invoke your async methods:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="AsyncVirtualController.java"
package com.example.async;

import java.util.concurrent.CompletableFuture;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/async")
public class AsyncVirtualController {

  private final AsyncVirtualService service;

  public AsyncVirtualController(AsyncVirtualService service) {
    this.service = service;
  }

  @GetMapping("/run")
  public String triggerRun() {
    service.runTask();
    return "Async virtual thread task triggered";
  }

  @GetMapping("/run-return")
  public CompletableFuture<String> triggerRunAndReturn() {
    return service.runAndReturn();
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="AsyncVirtualController.kt"
package com.example.async

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

import java.util.concurrent.CompletableFuture

@RestController
@RequestMapping("/async")
class AsyncVirtualController(private val service: AsyncVirtualService) {

  @GetMapping("/run")
  fun triggerRun(): String {
    service.runTask()
    return "Async virtual thread task triggered"
  }

  @GetMapping("/run-return")
  fun triggerRunAndReturn(): CompletableFuture<String> {
    return service.runAndReturn()
  }
}
```

</TabItem>

</Tabs>

:::warning
The `/run` response confirms dispatch, not successful completion; configure an `AsyncUncaughtExceptionHandler` or use a future when failures must be observed.
:::

The other endpoint returns the future to Spring MVC instead of blocking the request thread with `get()`.

---

## ▶️ Run the App

```bash
./mvnw spring-boot:run
# or
gradle bootRun
```

---

## 🧪 Test Endpoints

Trigger void task

```bash
curl http://localhost:8080/async/run
```

Check logs for virtual thread start/end.

Trigger task with return

```bash
curl http://localhost:8080/async/run-return
# returns "Completed"
```

---

## 🏁 Conclusion

The example enables virtual threads and invokes `@Async` methods through REST endpoints. Check the task logs to follow execution after each request.
