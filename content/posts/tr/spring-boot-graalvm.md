---
title: 'Spring Boot ile GraalVM Native Uygulama'
publishedDate: '2026-06-03'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-03'
summary: 'Spring Boot uygulamalarınızı GraalVM native imajı olarak derleyerek daha hızlı başlatma süreleri ve azaltılmış kaynak kullanımı elde etmeyi öğrenin.'
thumbnail: '/images/spring-boot-graalvm-thumbnail.webp'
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
  - id: 'graalvm'
    name: 'GraalVM'
    color: 'pink'
  - id: 'native-image'
    name: 'Native İmaj'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot ile GraalVM Native, geliştiricilere daha hızlı başlatma süreleri, azaltılmış bellek tüketimi ve artırılmış güvenlik sunan uygulamalar oluşturma imkânı tanır. Native imaj desteği sayesinde, Spring Boot uygulamalarınız kaynak kısıtlı ortamlarda etkin bir şekilde çalışabilir ve modern bulut tabanlı mimariler için ideal bir seçenek haline gelir.

---

## 🌟 Neden GraalVM ile Native Uygulama Oluşturalım?

- Daha Hızlı Başlatma Süreleri: Native imajlar, JVM tabanlı uygulamalara kıyasla çok daha hızlı başlatılır.
- Azaltılmış Kaynak Kullanımı: Native imajlar daha az bellek kullanır, bu da bulut ve konteynerize ortamlar için idealdir.
- Artırılmış Güvenlik: Daha küçük bir runtime ve sınırlı bir yüzey alanı sunar.

---

## 📋 Gereksinimler

Aşağıdakilere sahip olduğunuzdan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 🛠 GraalVM native-image desteği ile yüklenmiş
- 🕝 Maven veya Gradle
- 🐳 Docker (opsiyonel, konteyner imajları oluşturmak için)

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

`pom.xml` veya `build.gradle` dosyanıza GraalVM Native Build Tools eklentisini ekleyin.

Spring Initializr ile Spring Web ve GraalVM Native Support içeren bir Spring Boot 3.5 projesi oluşturun. Maven için `spring-boot-starter-parent` kullanın ve build bölümüne hem `spring-boot-maven-plugin` hem native eklentisini ekleyin; parent, `native` profilini ve eklenti sürümünü sağlar. Gradle için üretilen Spring Boot ve dil eklentilerini koruyun. Aşağıdaki çalıştırılabilir dosya için artifact/proje adını `myproject` olarak seçin.

Maven:

```xml filename="pom.xml"
<plugin>
    <groupId>org.graalvm.buildtools</groupId>
    <artifactId>native-maven-plugin</artifactId>
</plugin>
```

Gradle:

```groovy filename="build.gradle"
plugins {
    id 'org.graalvm.buildtools.native' version '0.10.6'
}
```

---

## 🛠️ Adım 2: Bir REST Controller Yazın

Native imaj fonksiyonelliğini test etmek için basit bir REST endpoint oluşturun.

<Tabs>

<TabItem value="java" label="Java">

```java filename="MyApplication.java"
package com.example.graalvmnative;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@SpringBootApplication
@RestController
public class MyApplication {

    public static void main(String[] args) {
        SpringApplication.run(MyApplication.class, args);
    }

    @GetMapping("/greeting")
    public String greeting() {
        return "Hello from GraalVM Native!";
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="MyApplication.kt"
package com.example.graalvmnative

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

@SpringBootApplication
@RestController
class MyApplication {

    @GetMapping("/greeting")
    fun greeting(): String = "Hello from GraalVM Native!"
}

fun main(args: Array<String>) {
    runApplication<MyApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 3: Native İmaj Oluşturun

Maven:
Native imaj oluşturmak için aşağıdaki komutu çalıştırın:

```bash
mvn -Pnative native:compile
```

Gradle:
Aşağıdaki komutu çalıştırın:

```bash
gradle nativeCompile
```

---

## 🛠️ Adım 4: Docker İmajı Oluşturun

Spring Boot, native yürütülebilir dosyalarla Docker imajları oluşturmayı destekler.

Maven:

```bash
mvn -Pnative spring-boot:build-image -Dspring-boot.build-image.imageName=myproject:0.0.1-SNAPSHOT
```

Gradle:

```bash
gradle bootBuildImage --imageName=myproject:0.0.1-SNAPSHOT
```

Docker imajı local olarak hazır olacak ve aşağıdaki komutla çalıştırılabilir:

```bash
docker run --rm -p 8080:8080 myproject:0.0.1-SNAPSHOT
```

---

## ▶️ Uygulamayı Çalıştırma

### Yerel Olarak Çalıştırma

Native imajı doğrudan çalıştırabilirsiniz:

```bash
./target/myproject
```

Gradle için çalıştırılabilir dosya `./build/native/nativeCompile/myproject` konumundadır. 8080 portunda yerel dosyayı veya konteyneri çalıştırın; ikisini aynı anda çalıştırmayın.

### Docker'da Çalıştırma

Eğer Docker imajı oluşturduysanız, aşağıdaki komutu kullanarak çalıştırabilirsiniz:

```bash
docker run --rm -p 8080:8080 myproject:0.0.1-SNAPSHOT
```

---

## 🧪 API'yı Test Etme

REST endpoint'i cURL veya Postman kullanarak test edin:

```bash
curl -X GET http://localhost:8080/greeting
```

Beklenen çıktı:

```plaintext filename="snippet.txt"
Hello from GraalVM Native!
```

---

## 🏁 Sonuç

Örnekte Spring Boot uygulaması native olarak derlenip container imajına alınıyor. Oluşan uygulamayı çalıştırıp REST endpoint'ini çağırarak kontrol edin.
