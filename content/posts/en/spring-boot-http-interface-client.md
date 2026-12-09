---
title: 'Spring Boot HTTP Interface Client'
publishedDate: '2026-06-16'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-16'
summary: 'Learn how to use Spring Boot 3.2+ HTTP Interface Client for declarative, type-safe HTTP calls.'
thumbnail: '/images/spring-boot-http-interface-thumbnail.webp'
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
  - id: 'rest-client'
    name: 'Rest Client'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Framework HTTP interfaces let a Spring Boot application define declarative HTTP clients with Java or Kotlin interfaces. This article uses the JSONPlaceholder API to demonstrate a client backed by `RestClient`.

---

## 🌟 Why HTTP Interface Client?

- Declarative: Define an interface and annotate methods for HTTP calls.
- Typed: Method signatures describe the request and response types; incorrect URLs and remote schema mismatches still require runtime tests.
- Minimal boilerplate: A proxy factory implements the annotated interface.
- Spring-friendly: Uses `@HttpExchange`, `@GetExchange`, and `RestClientAdapter`.

---

## 📋 Prerequisites

- A Spring Boot 3.2 or later 3.x project using Java 17 or later, with Maven or Gradle and Internet access to JSONPlaceholder.
- For Kotlin, a Spring Boot Kotlin project with its Kotlin compiler and Spring plugin configured.
- An application class in `com.example` so component scanning includes the packages below. Choose either the Java or Kotlin tab throughout.

---

## 🛠️ Step 1: Add Dependencies

Add the Web starter to your build:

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

## 🛠️ Step 2: Configure Base URL

Add one of these settings to `src/main/resources/application.yml` or `src/main/resources/application.properties`; the client bean reads it as its base URL.

```yaml filename="application.yml"
jsonplaceholder:
  base-url: https://jsonplaceholder.typicode.com
```

```properties filename="application.properties"
jsonplaceholder.base-url=https://jsonplaceholder.typicode.com
```

---

## 🛠️ Step 3: Define DTO and Client Interface

Place each block in the source path shown in its first comment. Each block is a separate file.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="PostDTO.java"
// src/main/java/com/example/client/dto/PostDTO.java
package com.example.client.dto;

public record PostDTO(
    Integer userId,
    Integer id,
    String title,
    String body
) {}

```

```java filename="JsonPlaceholderClient.java"
// src/main/java/com/example/client/JsonPlaceholderClient.java
package com.example.client;

import com.example.client.dto.PostDTO;
import org.springframework.web.service.annotation.GetExchange;
import org.springframework.web.service.annotation.HttpExchange;
import org.springframework.web.bind.annotation.PathVariable;
import java.util.List;

@HttpExchange(accept = "application/json")
public interface JsonPlaceholderClient {

    @GetExchange("/posts")
    List<PostDTO> getPosts();

    @GetExchange("/posts/{id}")
    PostDTO getPost(@PathVariable("id") Integer id);
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="PostDTO.kt"
// src/main/kotlin/com/example/client/dto/PostDTO.kt
package com.example.client.dto

data class PostDTO(
    val userId: Int,
    val id: Int,
    val title: String,
    val body: String
)

```

```kotlin filename="JsonPlaceholderClient.kt"
// src/main/kotlin/com/example/client/JsonPlaceholderClient.kt
package com.example.client

import com.example.client.dto.PostDTO
import org.springframework.web.service.annotation.GetExchange
import org.springframework.web.service.annotation.HttpExchange
import org.springframework.web.bind.annotation.PathVariable

@HttpExchange(accept = "application/json")
interface JsonPlaceholderClient {

    @GetExchange("/posts")
    fun getPosts(): List<PostDTO>

    @GetExchange("/posts/{id}")
    fun getPost(@PathVariable("id") id: Int): PostDTO
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 4: Configure the Client Bean

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="HttpClientConfig.java"
// src/main/java/com/example/config/HttpClientConfig.java
package com.example.config;

import com.example.client.JsonPlaceholderClient;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.support.RestClientAdapter;
import org.springframework.web.service.invoker.HttpServiceProxyFactory;

@Configuration
public class HttpClientConfig {

    @Bean
    public JsonPlaceholderClient jsonPlaceholderClient(
            RestClient.Builder restClientBuilder,
            @Value("${jsonplaceholder.base-url}") String baseUrl) {
        RestClient restClient = restClientBuilder
            .baseUrl(baseUrl)
            .build();

        var factory = HttpServiceProxyFactory
            .builderFor(RestClientAdapter.create(restClient))
            .build();

        return factory.createClient(JsonPlaceholderClient.class);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="HttpClientConfig.kt"
// src/main/kotlin/com/example/config/HttpClientConfig.kt
package com.example.config

import com.example.client.JsonPlaceholderClient
import org.springframework.beans.factory.annotation.Value
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.web.client.RestClient
import org.springframework.web.client.support.RestClientAdapter
import org.springframework.web.service.invoker.HttpServiceProxyFactory

@Configuration
class HttpClientConfig {

    @Bean
    fun jsonPlaceholderClient(
        restClientBuilder: RestClient.Builder,
        @Value("\${jsonplaceholder.base-url}") baseUrl: String
    ): JsonPlaceholderClient {
        val restClient = restClientBuilder
            .baseUrl(baseUrl)
            .build()

        val factory = HttpServiceProxyFactory
            .builderFor(RestClientAdapter.create(restClient))
            .build()

        return factory.createClient(JsonPlaceholderClient::class.java)
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 5: Implement Service and Controller

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="PostService.java"
// src/main/java/com/example/service/PostService.java
package com.example.service;

import com.example.client.JsonPlaceholderClient;
import com.example.client.dto.PostDTO;
import org.springframework.stereotype.Service;
import java.util.List;

@Service
public class PostService {
    private final JsonPlaceholderClient client;

    public PostService(JsonPlaceholderClient client) {
        this.client = client;
    }

    public List<PostDTO> getAllPosts() {
        return client.getPosts();
    }

    public PostDTO getPostById(Integer id) {
        return client.getPost(id);
    }
}

```

```java filename="PostController.java"
// src/main/java/com/example/controller/PostController.java
package com.example.controller;

import com.example.client.dto.PostDTO;
import com.example.service.PostService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.HttpClientErrorException;
import java.util.List;

@RestController
@RequestMapping("/posts")
public class PostController {
    private final PostService postService;

    public PostController(PostService postService) {
        this.postService = postService;
    }

    @GetMapping
    public List<PostDTO> getAllPosts() {
        return postService.getAllPosts();
    }

    @GetMapping("/{id}")
    public ResponseEntity<PostDTO> getPostById(@PathVariable Integer id) {
        try {
            return ResponseEntity.ok(postService.getPostById(id));
        } catch (HttpClientErrorException.NotFound ex) {
            return ResponseEntity.notFound().build();
        }
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="PostService.kt"
// src/main/kotlin/com/example/service/PostService.kt
package com.example.service

import com.example.client.JsonPlaceholderClient
import com.example.client.dto.PostDTO
import org.springframework.stereotype.Service

@Service
class PostService(private val client: JsonPlaceholderClient) {
    fun getAllPosts(): List<PostDTO> = client.getPosts()
    fun getPostById(id: Int): PostDTO = client.getPost(id)
}

```

```kotlin filename="PostController.kt"
// src/main/kotlin/com/example/controller/PostController.kt
package com.example.controller

import com.example.client.dto.PostDTO
import com.example.service.PostService
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.*
import org.springframework.web.client.HttpClientErrorException

@RestController
@RequestMapping("/posts")
class PostController(private val postService: PostService) {
    @GetMapping
    fun getAllPosts(): List<PostDTO> = postService.getAllPosts()

    @GetMapping("/{id}")
    fun getPostById(@PathVariable id: Int): ResponseEntity<PostDTO> = try {
        ResponseEntity.ok(postService.getPostById(id))
    } catch (ex: HttpClientErrorException.NotFound) {
        ResponseEntity.notFound().build()
    }
}
```

</TabItem>

</Tabs>

---

## ▶️ Run the Application

```bash
./mvnw spring-boot:run
# or
./gradlew bootRun
```

---

## 🧪 Test Endpoints

```bash
curl http://localhost:8080/posts
curl http://localhost:8080/posts/1
```

The first request returns a JSON array; the second returns the post with ID `1`. A missing upstream post produces HTTP `404` at `/posts/{id}`. Other upstream and connectivity errors are not mapped by this example; define timeouts and a deliberate error contract before production. The upstream API and network must be available for these commands.

---

## 🏁 Conclusion

The HTTP interface defines calls to JSONPlaceholder, and a service exposes them through the application's controller. Test the endpoints with the external API available.
