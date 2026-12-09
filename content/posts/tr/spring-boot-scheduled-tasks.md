---
title: 'Spring Boot Planlanmış Görevler'
publishedDate: '2026-06-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-05'
summary: 'Spring Boot ile @Scheduled anotasyonunu kullanarak belirli aralıklarla veya cron ifadeleriyle arka plan görevlerini nasıl çalıştıracağınızı öğrenin.'
thumbnail: '/images/spring-boot-scheduled-thumbnail.webp'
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
  - id: 'scheduled-tasks'
    name: 'Planlanmış Görevler'
    color: 'blue'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot, `@Scheduled` anotasyonu ile arka planda çalışan görevleri kolayca planlamanızı sağlar. Bu yöntem, periyodik görevleri, otomasyon süreçlerini ve toplu işlemleri manuel müdahaleye gerek kalmadan yürütmek için idealdir.

---

## 🌟 Neden Spring Boot @Scheduled Kullanmalıyız?

- Görevleri Otomatikleştirin: İşlemleri belirli aralıklarla çalıştırın.
- Kaynakları Verimli Kullanın: Ana iş parçacıklarını bloklamadan görevleri planlayın.
- Farklı Zamanlama Seçenekleri: Sabit oranlı, sabit gecikmeli veya cron tabanlı zamanlamalar.
- Spring Boot Entegrasyonu: Uygulama yaşam döngüsüyle sorunsuz çalışır.

---

## 📋 Gereksinimler

Şunlara sahip olduğunuzdan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven veya Gradle kurulu
- 🔤 Bir Java IDE (IntelliJ IDEA, Eclipse vb.)

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Bu örnekte uygulamayı gömülü bir web sunucusuyla açık tutmak için `pom.xml` veya `build.gradle` dosyanıza `spring-boot-starter-web` ekleyin.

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

:::tip
Zamanlama için web sunucusu zorunlu değildir; web dışı bir uygulamada uygun yaşam döngüsüyle `spring-boot-starter` kullanılabilir.
:::

---

## 🛠️ Adım 2: Cron Etkinleştirme

Cron desteğini etkinleştirmek için ana uygulama sınıfınıza `@EnableScheduling` anotasyonunu ekleyin.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ScheduledApplication.java"
package com.example.scheduled;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class ScheduledApplication {
    public static void main(String[] args) {
        SpringApplication.run(ScheduledApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ScheduledApplication.kt"
package com.example.scheduled

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.scheduling.annotation.EnableScheduling

@SpringBootApplication
@EnableScheduling
class ScheduledApplication

fun main(args: Array<String>) {
    runApplication<ScheduledApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 3: Planlanmış Bir Görev Tanımlayın

`@Scheduled` kullanarak zamanlanmış bir görev oluşturun.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ScheduledTask.java"
package com.example.scheduled;

import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import java.time.LocalTime;

@Service
public class ScheduledTask {

    @Scheduled(fixedRate = 5000)
    public void runTask() {
        System.out.println("Planlanmış görev çalıştırıldı: " + LocalTime.now());
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ScheduledTask.kt"
package com.example.scheduled

import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Service
import java.time.LocalTime

@Service
class ScheduledTask {

    @Scheduled(fixedRate = 5000)
    fun runTask() {
        println("Planlanmış görev çalıştırıldı: ${LocalTime.now()}")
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

Planlanmış görev her 5 saniyede bir çalıştırılacaktır.

---

## 🧪 Planlanmış Görevi Test Etme

### Beklenen Konsol Çıktısı:

Kendi log çıktınızı bu örnekle karşılaştırarak davranışın doğru çalıştığını hızlıca teyit edin.

```plaintext filename="snippet.txt"
Planlanmış görev çalıştırıldı: 12:00:01
Planlanmış görev çalıştırıldı: 12:00:06
Planlanmış görev çalıştırıldı: 12:00:11
```

---

## 🏁 Sonuç

`@Scheduled` örneği, görevleri yapılandırılan aralıklarla çalıştırıyor. Uygulamayı açık bırakıp konsol çıktısını beklenen zamanlamayla karşılaştırın.
