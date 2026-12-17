---
title: 'Spring Boot Sanal Thread’li Asenkron Görevler'
publishedDate: '2026-06-15'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-15'
summary: 'Spring Boot’ta JDK 21 sanal thread’leri ve `@Async` anotasyonunu kullanarak hafif ve ölçeklenebilir asenkron görevleri nasıl oluşturacağınızı öğrenin.'
thumbnail: '/images/spring-boot-async-virtual-thumbnail.webp'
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
  - id: 'async-tasks'
    name: 'Asenkron Görevler'
    color: 'blue'
  - id: 'virtual-thread'
    name: 'Sanal Thread'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot 3.2 ve üzeri sürümler, JDK 21’in sanal thread desteğini otomatik olarak yapılandırarak `@Async` anotasyonuyla basit ve yüksek performanslı asenkron işlemler yapmanıza imkan tanır.

---

## 🌟 Neden Spring Boot'ta Sanal Thread Kullanmalıyız?

- Hafif Maliyet: Sanal thread’ler, geleneksel platform thread’lere kıyasla çok daha az kaynak kullanır.
- Asenkron yürütme: `@Async` işi executor'a aktarır; işin kendisi yine bloklayıcı olabilir.
- Kapasite: Veritabanı bağlantıları, uzak servisler ve CPU sınırlı kaynaklardır.
- Basit varsayılan: Özel executor tarafından geçersiz kılınmadığında Boot executor'ı tek bir özellikle etkinleştirilir.

---

## 📋 Gereksinimler

- ☕ Java Development Kit (JDK) 21 veya üzeri
- 📦 Spring Boot 3.2+
- 🔤 IDE (IntelliJ IDEA, Eclipse vb.)
- Kotlin örnekleri Spring'in servise proxy uygulayabilmesi için Kotlin Spring derleyici eklentisini gerektirir.

---

## 🛠️ Adım 1: Bağımlılıkları Ekle

Asenkron işleme olanak tanıyan `spring-boot-starter-web` paketini projenize ekleyin.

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

## 🛠️ Adım 2: Sanal Thread’leri Aktifleştir

`application.yml` veya `application.properties` dosyanıza şu satırı ekleyin:

```yaml filename="application.yml"
spring:
  threads:
    virtual:
      enabled: true
```

```properties filename="application.properties"
spring.threads.virtual.enabled=true
```

Bu ayar, uygun olduğunda ve özel yapılandırmayla değiştirilmediğinde aşağıdakileri etkiler:

- `applicationTaskExecutor` (Async)
- Task scheduler (`@Scheduled`)
- HTTP sunucu thread havuzları (Tomcat/Jetty)

Varsayılan proxy modunda yalnızca başka bir bean üzerinden gelen çağrılar yakalanır. Servisin kendi içindeki çağrısı `@Async` anotasyonunu atlar. Sanal thread'ler bloklayıcı işlemleri bloklamasız yapmaz veya downstream eşzamanlılık sınırlarını kaldırmaz.

---

## 🛠️ Adım 3: Asenkron Desteği Aktif Etme

Ana uygulama sınıfınıza `@EnableAsync` ekleyin:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="AsyncVirtualApplication.java"
package com.example.async;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableAsync;

@SpringBootApplication
@EnableAsync
public class AsyncVirtualApplication {
    public static void main(String[] args) {
        SpringApplication.run(AsyncVirtualApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="AsyncVirtualApplication.kt"
package com.example.async

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.scheduling.annotation.EnableAsync

@SpringBootApplication
@EnableAsync
class AsyncVirtualApplication

fun main(args: Array<String>) {
    runApplication<AsyncVirtualApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 4: Asenkron Servis Tanımla

`@Async` anotasyonlu metodlar sanal thread üzerinde çalışır:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="AsyncVirtualService.java"
package com.example.async;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.time.LocalTime;
import java.util.concurrent.CompletableFuture;

@Service
public class AsyncVirtualService {
    private static final Logger log = LoggerFactory.getLogger(AsyncVirtualService.class);

    @Async
    public void runTask() {
        log.info("[{}] Asenkron başlatıldı: {}", LocalTime.now(), Thread.currentThread());
        try { Thread.sleep(1000); } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return;
        }
        log.info("[{}] Asenkron tamamlandı: {}", LocalTime.now(), Thread.currentThread());
    }

    @Async
    public CompletableFuture<String> runAndReturn() {
        try {
            Thread.sleep(500);
            return CompletableFuture.completedFuture("Tamamlandı");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return CompletableFuture.failedFuture(interrupted);
        }
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="AsyncVirtualService.kt"
package com.example.async

import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Service

import java.time.LocalTime
import java.util.concurrent.CompletableFuture

@Service
class AsyncVirtualService {
    private val log = LoggerFactory.getLogger(AsyncVirtualService::class.java)

    @Async
    fun runTask() {
        log.info("[{}] Asenkron başlatıldı: {}", LocalTime.now(), Thread.currentThread())
        try { Thread.sleep(1000) } catch (interrupted: InterruptedException) {
            Thread.currentThread().interrupt()
            return
        }
        log.info("[{}] Asenkron tamamlandı: {}", LocalTime.now(), Thread.currentThread())
    }

    @Async
    fun runAndReturn(): CompletableFuture<String> {
        return try {
            Thread.sleep(500)
            CompletableFuture.completedFuture("Tamamlandı")
        } catch (interrupted: InterruptedException) {
            Thread.currentThread().interrupt()
            CompletableFuture.failedFuture(interrupted)
        }
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 5: REST Controller ile Tetikle

Aşağıdaki endpoint’leri kullanarak servis metodlarını tetikleyin:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="AsyncVirtualController.java"
package com.example.async;

import java.util.concurrent.CompletableFuture;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/async")
public class AsyncVirtualController {

    private final AsyncVirtualService service;

    public AsyncVirtualController(AsyncVirtualService service) {
        this.service = service;
    }

    @GetMapping("/run")
    public String triggerRun() {
        service.runTask();
        return "Asenkron sanal thread görevi tetiklendi";
    }

    @GetMapping("/run-return")
    public CompletableFuture<String> triggerRunAndReturn() {
        return service.runAndReturn();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="AsyncVirtualController.kt"
package com.example.async

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

import java.util.concurrent.CompletableFuture

@RestController
@RequestMapping("/async")
class AsyncVirtualController(private val service: AsyncVirtualService) {

    @GetMapping("/run")
    fun triggerRun(): String {
        service.runTask()
        return "Asenkron sanal thread görevi tetiklendi"
    }

    @GetMapping("/run-return")
    fun triggerRunAndReturn(): CompletableFuture<String> {
        return service.runAndReturn()
    }
}
```

</TabItem>

</Tabs>

:::warning
`/run` yanıtı işin başarıyla tamamlandığını değil, executor'a gönderildiğini gösterir; hataları gözlemlemek için `AsyncUncaughtExceptionHandler` yapılandırın veya future kullanın.
:::

Diğer endpoint, istek thread'ini `get()` ile bekletmek yerine future'ı Spring MVC'ye döndürür.

---

## ▶️ Uygulamayı Çalıştır

```bash
./mvnw spring-boot:run
# veya
gradle bootRun
```

---

## 🧪 Endpointleri Test Et

Void görevi tetikle

```bash
curl http://localhost:8080/async/run
```

Sanal thread başlangıç/bitiş log’larını kontrol edin.

Sonuç döndüren görevi tetikle

```bash
curl http://localhost:8080/async/run-return
# dönen: "Tamamlandı"
```

---

## 🏁 Sonuç

Örnekte sanal thread'ler etkinleştirilip `@Async` metotları REST endpoint'leri üzerinden çağrılıyor. Her isteğin ardından görevin çalışmasını loglardan takip edebilirsiniz.
