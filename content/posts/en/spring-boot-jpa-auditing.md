---
title: 'Spring Boot JPA Auditing'
publishedDate: '2026-06-13'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-13'
summary: 'Learn how to automatically capture created/modified timestamps and users with JPA Auditing in Spring Boot applications.'
thumbnail: '/images/spring-boot-jpa-auditing-thumbnail.webp'
readingTime: '1 min read'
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

JPA Auditing in Spring Boot can populate the creator, last modifier, and their timestamps on an entity. These fields describe its current state; they are not an immutable audit log or a history of every change.

---

## 🌟 Why Use JPA Auditing?

- 📅 Auto track `createdDate`, `lastModifiedDate`
- 👤 Record `createdBy`, `modifiedBy`
- 🧼 Cleaner code by avoiding manual field setting

---

## 📋 Prerequisites

Before you start, prepare the following:

- Java 17+
- Spring Boot 3.x project with Spring Data JPA
- A configured datasource (H2, PostgreSQL, MySQL, etc.)
- Basic familiarity with JPA entities and repository flow

---

## 🛠️ Step 1: Add Dependencies

Make sure you have the following dependencies in your project:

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

## 🛠️ Step 2: Enable JPA Auditing

Add `@EnableJpaAuditing` to your main class or a configuration class.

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

## 🛠️ Step 3: Create AuditorAware Bean

This bean tells the auditing infrastructure which auditor to record.

:::warning
The fixed name below is for a local demonstration; it does not read or authenticate the current user. A real application needs an authenticated principal or explicit system identity; see the [Spring Data auditing reference](https://docs.spring.io/spring-data/jpa/reference/auditing.html).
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

## 🛠️ Step 4: Annotate Your Entity

The entity excerpts omit imports and Java getters and setters; add those in your project. Kotlin JPA entities also need appropriate no-arg and all-open compiler plugins or equivalent explicit configuration. Use auditing annotations like `@CreatedDate` and `@LastModifiedDate`.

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

  // getters & setters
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

## ▶️ Running the Application

Now when you save an entity using `JpaRepository`, auditing fields will be populated automatically.

---

## 🧪 Testing

The test excerpts assume an `ArticleRepository extends JpaRepository<Article, Long>`, JUnit and Spring test dependencies, an embedded test database, and the necessary imports. They cover insertion only; add an update-and-flush test and test your actual auditor provider separately.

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
    article.setTitle("Test Title");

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
  fun `should set audit fields`() {
    val article = Article().apply {
      title = "Test Title"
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

## 🏁 Conclusion

JPA auditing records creation and modification details; the configured `AuditorAware` bean supplies the auditor. Create and update an entity to inspect those fields.
