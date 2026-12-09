---
title: 'Spring Boot Circuit Breaker'
publishedDate: '2026-06-11'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-11'
summary: 'Spring Boot uygulamalarında Circuit Breaker kullanımını öğrenerek mikro hizmetlerin dayanıklılığını artırın.'
thumbnail: '/images/spring-boot-circuit-breaker-thumbnail.webp'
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
  - id: 'spring-cloud'
    name: 'Spring Cloud'
    color: 'pink'
  - id: 'circuit-breaker'
    name: 'Circuit Breaker'
    color: 'blue'
  - id: 'microservice'
    name: 'Mikroservis'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot Circuit Breaker, mikro hizmetler mimarisinde ardışık hataların önlenmesi için kullanılan bir hata toleransı mekanizmasıdır. Hataları algılayarak ve sağlıksız hizmetlere aşırı istekleri durdurarak uygulamaların hataları zarif bir şekilde yönetmesine yardımcı olur. Bu kılavuz, Spring Boot'ta Resilience4j kullanarak Circuit Breaker uygulamasını adım adım açıklamaktadır.

---

## 🌟 Neden Circuit Breaker Kullanmalıyız?

- Mikro hizmetlerde zincirleme hataları önler.
- Uygulama dayanıklılığını artırır, aşırı hatalı istekleri durdurur.
- Açık durumda bekledikten sonra sınırlı yarı açık çağrılarla iyileşmeyi sınar.
- Gereksiz bekleme sürelerini önleyerek gecikmeyi azaltır.
- Ayrı yapılandırılmış bir yeniden deneme politikasıyla birlikte kullanılabilir.

---

## 📋 Gereksinimler

Aşağıdakilere sahip olduğunuzdan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📞 Maven veya Gradle kurulu
- 🌐 Spring Boot 3.x projesi; Kotlin örnekleri ayrıca Kotlin Spring eklentisini gerektirir
- 🧐 Circuit Breaker davranışını göstermek için bir REST API

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-aop</artifactId>
</dependency>
<dependency>
  <groupId>io.github.resilience4j</groupId>
  <artifactId>resilience4j-spring-boot3</artifactId>
  <version>2.2.0</version>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-web'
implementation 'org.springframework.boot:spring-boot-starter-aop'
implementation 'io.github.resilience4j:resilience4j-spring-boot3:2.2.0'
```

Bu parçalar Spring Boot bağımlılık yönetimi varsayar. Resilience4j anotasyonu kendi Spring Boot entegrasyonunu ve AOP'yi gerektirir; yalnızca Spring Cloud circuit-breaker factory starter'ı anotasyonu etkinleştirmez. Çağrılar aynı nesne içinden değil, Spring proxy üzerinden servise ulaşmalıdır.

---

## 🛠️ Adım 2: Circuit Breaker Özelliklerini Yapılandırma

`application.yml` dosyanızda Circuit Breaker ayarlarını tanımlayın.

```yaml filename="application.yml"
resilience4j:
  circuitbreaker:
    instances:
      externalService:
        failure-rate-threshold: 50
        slow-call-rate-threshold: 50
        slow-call-duration-threshold: 2000ms
        permitted-number-of-calls-in-half-open-state: 3
        sliding-window-size: 10
        minimum-number-of-calls: 5
        wait-duration-in-open-state: 5s
```

`unreliable-service` adresini erişilebilir bir test servisiyle değiştirin veya fallback yolunu sınamak için bilerek erişilemez bırakın. Circuit breaker ağ zaman aşımı değildir; gerçek bir downstream servis için bağlantı ve okuma zaman aşımlarını ayrıca yapılandırın.

---

## 🛠️ Adım 3: Circuit Breaker Kullanarak Bir REST Servisi Uygulama

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ExternalService.java"
package com.example.circuitbreaker.service;

import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestTemplate;

@Service
public class ExternalService {

    private final RestTemplate restTemplate = new RestTemplate();

    @CircuitBreaker(name = "externalService", fallbackMethod = "fallbackResponse")
    public String callExternalAPI() {
        return restTemplate.getForObject("http://unreliable-service/api/data", String.class);
    }

    public String fallbackResponse(Exception e) {
        return "Fallback response: Service is unavailable!";
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ExternalService.kt"
package com.example.circuitbreaker.service

import io.github.resilience4j.circuitbreaker.annotation.CircuitBreaker
import org.springframework.stereotype.Service
import org.springframework.web.client.RestTemplate

@Service
class ExternalService {
    private val restTemplate = RestTemplate()

    @CircuitBreaker(name = "externalService", fallbackMethod = "fallbackResponse")
    fun callExternalAPI(): String {
        return restTemplate.getForObject("http://unreliable-service/api/data", String::class.java) ?: ""
    }

    fun fallbackResponse(e: Exception): String {
        return "Fallback response: Service is unavailable!"
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 4: Bir REST Controller Oluşturun

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="CircuitBreakerController.java"
package com.example.circuitbreaker.controller;

import com.example.circuitbreaker.service.ExternalService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class CircuitBreakerController {

    private final ExternalService externalService;

    public CircuitBreakerController(ExternalService externalService) {
        this.externalService = externalService;
    }

    @GetMapping("/data")
    public String fetchData() {
        return externalService.callExternalAPI();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="CircuitBreakerController.kt"
package com.example.circuitbreaker.controller

import com.example.circuitbreaker.service.ExternalService
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api")
class CircuitBreakerController(private val externalService: ExternalService) {

    @GetMapping("/data")
    fun fetchData(): String {
        return externalService.callExternalAPI()
    }
}
```

</TabItem>

</Tabs>

---

## ▶️ Uygulamayı Çalıştırma

Uygulamayı başlatın:

```bash
./mvnw spring-boot:run
```

veya Gradle kullanarak:

```bash
gradle bootRun
```

---

## 🧪 Circuit Breaker'ı Test Etme

Circuit Breaker’ı test etmek için:

```bash
curl -X GET http://localhost:8080/api/data
```

Downstream erişilemediğinde fallback metni döner. En az beş başarısız çağrıdan sonra devre açılabilir; açık durumdaki çağrılar downstream'e ulaşmadan fallback kullanır. Beş saniye sonra en fazla üç yarı açık çağrı iyileşmeyi sınar. Yalnızca fallback yanıtı durum geçişini kanıtlamaz; doğrulamak için breaker metriklerini veya olaylarını inceleyin.

---

## 🏁 Sonuç

Servis, harici API çağrısını Resilience4j circuit breaker ile koruyup controller üzerinden sunuyor. Hata yolunu incelemek için bağımlı servis erişilemezken endpoint'i test edin.
