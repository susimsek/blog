---
title: 'Clean Coding Practices in Spring Boot'
publishedDate: '2026-05-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-05-30'
summary: 'Learn how to apply clean coding principles in Spring Boot projects. Includes best practices, examples, and benefits of using Lombok in Java and Kotlin clean code techniques.'
thumbnail: '/images/spring-boot-clean-coding-thumbnail.webp'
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
  - id: 'clean-coding'
    name: 'Clean Coding'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Clean coding practices ensure that your Spring Boot applications are maintainable, readable, and scalable. This guide provides essential tips and code examples to help you write cleaner and more efficient code in both Java and Kotlin.

---

## 🌟 Why Focus on Clean Coding?

Adopting clean coding principles helps to:

- Improve code readability and maintainability.
- Reduce technical debt.
- Make onboarding new developers easier.
- Enhance scalability and debugging processes.

---

## 📋 Prerequisites

📋 Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 🔤 A Java IDE (e.g., IntelliJ IDEA, Eclipse)
- 🛠️ Familiarity with Spring Boot basics

Start with an existing Spring Boot 3.x project in `com.example.cleanproject` with Spring Web, Spring Data JPA, and H2 Database dependencies. Use either the Java or Kotlin examples throughout, not both in the same project. The main application class must be in `com.example.cleanproject` so its subpackages are scanned. For Kotlin, include Kotlin reflection, Jackson's Kotlin module, and the `kotlin-spring` compiler plugin. The snippets below are components to add to that project, not a complete build file.

---

## 🛠️ Step 1: Structure Your Project

Organize your Spring Boot project for better clarity:

- Controller Layer: Handles incoming HTTP requests.
- Service Layer: Contains business logic.
- Repository Layer: Interacts with the database.

### Example Folder Structure:

This structure keeps layers separated and makes future refactoring safer as the project grows.

```text
src/main/java/com/example/cleanproject
├── controller
├── service
├── repository
├── entity
└── dto
```

---

## 🛠️ Step 2: Use Lombok for Cleaner Java Code

Lombok reduces boilerplate code in Java, making your classes more concise and readable. Here's how to use Lombok effectively:

### Add Lombok Dependency

Start by adding Lombok to your build so annotations are resolved correctly before refactoring your entities and DTOs.

- Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.projectlombok</groupId>
  <artifactId>lombok</artifactId>
  <scope>provided</scope>
</dependency>
```

With the Spring Boot parent managing `lombok.version`, configure the Maven compiler plugin explicitly so annotation processing also works on JDK 23 and later:

```xml filename="pom.xml"
<build>
  <plugins>
    <plugin>
      <groupId>org.apache.maven.plugins</groupId>
      <artifactId>maven-compiler-plugin</artifactId>
      <configuration>
        <annotationProcessorPaths>
          <path>
            <groupId>org.projectlombok</groupId>
            <artifactId>lombok</artifactId>
            <version>${lombok.version}</version>
          </path>
        </annotationProcessorPaths>
      </configuration>
    </plugin>
  </plugins>
</build>
```

Merge this into the existing `build` section if the project already has one. For a build without the Spring Boot parent, manage the Lombok version explicitly.

- Gradle:

```groovy filename="build.gradle"
compileOnly 'org.projectlombok:lombok'
annotationProcessor 'org.projectlombok:lombok'
```

### Example: Entity with Lombok

Use explicit accessors rather than generating equality and string methods from mutable entity fields. The table name avoids H2's reserved `USER` keyword.

```java filename="User.java"
package com.example.cleanproject.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import lombok.NoArgsConstructor;

@Getter
@Setter
@NoArgsConstructor
@Entity
@Table(name = "app_users")
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String name;

    private String email;
}
```

Benefits:

- `@Getter` and `@Setter` generate accessors without defining entity equality.
- `@NoArgsConstructor` supplies the no-argument constructor required by JPA.

---

## 🛠️ Step 3: Write Concise and Readable Code in Kotlin

Kotlin offers modern features that naturally lead to cleaner code:

### Example: Entity in Kotlin

JPA entities need a no-argument constructor, and Hibernate can proxy non-final entities and properties. This example declares them explicitly instead of using a `data class` for mutable entity state.

```kotlin filename="User.kt"
package com.example.cleanproject.entity

import jakarta.persistence.*

@Entity
@Table(name = "app_users")
open class User {
    @field:Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    open var id: Long? = null
    open var name: String = ""
    open var email: String = ""
}
```

The generated identifier starts as `null` and is assigned when the entity is persisted. The DTO below uses a `data class`, where value-based equality is appropriate.

---

## 🛠️ Step 4: Follow Dependency Injection Principles

Use dependency injection to decouple components and improve testability.

### Example: Service Layer with DI

First add the repository interface. Spring Data creates its implementation when the application starts.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserRepository.java"
package com.example.cleanproject.repository;

import com.example.cleanproject.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<User, Long> {}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserRepository.kt"
package com.example.cleanproject.repository

import com.example.cleanproject.entity.User
import org.springframework.data.jpa.repository.JpaRepository

interface UserRepository : JpaRepository<User, Long>
```

</TabItem>

</Tabs>

Inject it through the service constructor:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserService.java"
package com.example.cleanproject.service;

import com.example.cleanproject.entity.User;
import com.example.cleanproject.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
@RequiredArgsConstructor
public class UserService {

    private final UserRepository userRepository;

    public List<User> getAllUsers() {
        return userRepository.findAll();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserService.kt"
package com.example.cleanproject.service

import com.example.cleanproject.entity.User
import com.example.cleanproject.repository.UserRepository
import org.springframework.stereotype.Service

@Service
class UserService(
    private val userRepository: UserRepository
) {
    fun getAllUsers(): List<User> = userRepository.findAll()
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 5: Use DTOs for Data Transfer

Data Transfer Objects (DTOs) separate your domain and API layers, promoting better encapsulation.

### Example: DTO for User

The controller maps each entity to this response DTO, keeping persistence objects out of the API response.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserDTO.java"
package com.example.cleanproject.dto;

import lombok.Data;
import lombok.AllArgsConstructor;

@Data
@AllArgsConstructor
public class UserDTO {
    private String name;
    private String email;
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserDTO.kt"
package com.example.cleanproject.dto

data class UserDTO(
    val name: String,
    val email: String
)
```

</TabItem>

</Tabs>

---

### Controller Layer

Implement a controller to handle HTTP requests and interact with the service layer.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserController.java"
package com.example.cleanproject.controller;

import com.example.cleanproject.dto.UserDTO;
import com.example.cleanproject.service.UserService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {

    private final UserService userService;

    @GetMapping
    public List<UserDTO> getAllUsers() {
        return userService.getAllUsers().stream()
            .map(user -> new UserDTO(user.getName(), user.getEmail()))
            .toList();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserController.kt"
package com.example.cleanproject.controller

import com.example.cleanproject.dto.UserDTO
import com.example.cleanproject.service.UserService
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/api/users")
class UserController(
    private val userService: UserService
) {

    @GetMapping
    fun getAllUsers(): List<UserDTO> = userService.getAllUsers()
        .map { user -> UserDTO(user.name, user.email) }
}
```

</TabItem>

</Tabs>

---

## ▶️ Running the Application

From the Maven project root, if the Maven wrapper is present, run:

```bash
./mvnw spring-boot:run
```

For a Gradle project, use `./gradlew bootRun` instead. With the default embedded H2 database and no seed data, the response below is an empty array; H2's in-memory data is lost when the application stops.

---

## 🧪 Testing the API

You can test the API using the following cURL command:

- Fetch all users:

```bash
curl -X GET http://localhost:8080/api/users
```

Expected response: `[]` (HTTP 200) for a fresh database.

---

## 🏁 Conclusion

The example separates persistence, service, and API response types. Add application tests and a persistent database configuration before adapting it to a real deployment.
