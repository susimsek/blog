---
title: 'Spring Boot Reaktif Programlama'
publishedDate: '2026-06-04'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-04'
summary: 'Spring Boot ile Project Reactor ve WebFlux kullanarak yüksek performanslı, eşzamanlı işleme sahip reaktif uygulamalar oluşturmayı öğrenin.'
thumbnail: '/images/spring-boot-reactive-thumbnail.webp'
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
  - id: 'reactive-programming'
    name: 'Reaktif Programlama'
    color: 'blue'
  - id: 'webflux'
    name: 'Spring WebFlux'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot ile Reaktif Programlama, geliştiricilere bloklamayan, olay güdümlü ve yüksek ölçeklenebilir uygulamalar oluşturma imkanı sunar. Spring WebFlux ve Project Reactor kullanarak eşzamanlı istekleri düşük kaynak kullanımıyla yönetebilir, mikro hizmetler ve gerçek zamanlı uygulamalar geliştirebilirsiniz.

---

## 🌟 Neden Reaktif Programlama Kullanmalıyız?

- Eşzamansız & Bloklamayan İşleme: Birden fazla isteği iş parçacıklarını bloklamadan verimli bir şekilde yönetin.
- Daha İyi Ölçeklenebilirlik: Daha az kaynak kullanarak daha fazla eşzamanlı kullanıcıyı destekleyin.
- Olay Güdümlü Model: Mikro hizmetler, gerçek zamanlı uygulamalar ve veri akışı işleme için idealdir.
- Dahili Geri Basınç (Backpressure): Sistemin aşırı yüklenmesini önler.

---

## 📋 Gereksinimler

Şunlara sahip olduğunuzdan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven veya Gradle kurulu
- 🔤 Bir Java IDE (IntelliJ IDEA, Eclipse vb.)

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Spring WebFlux bağımlılığını `pom.xml` veya `build.gradle` dosyanıza ekleyin.

Spring Initializr ile oluşturulmuş bir Spring Boot uygulamasıyla başlayın. Controller'ın bulunması için uygulama sınıfını `com.example.reactive` paketinde tutun; Kotlin projelerinde Kotlin Spring eklentisi de gereklidir.

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webflux</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-webflux'
```

---

## 🛠️ Adım 2: Reaktif REST Controller Oluşturun

Mono ve Flux kullanarak bloklamayan bir REST endpoint'i tanımlayın.

<Tabs>

<TabItem value="java" label="Java">

```java filename="ReactiveController.java"
package com.example.reactive;

import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

import java.time.Duration;
import java.util.List;

@RestController
@RequestMapping("/reactive")
public class ReactiveController {

    @GetMapping("/mono")
    public Mono<String> getMono() {
        return Mono.just("Reaktif Mono'dan Merhaba!");
    }

    @GetMapping(value = "/flux", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public Flux<String> getFlux() {
        return Flux.fromIterable(List.of("Merhaba", "Reaktif", "Flux", "Dünyası"))
                   .delayElements(Duration.ofSeconds(1));
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ReactiveController.kt"
package com.example.reactive

import org.springframework.http.MediaType
import org.springframework.web.bind.annotation.*
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import java.time.Duration

@RestController
@RequestMapping("/reactive")
class ReactiveController {

    @GetMapping("/mono")
    fun getMono(): Mono<String> {
        return Mono.just("Reaktif Mono'dan Merhaba!")
    }

    @GetMapping(value = ["/flux"], produces = [MediaType.TEXT_EVENT_STREAM_VALUE])
    fun getFlux(): Flux<String> {
        return Flux.just("Merhaba", "Reaktif", "Flux", "Dünyası")
            .delayElements(Duration.ofSeconds(1))
    }
}
```

</TabItem>

</Tabs>

---

## ▶️ Uygulamayı Çalıştırma

Spring Boot uygulamasını çalıştırın:

```bash
./mvnw spring-boot:run
```

Veya Gradle kullanarak:

```bash
gradle bootRun
```

---

## 🧪 API'yi Test Etme

### Mono Endpoint Testi:

Bu kontrol adımı, endpoint davranışının beklenen çıktı ile uyumunu doğrulamak için kullanılır.

```bash
curl -X GET http://localhost:8080/reactive/mono
```

Beklenen çıktı:

```plaintext filename="snippet.txt"
Reaktif Mono'dan Merhaba!
```

### Flux Endpoint Testi:

Bu kontrol adımı, endpoint davranışının beklenen çıktı ile uyumunu doğrulamak için kullanılır.

```bash
curl -N http://localhost:8080/reactive/flux
```

Beklenen çıktı (her kelime için 1 saniyelik gecikme ile):

```plaintext filename="snippet.txt"
data:Merhaba

data:Reaktif

data:Flux

data:Dünyası
```

---

## 🏁 Sonuç

WebFlux controller, tek değer içeren bir `Mono` ve birden fazla gecikmeli değer içeren bir `Flux` döndürüyor. Yanıtları karşılaştırmak için iki endpoint'i de çağırın.
