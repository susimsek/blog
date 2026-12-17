---
title: 'Dependency Injection in Spring Boot'
publishedDate: '2026-05-26'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-05-26'
summary: 'Learn how Dependency Injection (DI) works in Spring Boot, including examples in Java and Kotlin. Covers key concepts, annotations, and practical use cases.'
thumbnail: '/images/spring-boot-di-thumbnail.webp'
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
  - id: 'dependency-injection'
    name: 'Dependency Injection'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Dependency Injection (DI) is a fundamental concept in Spring Boot that helps achieve loose coupling and increased testability. This guide demonstrates how to use DI in Spring Boot with practical examples in Java and Kotlin.

---

## 🌟 Why Use Dependency Injection?

Dependency Injection allows developers to manage and inject dependencies into classes without manually instantiating them. This leads to:

- Better code modularity
- Simplified testing
- Easier maintenance

---

## 📋 Prerequisites

📋 Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 🔤 A Java IDE (e.g., IntelliJ IDEA, Eclipse)

---

## 🛠️ Step 1: Add Dependencies

Include the necessary Spring Boot dependencies:

<Tabs groupId="build-tool">
<TabItem value="maven" label="Maven">

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
```

</TabItem>
<TabItem value="gradle" label="Gradle">

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-web'
```

</TabItem>
</Tabs>

---

## 🛠️ Step 2: Create a Service

Define a simple service to demonstrate DI.

<Tabs groupId="language">

<TabItem value="java" label="Java">

Service

```java filename="UserService.java"
package com.example.demo.service;

import org.springframework.stereotype.Service;

@Service
public class UserService {

    public String getUserById(String id) {
        return "User with ID: " + id;
    }

    public String getAllUsers() {
        return "Fetching all users.";
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

Service

```kotlin filename="UserService.kt"
package com.example.demo.service

import org.springframework.stereotype.Service

@Service
class UserService {

    fun getUserById(id: String): String {
        return "User with ID: $id"
    }

    fun getAllUsers(): String {
        return "Fetching all users."
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 3: Inject Dependencies

Use annotations to inject the service into other components.

<Tabs groupId="language">

<TabItem value="java" label="Java">

Controller

```java filename="UserController.java" {13-17}
package com.example.demo.controller;

import com.example.demo.service.UserService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/users")
public class UserController {

    private final UserService userService;

    public UserController(UserService userService) {
        this.userService = userService;
    }

    @GetMapping("/{id}")
    public String getUserById(@PathVariable("id") String id) {
        return userService.getUserById(id);
    }

    @GetMapping
    public String getAllUsers() {
        return userService.getAllUsers();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

Controller

```kotlin filename="UserController.kt" {10-12}
package com.example.demo.controller

import com.example.demo.service.UserService
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/users")
class UserController(
    private val userService: UserService
) {

    @GetMapping("/{id}")
    fun getUserById(@PathVariable("id") id: String): String = userService.getUserById(id)

    @GetMapping
    fun getAllUsers(): String = userService.getAllUsers()
}
```

</TabItem>

</Tabs>

---

## ▶️ Running the Application

Run the application using the following commands:

Spring Boot (Java/Kotlin):
Run the application with either stack to confirm the baseline setup is working before deeper tests.

```bash
./mvnw spring-boot:run
```

Access the API at `http://localhost:8080/api/users`.

---

## 🧪 Test the API

You can test the API using the following cURL commands:

### Fetch all users

Use this request to verify the list endpoint and validate the default response shape.

```bash
curl -X GET http://localhost:8080/api/users
```

### Fetch a user by ID

Use this request to validate path-variable handling and single-resource retrieval behavior.

```bash
curl -X GET http://localhost:8080/api/users/1
```

---

## 🏁 Conclusion

The controller receives its service through dependency injection, keeping object creation out of the request handler. Call the endpoint to see the injected service in use.
