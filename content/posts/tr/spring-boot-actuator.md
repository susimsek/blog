---
title: 'Spring Boot Actuator'
publishedDate: '2026-05-28'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-05-28'
summary: 'Spring Boot Actuator kullanarak uygulamalarınızı izleme ve yönetme. Endpointler, özelleştirme ve güvenlik örneklerini içerir.'
thumbnail: '/images/spring-boot-actuator-thumbnail.webp'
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
  - id: 'actuator'
    name: 'Actuator'
    color: 'orange'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'cyan'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot Actuator, uygulamalarınızı izlemek ve yönetmek için prodüksiyon seviyesinde hazır özellikler sunar. Bu rehber, Actuator'ın yeteneklerini, nasıl etkinleştirileceğini ve endpointlerin nasıl güvenlik altına alınacağını incelemektedir.

---

## 🌟 Neden Spring Boot Actuator Kullanılır?

Spring Boot Actuator geliştiricilere şunları sağlar:

- Uygulama sağlığını izleme
- Metrik ve bilgi toplama
- Operasyonel görevler için yönetim endpointlerini yayınlamış olma

---

## 📋 Gereksinimler

📋 Aşağıdaki şartların karşılandığından emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven veya Gradle yüklenmiş olmalı
- 🔤 Bir Java IDE (IntelliJ IDEA, Eclipse vb.)

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Actuator'ı etkinleştirmek için, projenize aşağıdaki bağımlılıkları ekleyin:

- Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-security</artifactId>
</dependency>
```

- Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-actuator'
implementation 'org.springframework.boot:spring-boot-starter-web'
implementation 'org.springframework.boot:spring-boot-starter-security'
```

---

## 🛠️ Adım 2: Actuator Endpointlerini Etkinleştirin

Seçilen endpoint'leri `application.properties` içinde HTTP üzerinden erişime açın.

:::warning
Erişime açmak tek başına güvenlik sağlamaz; aşağıdaki yapılandırma yönetici yetkisi gerektirir.
:::

### Örnek Konfigürasyon:

Bu yapılandırmayı başlangıç noktası olarak alın, sonra ortamınıza göre değerleri uyarlayın.

```properties filename="application.properties"
management.endpoints.web.exposure.include=health,info,metrics
management.endpoint.health.show-details=when-authorized
```

---

## 🛠️ Adım 3: Actuator Endpointlerini Kullanmaya Başlayın

İşte sık kullanılan Actuator endpointleri:

- `/actuator/health`: Uygulama sağlık durumu sağlar.
- `/actuator/info`: Uygulama metadatasını gösterir.
- `/actuator/metrics`: Uygulama performans metriklerini sunar.

Bu endpoint'leri çağırmadan önce 5. adımda açıklanan yönetici hesabını yapılandırın.

Örnek:

```bash
curl -u "$SPRING_SECURITY_USER_NAME:$SPRING_SECURITY_USER_PASSWORD" http://localhost:8080/actuator/health
```

---

## 🛠️ Adım 4: Actuator Endpointlerini Özelleştirin

Actuator endpointlerini ihtiyaçlarınıza göre özelleştirin. Örneğin, `/actuator/info` endpointi için ek metadata tanımlayabilirsiniz:

```properties filename="application.properties"
management.info.env.enabled=true
info.app.name=Benim Uygulamam
info.app.version=1.0.0
info.app.description=Spring Boot Actuator Örneği
```

---

## 🛠️ Adım 5: Actuator Endpointlerini Güvenli Hale Getirin

Bu yerel örnekte uygulamayı başlatmadan önce ortamda `SPRING_SECURITY_USER_NAME`, `SPRING_SECURITY_USER_PASSWORD` ve `SPRING_SECURITY_USER_ROLES=ADMIN` değerlerini ayarlayın. Güçlü bir parola seçin ve parolayı repoya eklemeyin. Aşağıdaki filtre zinciri Actuator için `ADMIN` rolü, diğer istekler için kimlik doğrulama gerektirir. Üretimde uygun kimlik yönetimi ve HTTPS yapılandırın.

Kotlin için yapılandırma sınıfının proxy ile kullanılabilmesi amacıyla `kotlin-spring` derleyici eklentisini içeren bir Spring Initializr projesi kullanın.

<Tabs>

<TabItem value="java" label="Java">

```java filename="SecurityConfig.java"
package com.example.demo.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Bean;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class SecurityConfig {

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(requests -> requests
                .requestMatchers("/actuator/**").hasRole("ADMIN")
                .anyRequest().authenticated())
            .httpBasic(Customizer.withDefaults());
        return http.build();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="SecurityConfig.kt"
package com.example.demo.config

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.security.config.Customizer
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.web.SecurityFilterChain

@Configuration
class SecurityConfig {

    @Bean
    fun securityFilterChain(http: HttpSecurity): SecurityFilterChain {
        http.authorizeHttpRequests { requests ->
            requests.requestMatchers("/actuator/**").hasRole("ADMIN")
                .anyRequest().authenticated()
        }.httpBasic(Customizer.withDefaults())
        return http.build()
    }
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

Actuator endpointlerine erişim sağlamak için:

```text
http://localhost:8080/actuator/health
```

---

## 🧪 API'ı Test Edin

Actuator endpointlerini cURL veya tarayıcı kullanarak test edebilirsiniz:

- Health Endpoint:

```bash
curl -u "$SPRING_SECURITY_USER_NAME:$SPRING_SECURITY_USER_PASSWORD" http://localhost:8080/actuator/health
```

- Info Endpoint:

```bash
curl -u "$SPRING_SECURITY_USER_NAME:$SPRING_SECURITY_USER_PASSWORD" http://localhost:8080/actuator/info
```

---

## 🏁 Sonuç

Actuator sağlık, bilgi ve metrik endpoint'leri sunuyor; yapılandırma erişimi sınırlamayı da gösteriyor. Endpoint'leri açmadan önce hangilerinin gerekli olduğunu değerlendirin.
