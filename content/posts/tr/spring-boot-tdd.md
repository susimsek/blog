---
title: 'Spring Boot ile Test Odaklı Geliştirme'
publishedDate: '2026-06-12'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-12'
summary: 'Spring Boot ile TDD yaklaşımını uygulamayı; önce test yazarak, iş mantığını geliştirerek ve testlerle kaliteyi garanti altına alarak öğrenin.'
thumbnail: '/images/spring-boot-tdd-thumbnail.webp'
readingTime: '1 dk okuma'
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
  - id: 'tdd'
    name: 'TDD'
    color: 'blue'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Test Odaklı Geliştirme (TDD), iş mantığını uygulamadan önce testler yazarak sağlam uygulamalar geliştirmeni sağlar. Spring Boot ile birim testler yazmak hızlı, temiz ve etkilidir.

---

## 🌟 Neden Spring Boot ile TDD?

- Hataları Erken Yakala: Geliştirme aşamasında problemleri fark et.
- Temiz Tasarım: Modüler ve test edilebilir kod yapısı zorunlu olur.
- Güvenle Refactor Et: Testler değişikliklerde güven sağlar.
- Dokümantasyon: Testler, beklenen davranışı anlatır.

---

## 📋 Gereksinimler

Şunlara sahip olduğundan emin ol:

- ☕ JDK 17+ kurulu
- 📦 Maven veya Gradle
- 🔤 Java IDE (IntelliJ IDEA, Eclipse vb.)

---

## 🧪 Adım 1: Test Bağımlılıklarını Ekle

Projene Spring Boot test starter'ını ekle.

Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-test</artifactId>
  <scope>test</scope>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
testImplementation 'org.springframework.boot:spring-boot-starter-test'
```

---

## 🛠️ Adım 2: İlk Testini Yaz

Servisi yazmadan önce basit birim test oluştur.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="GreetingServiceTest.java"
package com.example.tdd;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class GreetingServiceTest {

    @Test
    void shouldReturnGreetingMessage() {
        GreetingService service = new GreetingService();
        String result = service.greet("World");
        assertEquals("Hello, World!", result);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="GreetingServiceTest.kt"
package com.example.tdd

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class GreetingServiceTest {

    @Test
    fun shouldReturnGreetingMessage() {
        val service = GreetingService()
        val result = service.greet("World")
        assertEquals("Hello, World!", result)
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 3: Servisi Oluşturun

Testi geçecek şekilde `GreetingService` sınıfını oluştur.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="GreetingService.java"
package com.example.tdd;

public class GreetingService {
    public String greet(String name) {
        return "Hello, " + name + "!";
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="GreetingService.kt"
package com.example.tdd

class GreetingService {
    fun greet(name: String): String {
        return "Hello, $name!"
    }
}
```

</TabItem>

</Tabs>

---

## ▶️ Uygulamayı Test Et

Testleri çalıştırmak için aşağıdaki komutu kullan:

```bash
./mvnw test
```

veya

```bash
gradle test
```

Test başarıyla geçmeli ✅

---

### Refactor ve Tekrarla

Test geçtikten sonra kodu güvenle refactor edebilirsin. TDD döngüsü şöyledir:

1. Red – Başarısız test yaz
2. Green – Testi geçir
3. Refactor – Kodu temizle

---

## 🏁 Sonuç

Örnekte önce test yazılıyor, ardından servis uygulanıp testler çalıştırılıyor. Sonraki davranışı eklerken de önce testini yazarak aynı döngüyü sürdürebilirsiniz.
