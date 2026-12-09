---
title: 'Spring Boot ile Redis Önbellekleme'
publishedDate: '2026-06-01'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-01'
summary: 'Spring Boot uygulamanıza Redis önbellekleme uygulayarak performansını ve verimliliğini artırmayı öğrenin.'
thumbnail: '/images/spring-boot-redis-thumbnail.webp'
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
  - id: 'redis'
    name: 'Redis'
    color: 'orange'
  - id: 'caching'
    name: 'Önbellekleme'
    color: 'brown'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Redis, genellikle önbellekleme, mesajlaşma ve gerçek zamanlı veri yönetimi için kullanılan güçlü bir bellek içi veri deposudur. Bu kılavuz, Redis'i hem Java hem de Kotlin kullanarak bir Spring Boot uygulamasına nasıl entegre edeceğinizi açıklar.

---

## 🌟 Neden Redis Kullanmalıyız?

- Yüksek Performans: Redis, okuma ve yazma işlemleri için son derece düşük gecikme süreleri sağlar.
- Esnek Veri Yapıları: String, hash, liste, set ve daha fazlasını destekler.
- Ölçüklenebilirlik: Dağıtık önbellekleme ve gerçek zamanlı analitik için idealdir.
- Kolay Entegrasyon: Spring Boot ile kolayca entegre edilebilir.

---

## 📋 Gereksinimler

👈 Aşağıdakilere sahip olduğunuzdan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven veya Gradle yüklenmiş
- 🄤 Bir Java IDE (IntelliJ IDEA, Eclipse gibi)
- 🔠 Redis Sunucusu, lokal olarak yüklenmiş veya ağa erişilebilir
- Bağımlılık yönetimi yapılandırılmış Spring Boot 3.x projesi; Kotlin için Kotlin Spring eklentisi yapılandırılmış bir proje.

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Bu bağımlılıkları Spring Boot 3.x projenize ekleyin. Web starter controller ve gömülü sunucuyu, cache ve Redis starter'ları ise önbellekleme ile Redis bağlantısını sağlar. Java örneği açık bir constructor kullanır; Lombok gerekmez.

- Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-cache</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-data-redis</artifactId>
</dependency>
```

- Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-web'
implementation 'org.springframework.boot:spring-boot-starter-cache'
implementation 'org.springframework.boot:spring-boot-starter-data-redis'
```

---

## 🛠️ Adım 2: Redis'i Yapılandırın

Redis bağlantısını `application.properties` veya `application.yml` dosyanızda yapılandırın.

### Örnek Yapılandırma:

Redis bağlantı ayarlarını uygulama yapılandırmasına ekleyin.

```properties filename="application.properties"
spring.data.redis.host=localhost
spring.data.redis.port=6379
```

Parola doğrulaması ve TLS için yapılandırılmış bir Redis sunucusunda, parolayı kaynak koda yazmak yerine şu ayarları ekleyin:

```properties filename="application.properties"
spring.data.redis.password=${REDIS_PASSWORD}
spring.data.redis.ssl.enabled=true
```

`REDIS_PASSWORD` değişkenini uygulama ortamında tanımlayın ve JVM'in sunucu sertifikasına güvenmesini sağlayın. TLS veya kimlik doğrulaması olmayan yerel Redis sunucusunda yalnızca yukarıdaki host ve port ayarlarını kullanın.

---

## 🛠️ Adım 3: Önbelleği Etkinleştirin

Ana uygulama sınıfınıza `@EnableCaching` ekleyin:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="RedisApplication.java"
package com.example.redis;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cache.annotation.EnableCaching;

@SpringBootApplication
@EnableCaching
public class RedisApplication {
  public static void main(String[] args) {
    SpringApplication.run(RedisApplication.class, args);
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="RedisApplication.kt"
package com.example.redis

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.cache.annotation.EnableCaching

@SpringBootApplication
@EnableCaching
class RedisApplication

fun main(args: Array<String>) {
  runApplication<RedisApplication>(*args)
}
```

</TabItem>

</Tabs>

---

### Servis Katmanında Önbellekleme Örneği

Servis metodunu önbelleğe alarak aynı anahtarla yapılan çağrılarda sonucu yeniden kullanın.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserService.java"
package com.example.redis.service;

import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

@Service
public class UserService {

  @Cacheable("users")
  public String getUserById(String id) {
    simulateSlowService();
    return "User with ID: " + id;
  }

  private void simulateSlowService() {
    try {
      Thread.sleep(3000L);
    } catch (InterruptedException e) {
      throw new IllegalStateException(e);
    }
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserService.kt"
package com.example.redis.service

import org.springframework.cache.annotation.Cacheable
import org.springframework.stereotype.Service

@Service
class UserService {

  @Cacheable("users")
  fun getUserById(id: String): String {
    simulateSlowService()
    return "User with ID: $id"
  }

  private fun simulateSlowService() {
    Thread.sleep(3000L)
  }
}
```

</TabItem>

</Tabs>

---

### Önbellek Zaman Aşımı (TTL) Yapılandırması

`application.properties` dosyasında önbellek sona erme sürelerini ayarlayın:

```properties filename="application.properties"
spring.cache.redis.time-to-live=600000
```

Bu, zaman aşımını 10 dakika (600.000 milisaniye) olarak ayarlar.

---

### Controller Örneği

Önbellekleme işlevini expose etmek için bir REST Controller oluşturun.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserController.java"
package com.example.redis.controller;

import com.example.redis.service.UserService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/users")
public class UserController {

  private final UserService userService;

  public UserController(UserService userService) {
    this.userService = userService;
  }

  @GetMapping("/{id}")
  public String getUser(@PathVariable String id) {
    return userService.getUserById(id);
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserController.kt"
package com.example.redis.controller

import com.example.redis.service.UserService
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/users")
class UserController(
  private val userService: UserService
) {
  @GetMapping("/{id}")
  fun getUser(@PathVariable id: String): String = userService.getUserById(id)
}
```

</TabItem>

</Tabs>

---

## ▶️ Uygulamayı Çalıştırma

Uygulamayı aşağıdaki komutla çalıştırın:

```bash
./mvnw spring-boot:run
```

---

## 🧪 API’yı Test Etme

API’yı cURL veya Postman kullanarak test edebilirsiniz:

- Bir Kullanıcıyı Getir (önbellekli):

```bash
curl -X GET http://localhost:8080/users/1
```

Yanıt `User with ID: 1` olur. İlk çağrı yaklaşık üç saniye sürmeli; hemen yinelenen çağrı önbellekteki değeri kullandığı için daha hızlı olmalıdır. Yerel Redis sunucusunda `redis-cli TTL 'users::1'` ilk çağrıdan sonra 600 saniyeye yakın pozitif bir sayı döndürmelidir. Bu süreler yerel gösterim içindir, performans garantisi değildir.

---

## 🏁 Sonuç

Servis, Spring'in cache soyutlamasını Redis ile kullanıyor ve önbelleğe alınan veriler için TTL tanımlıyor. Endpoint'i tekrar çağırarak cache davranışını gözlemleyin.
