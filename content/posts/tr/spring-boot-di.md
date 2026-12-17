---
title: 'Spring Boot ile Dependency Injection'
publishedDate: '2026-05-26'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-05-26'
summary: 'Spring Boot ile Bağımlılık Enjeksiyonu (Dependency Injection - DI) nasıl çalışır? Java ve Kotlin örnekleriyle temel kavramlar, anotasyonlar ve pratik kullanım senaryolarını öğrenin.'
thumbnail: '/images/spring-boot-di-thumbnail.webp'
readingTime: '2 dk okuma'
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
    name: 'Bağımlılık Enjeksiyonu'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Bağımlılık Enjeksiyonu (Dependency Injection - DI), Spring Boot'un temel konseptlerinden biridir ve daha gevşek bağlılık ve artan test edilebilirlik sağlar. Bu kılavuz, Java ve Kotlin ile Spring Boot'ta DI kullanımını pratik örneklerle açıklar.

---

## 🌟 Neden Bağımlılık Enjeksiyonu Kullanmalıyız?

Bağımlılık Enjeksiyonu, sınıflara bağımlılıkları manuel olarak oluşturmadan enjekte etmeyi sağlar. Bu, şu avantajları sunar:

- Daha modüler kod
- Testlerin kolaylaştırılması
- Daha kolay bakım

---

## 📋 Gereksinimler

📋 Aşağıdakilere sahip olduğunuzdan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven veya Gradle yüklü
- 🔤 Bir Java IDE (örneğin, IntelliJ IDEA, Eclipse)

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Gerekli Spring Boot bağımlılıklarını ekleyin:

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

## 🛠️ Adım 2: Bir Servis Oluşturun

Bağımlılık Enjeksiyonu'nu göstermek için basit bir servis tanımlayın.

<Tabs groupId="language">

<TabItem value="java" label="Java">

Servis

```java filename="UserService.java"
package com.example.demo.service;

import org.springframework.stereotype.Service;

@Service
public class UserService {

    public String getUserById(String id) {
        return "ID ile kullanıcı: " + id;
    }

    public String getAllUsers() {
        return "Tüm kullanıcılar alınıyor.";
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

Servis

```kotlin filename="UserService.kt"
package com.example.demo.service

import org.springframework.stereotype.Service

@Service
class UserService {

    fun getUserById(id: String): String {
        return "ID ile kullanıcı: $id"
    }

    fun getAllUsers(): String {
        return "Tüm kullanıcılar alınıyor."
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 3: Bağımlılıkları Enjekte Edin

Servisi diğer bileşenlere enjekte etmek için anotasyonları kullanın.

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

## ▶️ Uygulamayı Çalıştırın

Uygulamayı aşağıdaki komutlarla çalıştırın:

Spring Boot (Java/Kotlin):
Kurulumun doğru çalıştığını doğrulamak için uygulamayı tercih ettiğiniz dil yığınıyla başlatın.

```bash
./mvnw spring-boot:run
```

API'ye şu adresten erişin: `http://localhost:8080/api/users`.

---

## 🧪 API'yi Test Edin

API'yi aşağıdaki cURL komutlarıyla test edebilirsiniz:

### Tüm kullanıcıları alın

Bu istekle liste endpoint’inin döndürdüğü temel veri yapısını hızlıca doğrulayabilirsiniz.

```bash
curl -X GET http://localhost:8080/api/users
```

### Belirli bir kullanıcıyı alın

Bu istek, path parametresi ile tekil kaynak erişiminin doğru çalıştığını doğrulamak için kullanılır.

```bash
curl -X GET http://localhost:8080/api/users/1
```

---

## 🏁 Sonuç

Controller servisini dependency injection ile alıyor; böylece nesne oluşturma işi istek işleyicisinden ayrılıyor. Enjekte edilen servisi görmek için endpoint'i çağırın.
