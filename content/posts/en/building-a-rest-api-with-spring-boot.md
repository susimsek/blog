---
title: 'Building a REST API with Spring Boot'
publishedDate: '2026-05-21'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-05-21'
summary: 'Learn how to create a REST API using Spring Boot. Includes HTTP methods, JSON handling, Lombok integration, and curl for testing.'
thumbnail: '/images/spring-boot-rest-api-thumbnail.webp'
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
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot is an excellent tool for quickly developing RESTful web services. In this article, we’ll walk through creating a REST API step by step using Spring Boot.

---

## 🌟 What is a REST API?

REST (Representational State Transfer) is an architectural style for designing web services. It uses standard HTTP methods for communication between clients and servers.

### HTTP Methods

The Todo API uses these methods to read and change resources.

| Method | Description                    | Example Endpoint |
| ------ | ------------------------------ | ---------------- |
| GET    | Retrieves a resource.          | `/api/todos`     |
| POST   | Creates a new resource.        | `/api/todos`     |
| PUT    | Updates or creates a resource. | `/api/todos/1`   |
| DELETE | Deletes a resource.            | `/api/todos/1`   |

---

## 📋 Prerequisites

Before you start, make sure the following are ready:

- Java 17+
- Maven or Gradle
- An IDE (IntelliJ IDEA, Eclipse, VS Code)
- Basic familiarity with HTTP methods and JSON payloads

---

## 🛠️ Step 1: Create a Project

You can create a Spring Boot project using [Spring Initializr](https://start.spring.io/). Select the following settings:

- Project: Maven
- Language: Java or Kotlin
- Spring Boot Version: 3.0.0+
- Dependencies: Spring Web, Spring Boot DevTools, Lombok

Download the project, open it in your IDE, and get ready to run it.

For Kotlin, retain the generated Kotlin Spring plugin and Jackson Kotlin module.

:::warning
The in-memory list is reset whenever the application restarts.
:::

---

## 🛠️ Step 2: Create a Model Class

Create a model class for a `Todo` object:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="Todo.java"
package com.example.demo.model;

import lombok.Data;

@Data
public class Todo {
    private Long id;
    private String title;
    private boolean completed;
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="Todo.kt"
package com.example.demo.model

data class Todo(
    var id: Long = 0,
    var title: String,
    var completed: Boolean
)
```

</TabItem>

</Tabs>

---

## 🛠️ Step 3: Create a Controller Class

Add a `TodoController` class to define CRUD operations as REST endpoints:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="TodoController.java"
package com.example.demo.controller;

import com.example.demo.model.Todo;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;

@RestController
@RequestMapping("/api/todos")
public class TodoController {

    private final List<Todo> todos = new ArrayList<>();
    private final AtomicLong nextId = new AtomicLong(1);

    @GetMapping
    public synchronized List<Todo> getAllTodos() {
        return new ArrayList<>(todos);
    }

    @PostMapping
    public synchronized Todo createTodo(@RequestBody Todo todo) {
        todo.setId(nextId.getAndIncrement());
        todos.add(todo);
        return todo;
    }

    @PutMapping("/{id}")
    public synchronized Todo updateTodo(@PathVariable Long id, @RequestBody Todo updatedTodo) {
        Todo todo = todos.stream().filter(t -> t.getId().equals(id)).findFirst().orElse(null);
        if (todo != null) {
            todo.setTitle(updatedTodo.getTitle());
            todo.setCompleted(updatedTodo.isCompleted());
        }
        return todo;
    }

    @DeleteMapping("/{id}")
    public synchronized void deleteTodo(@PathVariable Long id) {
        todos.removeIf(todo -> todo.getId().equals(id));
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="TodoController.kt"
package com.example.demo.controller

import com.example.demo.model.Todo
import org.springframework.web.bind.annotation.*
import java.util.concurrent.atomic.AtomicLong

@RestController
@RequestMapping("/api/todos")
class TodoController {

    private val todos = mutableListOf<Todo>()
    private val nextId = AtomicLong(1)

    @GetMapping
    @Synchronized
    fun getAllTodos(): List<Todo> = todos.toList()

    @PostMapping
    @Synchronized
    fun createTodo(@RequestBody todo: Todo): Todo {
        todo.id = nextId.getAndIncrement()
        todos.add(todo)
        return todo
    }

    @PutMapping("/{id}")
    @Synchronized
    fun updateTodo(@PathVariable id: Long, @RequestBody updatedTodo: Todo): Todo? {
        val todo = todos.find { it.id == id }
        todo?.apply {
            title = updatedTodo.title
            completed = updatedTodo.completed
        }
        return todo
    }

    @DeleteMapping("/{id}")
    @Synchronized
    fun deleteTodo(@PathVariable id: Long) {
        todos.removeIf { it.id == id }
    }
}
```

</TabItem>

</Tabs>

---

## 🧪 Step 4: Test the API

Test your API using `curl` commands:

- GET All Todos:

```bash
curl -X GET http://localhost:8080/api/todos
```

- POST New Todo:

```bash
curl -X POST http://localhost:8080/api/todos -H "Content-Type: application/json" -d '{"title": "New Todo", "completed": false}'
```

- PUT Update Todo:

```bash
curl -X PUT http://localhost:8080/api/todos/1 -H "Content-Type: application/json" -d '{"title": "Updated Todo", "completed": true}'
```

- DELETE Delete Todo:

```bash
curl -X DELETE http://localhost:8080/api/todos/1
```

---

## 🏁 Conclusion

The Todo controller exposes CRUD operations over HTTP. Use the curl examples to check each operation before extending the model or adding persistence.
