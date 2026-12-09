---
title: 'Spring Boot Eureka Server'
publishedDate: '2026-06-10'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-10'
summary: 'Mikro hizmet mimarisinde servis keşfi için Spring Boot Eureka serverın nasıl kurulacağını ve yapılandırılacağını öğrenin.'
thumbnail: '/images/spring-boot-eureka-server-thumbnail.webp'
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
  - id: 'eureka-server'
    name: 'Eureka Server'
    color: 'blue'
  - id: 'microservice'
    name: 'Mikroservis'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot Eureka Server, mikroservis mimarisinde servis kaydı ve keşfi sağlayan bir servis kayıt merkezi olarak çalışır. Mikroservislerin kendilerini otomatik olarak kaydetmelerine ve diğer servisleri dinamik olarak keşfetmelerine olanak tanır. Bu kılavuzda, Spring Boot ile Eureka serverın nasıl kurulacağını ve yapılandırılacağını öğreneceksiniz.

---

## 🌟 Neden Eureka Server Kullanmalıyız?

- Servis Keşfi: Mikro servislerin otomatik olarak kaydolmasını ve keşfedilmesini sağlar.
- Yük Dengeleme: Eureka kayıtları, istemci tarafında servis örneği seçmek için Spring Cloud LoadBalancer ile kullanılabilir.
- Hata Toleransı: Bir servis başarısız olursa alternatif örnekleri bulmaya yardımcı olur.
- Ölçeklenebilirlik: Mikroserivslerin kolayca ölçeklenmesini sağlar.
- Spring Cloud Entegrasyonu: Spring Boot uygulamalarıyla sorunsuz çalışır.

---

## 📋 Gereksinimler

Aşağıdakilerin kurulu olduğundan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven veya Gradle yüklü
- Uyumlu Spring Cloud BOM'u kullanan iki ayrı Spring Boot projesi. Örneğin Spring Boot 3.5.x, 2025.0.x sürüm trenini kullanır; [uyumluluk tablosunu](https://spring.io/projects/spring-cloud/) kontrol edip BOM'u her iki projeye ekleyin. Kotlin projeleri Kotlin Spring eklentisini gerektirir.

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-netflix-eureka-server</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.cloud:spring-cloud-starter-netflix-eureka-server'
```

---

## 🛠️ Adım 2: Eureka Sunucu Uygulamasını Oluşturun

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="EurekaServerApplication.java"
package com.example.eurekaserver;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.netflix.eureka.server.EnableEurekaServer;

@SpringBootApplication
@EnableEurekaServer
public class EurekaServerApplication {
    public static void main(String[] args) {
        SpringApplication.run(EurekaServerApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="EurekaServerApplication.kt"
package com.example.eurekaserver

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.cloud.netflix.eureka.server.EnableEurekaServer

@SpringBootApplication
@EnableEurekaServer
class EurekaServerApplication

fun main(args: Array<String>) {
    runApplication<EurekaServerApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 3: Eureka Server'ı Yapılandırma

Bir `application.yml` dosyası oluşturun ve aşağıdaki yapılandırmayı ekleyin:

```yaml filename="application.yml"
server:
  port: 8761
spring:
  application:
    name: eureka-server
eureka:
  client:
    register-with-eureka: false
    fetch-registry: false
  server:
    wait-time-in-ms-when-sync-empty: 5
```

> Not: Eureka Sunucusu kendisini kaydetmez.

---

## ▶️ Eureka Server'ı Çalıştırma

Eureka Server uygulamasını başlatın:

```bash
./mvnw spring-boot:run
```

veya Gradle kullanarak:

```bash
gradle bootRun
```

Eureka Server kontrol paneline erişmek için:

[Eureka kontrol panelini açın](http://localhost:8761/).

---

## 🛠️ Adım 4: Bir İstemci Uygulamasını Kaydetme

### Bağımlılıkları Ekleyin

Bu bağımlılığı ayrı istemci projesine, örnekteki REST controller için `spring-boot-starter-web` ile birlikte ekleyin. Parçalar uyumlu Spring Cloud BOM'unun zaten içe aktarıldığını varsayar.

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-netflix-eureka-client</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.cloud:spring-cloud-starter-netflix-eureka-client'
```

### İstemci Uygulama Yapılandırması

İstemcinin `application.yml` dosyasına aşağıdaki yapılandırmayı ekleyin:

```yaml filename="application.yml"
spring:
  application:
    name: eureka-client
eureka:
  client:
    service-url:
      defaultZone: http://localhost:8761/eureka/
```

### İstemci Uygulama Kodu

Bu istemci örneği sunucuya kaydolmayı gösterir. Servisler arası çağrı veya yük dengeleme göstermez; bunlar ayrıca yapılandırılmış bir load-balanced istemci gerektirir. Eureka entegrasyonu için [Spring Cloud Netflix belgelerine](https://docs.spring.io/spring-cloud-netflix/reference/4.3/spring-cloud-netflix.html) bakın.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="EurekaClientApplication.java"
package com.example.eurekaclient;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@SpringBootApplication
@RestController
@RequestMapping("/client")
public class EurekaClientApplication {

    @GetMapping
    public String getClientMessage() {
        return "Merhaba, Eureka İstemcisi!";
    }

    public static void main(String[] args) {
        SpringApplication.run(EurekaClientApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="EurekaClientApplication.kt"
package com.example.eurekaclient

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@SpringBootApplication
@RestController
@RequestMapping("/client")
class EurekaClientApplication {

    @GetMapping
    fun getClientMessage(): String {
        return "Merhaba, Eureka İstemcisi!"
    }
}

fun main(args: Array<String>) {
    runApplication<EurekaClientApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## ▶️ İstemci Uygulamayı Çalıştırma

Eureka İstemci uygulamasını başlatın:

```bash
./mvnw spring-boot:run
```

veya Gradle kullanarak:

```bash
gradle bootRun
```

Eureka Server'a kayıtlı olup olmadığını kontrol etmek için şu adresi ziyaret edin:

[Eureka kontrol panelini açın](http://localhost:8761/).

---

## 🏁 Sonuç

Örnekte bir Eureka registry başlatılıyor ve istemci bu registry'ye kaydoluyor. Her iki uygulamayı başlattıktan sonra kayıtlı servisi registry üzerinden kontrol edin.
