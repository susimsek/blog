---
title: 'Spring Boot JPA Auditing'
publishedDate: '2026-06-13'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-06-13'
summary: 'Spring Boot uygulamalarında JPA Auditing ile oluşturulma/değiştirilme tarihlerini ve kullanıcılarını otomatik olarak nasıl yakalayacağınızı öğrenin.'
thumbnail: '/images/spring-boot-jpa-auditing-thumbnail.webp'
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
  - id: 'spring-data'
    name: 'Spring Data'
    color: 'yellow'
  - id: 'jpa'
    name: 'JPA'
    color: 'blue'
  - id: 'auditing'
    name: 'Auditing'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot'ta JPA Auditing, bir entity'nin oluşturucusunu, son değiştireni ve zamanlarını alanlara yazabilir. Bu alanlar güncel durumu gösterir; değiştirilemez denetim günlüğü veya tüm değişikliklerin geçmişi değildir.

---

## 🌟 Neden JPA Auditing Kullanmalıyım?

- 📅 `createdDate`, `lastModifiedDate` alanlarını otomatik takip edin
- 👤 `createdBy`, `modifiedBy` bilgilerini kaydedin
- 🧼 Alanları manuel ayarlamadan kaçınarak temiz kod yazın

---

## 📋 Gereksinimler

Başlamadan önce aşağıdakileri hazırlayın:

- Java 17+
- Spring Data JPA içeren Spring Boot 3.x projesi
- Yapılandırılmış bir veritabanı bağlantısı (H2, PostgreSQL, MySQL vb.)
- JPA entity ve repository akışı hakkında temel bilgi

---

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Projenize aşağıdaki bağımlılıkları ekleyin:

Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-data-jpa</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
dependencies {
  implementation 'org.springframework.boot:spring-boot-starter-data-jpa'
}
```

---

## 🛠️ Adım 2: JPA Auditing Özelliğini Etkinleştirme

Ana sınıfınıza veya yapılandırma sınıfınıza `@EnableJpaAuditing` ekleyin.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="DemoApplication.java"
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.data.jpa.repository.config.EnableJpaAuditing;

@SpringBootApplication
@EnableJpaAuditing(auditorAwareRef = "auditorProvider")
public class DemoApplication {
  public static void main(String[] args) {
    SpringApplication.run(DemoApplication.class, args);
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="DemoApplication.kt"
import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.data.jpa.repository.config.EnableJpaAuditing

@SpringBootApplication
@EnableJpaAuditing(auditorAwareRef = "auditorProvider")
class DemoApplication

fun main(args: Array<String>) {
    runApplication<DemoApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 3: AuditorAware Bean'i Oluşturun

Bu bean, auditing altyapısına kaydedilecek kimliği bildirir.

:::warning
Aşağıdaki sabit ad yerel gösterim içindir; geçerli kullanıcıyı okumaz veya doğrulamaz. Gerçek uygulamada doğrulanmış kullanıcı veya açık sistem kimliği gerekir; bkz. [Spring Data auditing rehberi](https://docs.spring.io/spring-data/jpa/reference/auditing.html).
:::

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="AuditingConfig.java"
import java.util.Optional;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.domain.AuditorAware;

@Configuration
public class AuditingConfig {

  @Bean
  public AuditorAware<String> auditorProvider() {
    return () -> Optional.of("Şuayb");
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="AuditingConfig.kt"
import java.util.Optional
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.data.domain.AuditorAware

@Configuration
class AuditingConfig {

  @Bean
  fun auditorProvider(): AuditorAware<String> = AuditorAware { Optional.of("Şuayb") }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Adım 4: Entity Sınıfına Anotasyonları Ekle

Aşağıdaki entity parçalarında import'lar ve Java getter/setter metotları gösterilmemiştir; bunları projenize ekleyin. Kotlin JPA entity'leri uygun no-arg ve all-open derleyici eklentileri veya eşdeğer açık yapılandırma gerektirir. `@CreatedDate` ve `@LastModifiedDate` gibi anotasyonları kullanın.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="Article.java"
@Entity
@EntityListeners(AuditingEntityListener.class)
public class Article {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  private String title;

  @CreatedDate
  private LocalDateTime createdDate;

  @LastModifiedDate
  private LocalDateTime lastModifiedDate;

  @CreatedBy
  private String createdBy;

  @LastModifiedBy
  private String lastModifiedBy;

  // getter & setter
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="Article.kt"
@Entity
@EntityListeners(AuditingEntityListener::class)
data class Article(
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  val id: Long? = null,

  var title: String? = null,

  @CreatedDate
  var createdDate: LocalDateTime? = null,

  @LastModifiedDate
  var lastModifiedDate: LocalDateTime? = null,

  @CreatedBy
  var createdBy: String? = null,

  @LastModifiedBy
  var lastModifiedBy: String? = null
)
```

</TabItem>

</Tabs>

---

## ▶️ Uygulamayı Çalıştırma

Artık bir entityi `JpaRepository` ile kaydettiğinizde, denetim alanları otomatik olarak doldurulacaktır.

---

## 🧪 Test Etme

Bu test parçaları `ArticleRepository extends JpaRepository<Article, Long>`, JUnit ve Spring test bağımlılıkları, gömülü test veritabanı ve gerekli import'ları varsayar. Yalnızca eklemeyi kapsar; güncelleme ve flush testi ekleyin, gerçek auditor sağlayıcınızı ayrıca sınayın.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ArticleRepositoryTest.java"
@SpringBootTest
@AutoConfigureTestDatabase
@Transactional
class ArticleRepositoryTest {

  @Autowired
  private ArticleRepository articleRepository;

  @Test
  void testAuditFieldsAreSet() {
    Article article = new Article();
    article.setTitle("Test Başlığı");

    Article saved = articleRepository.save(article);

    assertNotNull(saved.getCreatedDate());
    assertNotNull(saved.getLastModifiedDate());
    assertEquals("Şuayb", saved.getCreatedBy());
    assertEquals("Şuayb", saved.getLastModifiedBy());
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ArticleRepositoryTest.kt"
@SpringBootTest
@AutoConfigureTestDatabase
@Transactional
class ArticleRepositoryTest {

  @Autowired
  lateinit var articleRepository: ArticleRepository

  @Test
  fun `denetim alanları ayarlanmalı`() {
    val article = Article().apply {
      title = "Test Başlığı"
    }

    val saved = articleRepository.save(article)

    assertNotNull(saved.createdDate)
    assertNotNull(saved.lastModifiedDate)
    assertEquals("Şuayb", saved.createdBy)
    assertEquals("Şuayb", saved.lastModifiedBy)
  }
}
```

</TabItem>

</Tabs>

---

## 🏁 Sonuç

JPA auditing, entity'nin oluşturulma ve değiştirilme bilgilerini kaydediyor; yapılandırılan `AuditorAware` bean'i ise işlemi yapan kullanıcıyı sağlıyor. Bu alanları görmek için bir entity oluşturup güncelleyin.
