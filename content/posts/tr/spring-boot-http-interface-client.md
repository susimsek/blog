---
title: 'Spring Boot HTTP Interface Client'
publishedDate: '2026-06-16'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-16'
summary: 'Deklaratif, tip güvenli HTTP çağrıları için Spring Boot 3.2+ HTTP Interface Client nasıl kullanılır öğrenin.'
thumbnail: '/images/spring-boot-http-interface-thumbnail.webp'
readingTime: '3 dk okuma'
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

Spring Framework HTTP arayüzleri, Spring Boot uygulamasında Java veya Kotlin arayüzleriyle deklaratif HTTP istemcileri tanımlamanızı sağlar. Bu makalede JSONPlaceholder API üzerinden `RestClient` tabanlı bir istemci kuracağız.

---

## 🌟 Neden HTTP Arayüz İstemcisi?

- Deklaratif: Bir arayüz tanımlayıp HTTP çağrılarını yöntem anotasyonlarıyla eşleyin.
- Tipli: Metot imzaları istek ve yanıt türlerini belirtir; yanlış URL ve uzak şema uyuşmazlıkları yine çalışma zamanı testleri gerektirir.
- Daha az tekrar: Proxy factory, anotasyonlu arayüzü uygular.
- Spring uyumlu: `@HttpExchange`, `@GetExchange` ve `RestClientAdapter` kullanır.

---

## 📋 Gereksinimler

- Java 17 veya üzeri, Maven veya Gradle kullanan Spring Boot 3.2 ya da daha yeni bir 3.x projesi ve JSONPlaceholder’a internet erişimi.
- Kotlin için Kotlin derleyicisi ve Spring eklentisi yapılandırılmış bir Spring Boot Kotlin projesi.
- Aşağıdaki paketlerin taranması için `com.example` paketinde bir uygulama sınıfı. Tüm adımlarda Java veya Kotlin sekmelerinden birini seçin.

---

## 🛠️ Adım 1: Bağımlılıkları Ekle

Projenizin yapı dosyasına Web starter’ı ekleyin:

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

## 🛠️ Adım 2: Temel URL Ayarı

Bu ayarlardan birini `src/main/resources/application.yml` veya `src/main/resources/application.properties` dosyasına ekleyin; istemci bean’i bu değeri temel URL olarak okur.

```yaml filename="application.yml"
jsonplaceholder:
  base-url: https://jsonplaceholder.typicode.com
```

```properties filename="application.properties"
jsonplaceholder.base-url=https://jsonplaceholder.typicode.com
```

---

## 🛠️ Adım 3: DTO ve İstemci Arayüzü Tanımla

Her bloğu ilk yorumunda gösterilen kaynak yoluna yerleştirin. Her blok ayrı bir dosyadır.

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

## 🛠️ Adım 4: İstemci Bean’ini Yapılandır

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

## 🛠️ Adım 5: Servis ve Controller Oluşturun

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

## ▶️ Uygulamayı Çalıştır

```bash
./mvnw spring-boot:run
# veya
./gradlew bootRun
```

---

## 🧪 Endpointleri Test Et

```bash
curl http://localhost:8080/posts
curl http://localhost:8080/posts/1
```

İlk istek bir JSON dizisi, ikinci istek ID’si `1` olan gönderiyi döndürür. Uzak serviste bulunmayan bir gönderi için `/posts/{id}` HTTP `404` döndürür. Diğer uzak servis ve bağlantı hataları bu örnekte eşlenmez; üretime geçmeden önce zaman aşımlarını ve açık bir hata sözleşmesini belirleyin. Komutlar için uzak API’ye ağ erişimi gerekir.

---

## 🏁 Sonuç

HTTP interface, JSONPlaceholder çağrılarını tanımlıyor; servis de bunları uygulamanın controller'ı üzerinden sunuyor. Endpoint'leri harici API erişilebilirken test edin.
