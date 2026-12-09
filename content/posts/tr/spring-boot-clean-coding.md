---
title: 'Spring Boot Temiz Kodlama Pratikleri'
publishedDate: '2026-05-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-05-30'
summary: "Spring Boot projelerinde temiz kodlama ilkelerini uygulamayı öğrenin. En iyi uygulamalar, örnekler ve Java'da Lombok ile Kotlin temiz kodlama tekniklerinin faydaları."
thumbnail: '/images/spring-boot-clean-coding-thumbnail.webp'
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
  - id: 'clean-coding'
    name: 'Temiz Kodlama'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Temiz kodlama pratikleri, Spring Boot uygulamalarınızın bakımını kolaylaştırır, okunabilirliğini artırır ve geliştirilebilirliğini sağlar. Bu rehber, hem Java hem de Kotlin'de daha temiz ve verimli kod yazmanıza yardımcı olacak temel ipuçları ve kod örneklerini sunar.

---

## 🌟 Neden Temiz Kodlama?

Temiz kodlama ilkelerini benimsemek şu faydaları sağlar:

- Kodun okunabilirliğini ve bakımını iyileştirir.
- Teknik borcu azaltır.
- Yeni geliştiricilerin projeye alışmasını kolaylaştırır.
- Genişletilebilirlik ve hata ayıklama süreçlerini geliştirir.

---

## 📋 Gereksinimler

🗌 Aşağıdakilere sahip olduğunuzdan emin olun:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven veya Gradle kurulu
- 🔤 Bir Java IDE (IntelliJ IDEA, Eclipse vb.)
- 🛠️ Spring Boot temel bilgilerine hakimiyet

`com.example.cleanproject` paketinde Spring Web, Spring Data JPA ve H2 Database bağımlılıkları bulunan mevcut bir Spring Boot 3.x projesiyle başlayın. Aynı projede iki dili karıştırmak yerine örneklerin tamamında Java veya Kotlin seçin. Alt paketlerin taranması için ana uygulama sınıfı `com.example.cleanproject` paketinde olmalıdır. Kotlin için Kotlin reflection, Jackson Kotlin modülü ve `kotlin-spring` derleyici eklentisi gerekir. Aşağıdaki parçalar, projeye eklenecek bileşenlerdir; tam bir build dosyası değildir.

---

## 🛠️ Adım 1: Projenizi Yapılandırın

Spring Boot projenizi daha net bir hale getirmek için aşağıdaki gibi organize edin:

- Controller Katmanı: Gelen HTTP isteklerini yönetir.
- Service Katmanı: İş mantığını içerir.
- Repository Katmanı: Veritabanı ile etkileşir.

### Örnek Klasör Yapısı:

Bu klasör yapısı, katmanlar arası sorumlulukları ayırarak bakım ve geliştirme hızını artırır.

```text
src/main/java/com/example/cleanproject
├── controller
├── service
├── repository
├── entity
└── dto
```

---

## 🛠️ Adım 2: Java Kodlarında Lombok Kullanımı

Lombok, Java'daki gereksiz kodu azaltarak sınıflarınızı daha kısa ve okunabilir hale getirir. İşte Lombok'u etkili bir şekilde kullanmanın yöntemi:

### Lombok Bağlılığını Ekleyin

Önce Lombok bağımlılığını ekleyerek tekrar eden getter/setter ve constructor kodlarını otomatik üretime bırakın.

- Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.projectlombok</groupId>
  <artifactId>lombok</artifactId>
  <scope>provided</scope>
</dependency>
```

Spring Boot parent `lombok.version` değerini yönetirken, JDK 23 ve sonrasında da annotation processing çalışması için Maven compiler eklentisini açıkça yapılandırın:

```xml filename="pom.xml"
<build>
  <plugins>
    <plugin>
      <groupId>org.apache.maven.plugins</groupId>
      <artifactId>maven-compiler-plugin</artifactId>
      <configuration>
        <annotationProcessorPaths>
          <path>
            <groupId>org.projectlombok</groupId>
            <artifactId>lombok</artifactId>
            <version>${lombok.version}</version>
          </path>
        </annotationProcessorPaths>
      </configuration>
    </plugin>
  </plugins>
</build>
```

Projede zaten `build` bölümü varsa bu yapılandırmayı mevcut bölüme ekleyin. Spring Boot parent kullanılmıyorsa Lombok sürümünü açıkça yönetin.

- Gradle:

```groovy filename="build.gradle"
compileOnly 'org.projectlombok:lombok'
annotationProcessor 'org.projectlombok:lombok'
```

### Örnek: Lombok ile Entity

Değişebilir entity alanlarından equality ve string metotları üretmek yerine açık getter ve setter kullanın. Tablo adı, H2'nin ayrılmış `USER` sözcüğüyle çakışmayı önler.

```java filename="User.java"
package com.example.cleanproject.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;
import lombok.NoArgsConstructor;

@Getter
@Setter
@NoArgsConstructor
@Entity
@Table(name = "app_users")
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String name;

    private String email;
}
```

Faydalar:

- `@Getter` ve `@Setter`, entity eşitliği tanımlamadan erişim metotlarını üretir.
- `@NoArgsConstructor`, JPA'nın gerektirdiği parametresiz yapıcıyı sağlar.

---

## 🛠️ Adım 3: Kotlin'de Kısa ve Okunabilir Kod Yazın

Kotlin, modern özellikleri ile doğal olarak daha temiz kod yazılmasını sağlar:

### Örnek: Kotlin ile Entity

JPA entity'leri parametresiz yapıcıya ihtiyaç duyar; Hibernate, final olmayan entity ve özellikler için proxy oluşturabilir. Bu örnek, değişebilir entity durumunda `data class` kullanmak yerine bunları açıkça tanımlar.

```kotlin filename="User.kt"
package com.example.cleanproject.entity

import jakarta.persistence.*

@Entity
@Table(name = "app_users")
open class User {
    @field:Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    open var id: Long? = null
    open var name: String = ""
    open var email: String = ""
}
```

Üretilen kimlik başlangıçta `null` olur ve entity kaydedildiğinde atanır. Aşağıdaki DTO ise değer tabanlı eşitliğin uygun olduğu bir `data class` kullanır.

---

## 🛠️ Adım 4: Dependency Injection Prensiplerini Takip Edin

Bileşenleri ayırmak ve test edilebilirliği arttırmak için dependency injectionu kullanın.

### Örnek: Service Katmanı ile DI

Önce repository arayüzünü ekleyin. Spring Data uygulama başlarken bu arayüzün implementasyonunu oluşturur.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserRepository.java"
package com.example.cleanproject.repository;

import com.example.cleanproject.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;

public interface UserRepository extends JpaRepository<User, Long> {}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserRepository.kt"
package com.example.cleanproject.repository

import com.example.cleanproject.entity.User
import org.springframework.data.jpa.repository.JpaRepository

interface UserRepository : JpaRepository<User, Long>
```

</TabItem>

</Tabs>

Repository'yi servis yapıcısı üzerinden enjekte edin:

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserService.java"
package com.example.cleanproject.service;

import com.example.cleanproject.entity.User;
import com.example.cleanproject.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
@RequiredArgsConstructor
public class UserService {

    private final UserRepository userRepository;

    public List<User> getAllUsers() {
        return userRepository.findAll();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserService.kt"
package com.example.cleanproject.service

import com.example.cleanproject.entity.User
import com.example.cleanproject.repository.UserRepository
import org.springframework.stereotype.Service

@Service
class UserService(
    private val userRepository: UserRepository
) {
    fun getAllUsers(): List<User> = userRepository.findAll()
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 5: Veri Transferi İçin DTO'ları Kullanın

Data Transfer Object (DTO), domain ve API katmanlarını ayırarak daha iyi kapsülleme sağlar.

### Örnek: User İçin DTO

Controller her entity'yi bu yanıt DTO'suna dönüştürür; böylece kalıcılık nesneleri API yanıtından ayrılır.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserDTO.java"
package com.example.cleanproject.dto;

import lombok.Data;
import lombok.AllArgsConstructor;

@Data
@AllArgsConstructor
public class UserDTO {
    private String name;
    private String email;
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserDTO.kt"
package com.example.cleanproject.dto

data class UserDTO(
    val name: String,
    val email: String
)
```

</TabItem>

</Tabs>

---

### Controller Katmanı

HTTP isteklerini yönetmek ve service katmanıyla etkileşim sağlamak için bir controller uygulayın.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="UserController.java"
package com.example.cleanproject.controller;

import com.example.cleanproject.dto.UserDTO;
import com.example.cleanproject.service.UserService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
public class UserController {

    private final UserService userService;

    @GetMapping
    public List<UserDTO> getAllUsers() {
        return userService.getAllUsers().stream()
            .map(user -> new UserDTO(user.getName(), user.getEmail()))
            .toList();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="UserController.kt"
package com.example.cleanproject.controller

import com.example.cleanproject.dto.UserDTO
import com.example.cleanproject.service.UserService
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/api/users")
class UserController(
    private val userService: UserService
) {

    @GetMapping
    fun getAllUsers(): List<UserDTO> = userService.getAllUsers()
        .map { user -> UserDTO(user.name, user.email) }
}
```

</TabItem>

</Tabs>

---

## ▶️ Uygulamayı Çalıştırma

Maven projesinin kök dizininde, Maven wrapper varsa çalıştırın:

```bash
./mvnw spring-boot:run
```

Gradle projesinde bunun yerine `./gradlew bootRun` kullanın. Varsayılan gömülü H2 veritabanında başlangıç verisi yoksa aşağıdaki yanıt boş bir dizidir; H2'nin bellekteki verileri uygulama durduğunda kaybolur.

---

## 🧪 API'yi Test Edin

API'yi aşağıdaki cURL komutu ile test edebilirsiniz:

- Tüm kullanıcıları getir:

```bash
curl -X GET http://localhost:8080/api/users
```

Yeni bir veritabanı için beklenen yanıt: `[]` (HTTP 200).

---

## 🏁 Sonuç

Örnek, kalıcılık, servis ve API yanıt türlerini birbirinden ayırır. Gerçek bir dağıtıma uyarlamadan önce uygulama testleri ve kalıcı veritabanı yapılandırması ekleyin.
