---
title: 'Spring Boot GraalVM Native Application'
publishedDate: '2026-06-03'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-03'
summary: 'Learn how to build and deploy a Spring Boot application as a GraalVM native image for improved startup time and reduced resource usage.'
thumbnail: '/images/spring-boot-graalvm-thumbnail.webp'
readingTime: '2 min read'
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
  - id: 'graalvm'
    name: 'GraalVM'
    color: 'pink'
  - id: 'native-image'
    name: 'Native Image'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot with GraalVM Native enables developers to create applications that offer lightning-fast startup times, reduced memory consumption, and enhanced security. With native image support, your Spring Boot applications can efficiently run in resource-constrained environments, making them ideal for modern cloud-native architectures.

---

## 🌟 Why Build a Native Application with GraalVM?

- Faster Startup Times: Native images start much faster compared to JVM-based applications.
- Reduced Resource Usage: Native images consume less memory, making them ideal for cloud and containerized environments.
- Enhanced Security: Smaller runtime and reduced attack surface.

---

## 📋 Prerequisites

Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 🛠 GraalVM installed with native-image support
- 🕝 Maven or Gradle
- 🐳 Docker for building container images (optional)

---

## 🛠️ Step 1: Add Dependencies

Add the GraalVM Native Build Tools plugin to your `pom.xml` or `build.gradle` file.

Start with a Spring Boot 3.5 project from Spring Initializr with Spring Web and GraalVM Native Support. For Maven, use `spring-boot-starter-parent` and include both `spring-boot-maven-plugin` and the native plugin in the build; the parent supplies the `native` profile and plugin version. For Gradle, retain the generated Spring Boot and language plugins. Use the artifact/project name `myproject` for the executable below.

Maven:

```xml filename="pom.xml"
<plugin>
    <groupId>org.graalvm.buildtools</groupId>
    <artifactId>native-maven-plugin</artifactId>
</plugin>
```

Gradle:

```groovy filename="build.gradle"
plugins {
    id 'org.graalvm.buildtools.native' version '0.10.6'
}
```

---

## 🛠️ Step 2: Write a REST Controller

Create a simple REST endpoint to test the native image functionality.

<Tabs>

<TabItem value="java" label="Java">

```java filename="MyApplication.java"
package com.example.graalvmnative;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@SpringBootApplication
@RestController
public class MyApplication {

    public static void main(String[] args) {
        SpringApplication.run(MyApplication.class, args);
    }

    @GetMapping("/greeting")
    public String greeting() {
        return "Hello from GraalVM Native!";
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="MyApplication.kt"
package com.example.graalvmnative

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

@SpringBootApplication
@RestController
class MyApplication {

    @GetMapping("/greeting")
    fun greeting(): String = "Hello from GraalVM Native!"
}

fun main(args: Array<String>) {
    runApplication<MyApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 3: Build a Native Image

Maven:
Run the following command to create a native image:

```bash
mvn -Pnative native:compile
```

Gradle:
Run the following command:

```bash
gradle nativeCompile
```

---

## 🛠️ Step 4: Build a Docker Image

Spring Boot provides built-in support for creating Docker images with native executables.

Maven:

```bash
mvn -Pnative spring-boot:build-image -Dspring-boot.build-image.imageName=myproject:0.0.1-SNAPSHOT
```

Gradle:

```bash
gradle bootBuildImage --imageName=myproject:0.0.1-SNAPSHOT
```

The Docker image will be available locally and can be run using:

```bash
docker run --rm -p 8080:8080 myproject:0.0.1-SNAPSHOT
```

---

## ▶️ Running the Application

### Running Locally

You can run the native image directly:

```bash
./target/myproject
```

For Gradle, the executable is `./build/native/nativeCompile/myproject`. Run either the local executable or the container, not both on port 8080.

### Running in Docker

If you built the Docker image, run it using:

```bash
docker run --rm -p 8080:8080 myproject:0.0.1-SNAPSHOT
```

---

## 🧪 Testing the API

Test the REST endpoint using cURL or Postman:

```bash
curl -X GET http://localhost:8080/greeting
```

Expected output:

```plaintext filename="snippet.txt"
Hello from GraalVM Native!
```

---

## 🏁 Conclusion

The example builds a native Spring Boot application and packages it as a container image. Run it and call the REST endpoint to check the resulting executable.
