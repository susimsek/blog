---
title: 'Spring Boot Config Server'
publishedDate: '2026-06-09'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-09'
summary: 'Spring Boot Config Server kullanarak merkezi yapılandırma yönetimini nasıl gerçekleştireceğinizi öğrenin.'
thumbnail: '/images/spring-boot-config-server-thumbnail.webp'
readingTime: '4 dk okuma'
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
  - id: 'config-server'
    name: 'Config Server'
    color: 'blue'
  - id: 'microservice'
    name: 'Mikroservis'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot Config Server, dağıtılmış uygulamalar için merkezi yapılandırma yönetimi sağlar. Bu kılavuzda bir sunucu ve yapılandırmayı başlangıçta okuyan bir istemci kurulur.

---

## 🌟 Neden Config Server Kullanmalıyız?

- Merkezi Yapılandırma: Uygulama ayarlarını tek bir yerde yönetin.
- Yapılandırma Yenileme: Ek istemci yapılandırması ve bir yenileme tetikleyicisiyle uygun bean'ler hizmet yeniden başlatılmadan değişiklikleri alabilir.
- Environment Profilleri: Geliştirme, test ve üretim ortamları için farklı yapılandırmaları destekler.
- Güvenlik ve Erişim Kontrolü: Dağıtımınıza uygun kimlik doğrulama, TLS ve sır yönetimi uygulayın.
- Git Entegrasyonu: Yapılandırma sürümlerini yönetmek ve izlemek için Git kullanın.

:::warning
Bu makaledeki örnek kimlik doğrulama veya TLS yapılandırmaz. Örneği herkese açık sunmayın ve Git deposunda gerçek sırlar saklamayın.
:::

---

## 📋 Gereksinimler

Aşağıdaki bileşenlerin sisteminizde yüklü olduğundan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven veya Gradle yüklü
- 📁 Git Deposu (Yapılandırmaları saklamak için)
- Her birinde uyumlu Spring Cloud BOM tanımlanmış iki ayrı Spring Boot projesi. Örneğin Spring Boot 3.5.x, Spring Cloud 2025.0.x kullanır; [uyumluluk tablosunu](https://spring.io/projects/spring-cloud/) kontrol edin. Her iki projeye Spring Web ekleyin; Kotlin kullanırken Kotlin Spring eklentisini de ekleyin.

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Spring Cloud Config Server için gerekli bağımlılıkları ekleyin.

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-config-server</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.cloud:spring-cloud-config-server'
```

---

## 🛠️ Adım 2: Config Server Uygulamasını Oluşturma

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ConfigServerApplication.java"
package com.example.configserver;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.config.server.EnableConfigServer;

@SpringBootApplication
@EnableConfigServer
public class ConfigServerApplication {
    public static void main(String[] args) {
        SpringApplication.run(ConfigServerApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ConfigServerApplication.kt"
package com.example.configserver

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.cloud.config.server.EnableConfigServer

@SpringBootApplication
@EnableConfigServer
class ConfigServerApplication

fun main(args: Array<String>) {
    runApplication<ConfigServerApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 3: Config Server'ı Yapılandırma

Config ayarlarını saklamak için Git deposunu belirten bir `application.yml` dosyası oluşturun.

```yaml filename="application.yml"
server:
  port: 8888
spring:
  cloud:
    config:
      server:
        git:
          uri: https://github.com/example/config-repo
          default-label: main
```

> Not: `https://github.com/example/config-repo` adresini kendi Git deponuzla değiştirin.

---

## 🛠️ Adım 4: Konfigürasyon Deposu Oluşturma

Git deposunda (`config-repo`) bir `application.yml` dosyası oluşturun:

```yaml filename="application.yml"
config.key: 'Merhaba, Config Server!'
```

Dosyayı ekleyip gönderin:

```bash
git add application.yml
git commit -m "Konfigürasyon dosyası eklendi"
git push origin main
```

---

## ▶️ Config Server'ı Çalıştırma

Config Server uygulamasını başlatın:

```bash
./mvnw spring-boot:run
```

veya Gradle kullanarak:

```bash
gradle bootRun
```

Config Server'ın çalıştığını doğrulamak için şu komutu çalıştırın:

```bash
curl -X GET http://localhost:8888/application/default
```

Beklenen Çıktı:

```json filename="config.json"
{
  "name": "application",
  "profiles": ["default"],
  "propertySources": [
    {
      "name": "https://github.com/example/config-repo/application.yml",
      "source": {
        "config.key": "Merhaba, Config Server!"
      }
    }
  ]
}
```

---

## 🛠️ Adım 5: İstemci Uygulamayı Yapılandırma

### Bağımlılıkları Ekleme

Bu adımda istemcinin Config Server üzerinden merkezi ayarları çekebilmesi için gerekli starter bağımlılığını ekliyoruz.

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-config</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.cloud:spring-cloud-starter-config'
```

### İstemci Uygulama Yapılandırması

İstemcinin `application.yml` dosyasına aşağıdakileri ekleyin. İstemci başlatılırken sunucunun erişilebilir olması gerekir:

```yaml filename="application.yml"
spring:
  application:
    name: config-client
  config:
    import: 'configserver:http://localhost:8888'
```

### İstemci Uygulama Kodu

İstemci kodu, Config Server'dan aldığı ayarı kullanır.

Bu istemci değeri başlangıçta okur; sonraki değişiklikleri otomatik olarak izlemez veya uygulamaz. Uygun bean'leri yeniden başlatmadan yenilemek için `@RefreshScope` gibi yenileme davranışı ve bir yenileme tetikleyicisi yapılandırın; Actuator refresh endpoint'i erişime açılırsa güvenliğini sağlayın. Bu adımlar örneğin kapsamı dışındadır. Ayrıntılar için [Spring Cloud yenileme belgelerine](https://docs.spring.io/spring-cloud-commons/reference/4.3/spring-cloud-commons/application-context-services.html#refresh-scope) bakın.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ConfigClientApplication.java"
package com.example.configclient;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.beans.factory.annotation.Value;

@SpringBootApplication
@RestController
@RequestMapping("/config")
public class ConfigClientApplication {

  @Value("${config.key:not found}")
  private String configValue;

  @GetMapping
  public String getConfigValue() {
    return "Konfigürasyon Değeri: " + configValue;
  }

  public static void main(String[] args) {
    SpringApplication.run(ConfigClientApplication.class, args);
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ConfigClientApplication.kt"
package com.example.configclient

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.beans.factory.annotation.Value

@SpringBootApplication
@RestController
@RequestMapping("/config")
class ConfigClientApplication {

    @Value("\${config.key:not found}")
    private lateinit var configValue: String

    @GetMapping
    fun getConfigValue(): String {
        return "Konfigürasyon Değeri: $configValue"
    }
}

fun main(args: Array<String>) {
    runApplication<ConfigClientApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## ▶️ İstemci Uygulamayı Çalıştırma

İstemci uygulamasını başlatmak için:

```bash
./mvnw spring-boot:run
```

veya Gradle kullanarak:

```bash
gradle bootRun
```

Config Server'dan konfigürasyonu almak için:

```bash
curl -X GET http://localhost:8080/config
```

Beklenen Çıktı:

```plaintext filename="snippet.txt"
Konfigürasyon Değeri: Merhaba, Config Server!
```

---

## 🏁 Sonuç

Config Server ayarları yapılandırma deposundan okuyor; istemci ise bunları Spring Cloud Config üzerinden alıyor. Örneği denerken sunucuyu istemciden önce başlatın.
