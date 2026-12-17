---
title: 'Input Validation in REST APIs'
publishedDate: '2026-05-24'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-05-24'
summary: 'Learn how to implement input validation in REST APIs using Java, Kotlin, and Go with frameworks like Spring Boot and Gin. Covers annotations, custom validators, and error handling.'
thumbnail: '/images/input-validation-thumbnail.webp'
readingTime: '4 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'gin'
    name: 'Gin'
    color: 'green'
  - id: 'validation'
    name: 'Validation'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Input validation is crucial for building secure and robust REST APIs. In this article, we will explore how to implement input validation in Spring Boot using Java, Kotlin, and Go (with Gin).

---

## 🌟 Why Validate Input?

Validation checks that data sent to your API meets expected formats and constraints. It is not a substitute for parameterized database queries or context-appropriate output encoding to prevent SQL injection and XSS.

---

## 📋 Prerequisites

Before implementing validation, make sure you have:

- Java 17+ for Spring Boot examples
- Go 1.21+ for Gin examples
- A Spring Boot starter project for the Java or Kotlin example
- Basic familiarity with DTOs, JSON payloads, and HTTP status codes

For the Spring examples, use a project with Spring Web; the Java variant also requires Lombok with annotation processing enabled. Select both in Spring Initializr or add them to your existing project.

---

## 🧪 Step 1: Add Validation Dependencies

For Spring Boot projects, include the following dependencies:

<Tabs groupId="build-tool">
<TabItem value="maven" label="Maven">

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-validation</artifactId>
</dependency>
```

</TabItem>
<TabItem value="gradle" label="Gradle">

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-validation'
```

</TabItem>
</Tabs>

For the Gin example, create a module and the directories used by the examples below. The module path is an example; if you change it, update the imports as well. These dependency versions support Go 1.21.

```bash
mkdir todo-validation
cd todo-validation
go mod init example.com/todo-validation
mkdir controller dto
go get github.com/gin-gonic/gin@v1.10.0 github.com/go-playground/validator/v10@v10.22.1
```

---

## 🧪 Step 2: Define a DTO with Validation Rules

Use annotations to define validation constraints on fields. Examples include `@NotNull`, `@Size`, and `@Pattern`.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="TodoRequest.java"
package com.example.demo.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class TodoRequest {

    @NotNull(message = "Title is required")
    @Size(min = 3, max = 50, message = "Title must be between 3 and 50 characters")
    private String title;

    private boolean completed;
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="TodoRequest.kt"
package com.example.demo.dto

import jakarta.validation.constraints.NotNull
import jakarta.validation.constraints.Size

data class TodoRequest(
    @field:NotNull(message = "Title is required")
    @field:Size(min = 3, max = 50, message = "Title must be between 3 and 50 characters")
    val title: String?,

    val completed: Boolean = false
)
```

</TabItem>

<TabItem value="go" label="Go">

Save this block as `dto/todo.go` inside the Go module:

```go filename="dto/todo.go"
package dto

import (
    "github.com/go-playground/validator/v10"
)

type TodoRequest struct {
    Title     string `json:"title" validate:"required,min=3,max=50"`
    Completed bool   `json:"completed"`
}

var validate = validator.New()

func ValidateTodoRequest(todo TodoRequest) error {
    return validate.Struct(todo)
}
```

</TabItem>

</Tabs>

---

## 🧪 Step 3: Create a Controller with Validation

Integrate validation into your REST endpoints.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="TodoController.java"
package com.example.demo.controller;

import com.example.demo.dto.TodoRequest;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/todos")
public class TodoController {

    @PostMapping
    public String createTodo(@Validated @RequestBody TodoRequest request) {
        return "Todo created: " + request.getTitle();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="TodoController.kt"
package com.example.demo.controller

import com.example.demo.dto.TodoRequest
import org.springframework.validation.annotation.Validated
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/api/todos")
class TodoController {

    @PostMapping
    fun createTodo(@Validated @RequestBody request: TodoRequest): String {
        return "Todo created: ${request.title}"
    }
}
```

</TabItem>

<TabItem value="go" label="Go">

Save this block as `controller/todo.go`:

```go filename="controller/todo.go"
package controller

import (
    "net/http"

    "example.com/todo-validation/dto"
    "github.com/gin-gonic/gin"
)

func CreateTodoHandler(c *gin.Context) {
    var todo dto.TodoRequest

    if err := c.ShouldBindJSON(&todo); err != nil {
        c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
        return
    }

    if err := dto.ValidateTodoRequest(todo); err != nil {
        c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
        return
    }

    c.JSON(http.StatusOK, gin.H{"message": "Todo created", "title": todo.Title})
}
```

</TabItem>

</Tabs>

---

## 🧪 Step 4: Handle Validation Errors

Customize error handling to return user-friendly responses.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="GlobalExceptionHandler.java"
package com.example.demo.exception;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.bind.MethodArgumentNotValidException;

import java.util.HashMap;
import java.util.Map;

@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(MethodArgumentNotValidException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    public Map<String, String> handleValidationExceptions(MethodArgumentNotValidException ex) {
        Map<String, String> errors = new HashMap<>();
        ex.getBindingResult().getFieldErrors().forEach(error -> errors.put(error.getField(), error.getDefaultMessage()));
        return errors;
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="GlobalExceptionHandler.kt"
package com.example.demo.exception

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.bind.MethodArgumentNotValidException

@RestControllerAdvice
class GlobalExceptionHandler {

    @ExceptionHandler(MethodArgumentNotValidException::class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    fun handleValidationExceptions(ex: MethodArgumentNotValidException): Map<String, String> {
        return ex.bindingResult.fieldErrors.associate { it.field to it.defaultMessage.orEmpty() }
    }
}
```

</TabItem>

<TabItem value="go" label="Go">

The Gin handler above returns HTTP 400 directly for malformed JSON or validation failures; it does not require a separate error-handling middleware.

</TabItem>

</Tabs>

---

main.go Example

Save this as `main.go` in the Go module root:

```go filename="main.go"
package main

import (
	"example.com/todo-validation/controller"
	"github.com/gin-gonic/gin"
)

func main() {
	r := gin.Default()

	r.POST("/api/todos", controller.CreateTodoHandler)

	r.Run() // Start the server on http://localhost:8080
}
```

---

## ▶️ Step 5: Run the Application

To run the application:

Spring Boot (Java/Kotlin): Run the application from your IDE, or use the wrapper for your build tool. For Maven:

```bash
./mvnw spring-boot:run
```

For Gradle:

```bash
./gradlew bootRun
```

Access the API at `http://localhost:8080/api/todos`.

### Gin (Go)

Run the Go application:

```bash
go run main.go
```

Access the API at `http://localhost:8080/api/todos`.

## 🧪 Testing with cURL

Here are some example cURL commands to test the API:

- POST a new Todo:

```bash
curl -i -X POST http://localhost:8080/api/todos \
-H "Content-Type: application/json" \
-d '{"title": "New Task", "completed": false}'
```

- Handle Validation Errors:

Send an invalid request:

```bash
curl -i -X POST http://localhost:8080/api/todos \
-H "Content-Type: application/json" \
-d '{"title": ""}'
```

The valid request returns HTTP 200 and the invalid request returns HTTP 400. These examples only implement POST and do not store or list todos.

---

## 🏁 Conclusion

The examples validate incoming Todo data and return errors for invalid requests. Try the curl requests with valid and invalid values to compare the responses.
