---
title: 'REST API’lerde Girdi Doğrulama'
publishedDate: '2026-05-24'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-05-24'
summary: 'Spring Boot ve Gin ile Java, Kotlin ve Go’da REST API girdi doğrulamasını uygulamayı öğrenin. Anotasyon, özel doğrulama ve hata yönetimi örnekleri içerir.'
thumbnail: '/images/input-validation-thumbnail.webp'
readingTime: '4 dk okuma'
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
    name: 'Doğrulama'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

REST API’lerde girdi doğrulama, güvenli ve sağlam web servisleri oluşturmak için çok önemlidir. Bu makalede, Spring Boot kullanarak Java ve Kotlin’de, Gin framework’ü ile Go’da doğrulamanın nasıl yapılacağını adım adım inceleyeceğiz.

---

## 🌟 Girdi Doğrulama Neden Önemlidir?

Doğrulama, API’nize gönderilen verilerin beklenen biçim ve kısıtlamalara uygunluğunu kontrol eder. SQL enjeksiyonu ve XSS’i önlemek için gerekli parametreli veritabanı sorgularının veya bağlama uygun çıktı kodlamasının yerine geçmez.

---

## 📋 Gereksinimler

Doğrulama katmanını uygulamadan önce şunların hazır olduğundan emin olun:

- Spring Boot örnekleri için Java 17+
- Gin örnekleri için Go 1.21+
- Java veya Kotlin örneği için bir Spring Boot başlangıç projesi
- DTO, JSON payload ve HTTP durum kodları hakkında temel bilgi

Spring örnekleri için Spring Web içeren bir proje kullanın; Java örneği ayrıca annotation processing etkinleştirilmiş Lombok gerektirir. Spring Initializr'da ikisini seçin veya mevcut projenize ekleyin.

---

## 🧪 Adım 1: Doğrulama Bağımlılıklarını Ekleyin

### Spring Boot Projeleri için:

Önce validation starter bağımlılığını ekleyerek anotasyon tabanlı doğrulama altyapısını aktif hale getirin.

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

### Gin Framework (Go) için:

Gin örneği için bir modül ve aşağıda kullanılan dizinleri oluşturun. Modül yolu örnektir; değiştirirseniz import yollarını da güncelleyin. Bu bağımlılık sürümleri Go 1.21'i destekler.

```bash
mkdir todo-validation
cd todo-validation
go mod init example.com/todo-validation
mkdir controller dto
go get github.com/gin-gonic/gin@v1.10.0 github.com/go-playground/validator/v10@v10.22.1
```

---

## 🧪 Adım 2: Doğrulama Kuralları ile Bir DTO Tanımlayın

Alanlara doğrulama kurallarını tanımlamak için anotasyonlar kullanın. Örnekler: `@NotNull`, `@Size`, `@Pattern`.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="TodoRequest.java"
package com.example.demo.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class TodoRequest {

    @NotNull(message = "Başlık zorunludur")
    @Size(min = 3, max = 50, message = "Başlık 3 ile 50 karakter arasında olmalıdır")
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
    @field:NotNull(message = "Başlık zorunludur")
    @field:Size(min = 3, max = 50, message = "Başlık 3 ile 50 karakter arasında olmalıdır")
    val title: String?,

    val completed: Boolean = false
)
```

</TabItem>

<TabItem value="go" label="Go">

Bu bloğu Go modülünün içinde `dto/todo.go` olarak kaydedin:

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

## 🧪 Adım 3: Doğrulama ile Bir Controller Oluşturun

Doğrulamayı REST endpoint’lerinize entegre edin.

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
        return "Oluşturulan görev: " + request.getTitle();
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
        return "Oluşturulan görev: ${request.title}"
    }
}
```

</TabItem>

<TabItem value="go" label="Go">

Bu bloğu `controller/todo.go` olarak kaydedin:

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

    c.JSON(http.StatusOK, gin.H{"message": "Oluşturulan görev", "title": todo.Title})
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 4: Hata Mesajlarını Yönetin

Hata mesajlarını daha kullanıcı dostu olacak şekilde düzelleyin.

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

Yukarıdaki Gin handler, bozuk JSON veya doğrulama hatalarında doğrudan HTTP 400 döndürür; ayrı bir hata yönetimi middleware'ine ihtiyaç duymaz.

</TabItem>

</Tabs>

---

main.go Örneği

Bu bloğu Go modülünün köküne `main.go` olarak kaydedin:

```go filename="main.go"
package main

import (
	"example.com/todo-validation/controller"
	"github.com/gin-gonic/gin"
)

func main() {
	r := gin.Default()

	r.POST("/api/todos", controller.CreateTodoHandler)

	r.Run() // Sunucu: http://localhost:8080
}
```

---

## ▶️ Adım 5: Uygulamayı Çalıştırın

Spring Boot (Java/Kotlin): Uygulamayı IDE'nizden veya kullandığınız derleme aracının wrapper'ı ile çalıştırın. Maven için:

```bash
./mvnw spring-boot:run
```

Gradle için:

```bash
./gradlew bootRun
```

API adresi: `http://localhost:8080/api/todos`

### Gin (Go)

Go uygulamasını çalıştırın:

```bash
go run main.go
```

API adresi: `http://localhost:8080/api/todos`

---

## 🧪 cURL ile Test Etme

API’yı test etmek için cURL komutları:

- Yeni Bir Görev Ekleme:

```bash
curl -i -X POST http://localhost:8080/api/todos \
-H "Content-Type: application/json" \
-d '{"title": "Yeni Görev", "completed": false}'
```

- Doğrulama Hatalarını Test Etme:

Geçersiz bir istek gönderin:

```bash
curl -i -X POST http://localhost:8080/api/todos \
-H "Content-Type: application/json" \
-d '{"title": ""}'
```

Geçerli istek HTTP 200, geçersiz istek HTTP 400 döndürür. Bu örnekler yalnızca POST uygular; görevleri saklamaz veya listelemez.

---

## 🏁 Sonuç

Örnekler, gelen Todo verilerini doğrulayıp geçersiz isteklerde hata döndürüyor. Yanıtları karşılaştırmak için curl isteklerini geçerli ve geçersiz değerlerle deneyin.
