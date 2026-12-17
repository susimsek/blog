---
title: 'Aspect-Oriented Programming in Spring Boot'
publishedDate: '2026-05-27'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-05-27'
summary: 'Learn how to implement Aspect-Oriented Programming (AOP) in Spring Boot using Java and Kotlin. Covers core concepts, use cases, and practical examples.'
thumbnail: '/images/spring-boot-aop-thumbnail.webp'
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
  - id: 'aop'
    name: 'AOP'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Aspect-Oriented Programming (AOP) provides a way to modularize cross-cutting concerns, such as logging, transaction management, and security. This guide demonstrates how to implement AOP in Spring Boot with examples in Java and Kotlin.

---

## 🌟 Why Use AOP?

AOP enables developers to separate concerns that affect multiple parts of an application, like logging or security, into reusable aspects. This approach promotes cleaner code, improved maintainability, and reduced redundancy.

---

## 📋 Prerequisites

📋 Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 🔤 A Java IDE (e.g., IntelliJ IDEA, Eclipse)

---

## 🛠️ Step 1: Add Dependencies

Include the following dependencies in your project:

Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-aop</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-aop'
implementation 'org.springframework.boot:spring-boot-starter-web'
```

---

## 🛠️ Step 2: Define a Service

Create a simple service to demonstrate AOP.

For Kotlin, use a Spring Initializr project with the `kotlin-spring` compiler plugin so Spring can proxy the service class.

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

## 🛠️ Step 3: Create an Aspect

Define an aspect to log method execution details.

<Tabs groupId="language">

<TabItem value="java" label="Java">

Aspect

```java filename="LoggingAspect.java" {15}
package com.example.demo.aspect;

import org.aspectj.lang.annotation.Aspect;
import org.aspectj.lang.annotation.Before;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

@Aspect
@Component
public class LoggingAspect {

    private static final Logger logger = LoggerFactory.getLogger(LoggingAspect.class);

    @Before("execution(* com.example.demo.service.UserService.*(..))")
    public void logBefore() {
        logger.info("Method execution started.");
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

Aspect

```kotlin filename="LoggingAspect.kt" {14}
package com.example.demo.aspect

import org.aspectj.lang.annotation.Aspect
import org.aspectj.lang.annotation.Before
import org.slf4j.LoggerFactory
import org.springframework.stereotype.Component

@Aspect
@Component
class LoggingAspect {

    private val logger = LoggerFactory.getLogger(LoggingAspect::class.java)

    @Before("execution(* com.example.demo.service.UserService.*(..))")
    fun logBefore() {
        logger.info("Method execution started.")
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 4: Create a Controller

Expose the service methods through a REST controller.

<Tabs groupId="language">

<TabItem value="java" label="Java">

Controller

```java filename="UserController.java"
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

```kotlin filename="UserController.kt"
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

## 🧪 Testing the API

You can test the API using the following cURL commands:

- Fetch all users:

```bash
curl -X GET http://localhost:8080/api/users
```

- Fetch a user by ID:

```bash
curl -X GET http://localhost:8080/api/users/1
```

---

## 🏁 Conclusion

The aspect logs service method execution separately from the service and controller code. Call the user endpoints and inspect the logs to see the advice run.
