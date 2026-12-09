---
title: 'Soft Delete with Spring Data JPA'
publishedDate: '2026-12-03'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Use Hibernate soft deletion with Spring Data JPA, verify retained rows, and restore a record with an explicit database update.'
thumbnail: '/images/spring-data-jpa-soft-delete-thumbnail.webp'
topics:
  - id: spring-boot
    name: Spring Boot
    color: green
  - id: spring-data
    name: Spring Data
    color: yellow
  - id: jpa
    name: JPA
    color: blue
  - id: java
    name: Java
    color: red
---

Deleting a record does not always mean erasing it immediately. A soft delete hides a row from ordinary application reads while keeping it in the database for a defined retention period.

## 🌟 What You Will Build

Build a small Spring Data repository using Hibernate's `@SoftDelete`, then test deletion, a missing-record error, and an explicit restore. This Hibernate-specific annotation is not portable JPA; its behavior should be verified when upgrading Hibernate.

## 📋 Prerequisites

- JDK 17 or 21 and Maven 3.6.3 or later.
- An empty local directory, network access for Maven dependencies, and familiarity with Java and SQL.
- Spring Boot `3.4.5` manages the dependency versions below, including Spring Data JPA `3.4.5`, Hibernate ORM `6.6.13.Final`, and H2 `2.3.232`. H2 runs in memory; no external database or credentials are needed.

## 🛠️ Step 1: Create the Project

Create `pom.xml` at the project root:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.4.5</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>soft-delete-demo</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-data-jpa</artifactId>
    </dependency>
    <dependency>
      <groupId>com.h2database</groupId>
      <artifactId>h2</artifactId>
      <scope>runtime</scope>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
    </dependency>
  </dependencies>
</project>
```

Create `src/main/java/com/example/softdelete/DemoApplication.java`:

```java filename="DemoApplication.java"
package com.example.softdelete;

import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class DemoApplication {
}
```

The class supplies configuration for the repository test; this example has no HTTP server or public API.

## 🛠️ Step 2: Map the Entity and Repository

Create `src/main/java/com/example/softdelete/Note.java`:

```java filename="Note.java"
package com.example.softdelete;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.SoftDelete;

@Entity
@Table(name = "notes")
@SoftDelete
public class Note {
  @Id
  @GeneratedValue
  private Long id;

  private String title;

  protected Note() {}

  public Note(String title) {
    this.title = title;
  }

  public Long getId() {
    return id;
  }
}
```

Create `src/main/java/com/example/softdelete/NoteRepository.java`:

```java filename="NoteRepository.java"
package com.example.softdelete;

import org.springframework.data.jpa.repository.JpaRepository;

public interface NoteRepository extends JpaRepository<Note, Long> {
}
```

With the default `DELETED` strategy, Hibernate manages a Boolean `deleted` indicator: `false` means visible, `true` means deleted. Removing a managed entity updates that indicator; ordinary Hibernate entity queries exclude deleted rows. The indicator is not a mapped Java field here. See the [Hibernate 6.6 soft-delete guide](https://docs.hibernate.org/orm/6.6/userguide/html_single/Hibernate_User_Guide.html#soft-delete).

## 🧪 Step 3: Test Delete, Missing Record, and Restore

Create `src/test/java/com/example/softdelete/NoteRepositoryTest.java`:

```java filename="NoteRepositoryTest.java"
package com.example.softdelete;

import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DataJpaTest
class NoteRepositoryTest {
  @Autowired NoteRepository notes;
  @Autowired EntityManager entityManager;
  @Autowired JdbcTemplate jdbc;

  @Test
  void deleteAndRestore() {
    Note note = notes.saveAndFlush(new Note("Keep for review"));
    Long id = note.getId();

    notes.delete(note);
    notes.flush();
    entityManager.clear();

    assertThat(notes.findById(id)).isEmpty();
    assertThat(notes.findAll()).isEmpty();
    assertThat(jdbc.queryForObject(
        "select deleted from notes where id = ?", Boolean.class, id)).isTrue();

    assertThatThrownBy(() -> notes.findById(id)
        .orElseThrow(() -> new IllegalArgumentException("Note not found")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Note not found");

    int restored = jdbc.update(
        "update notes set deleted = false where id = ? and deleted = true", id);
    assertThat(restored).isEqualTo(1);
    assertThat(jdbc.update(
        "update notes set deleted = false where id = ? and deleted = true", id))
        .isZero();
    entityManager.clear();
    assertThat(notes.findById(id)).isPresent();
  }
}
```

Run from the project root:

```bash
mvn test
```

Expected result: one passing test and `BUILD SUCCESS`. The input is one note titled `Keep for review`; after deletion, JPA reads return no note but direct SQL sees `deleted = true`. A missing or already-deleted note produces the demonstrated exception. The restore updates one row; repeating it updates zero rows. In a real service, treat zero as not found or a conflict according to its API contract. `flush()` writes pending changes and `clear()` prevents the persistence context from returning stale managed state.

## 🛠️ Step 4: Plan Operational Boundaries

:::warning
Native SQL and JDBC bypass Hibernate's visibility restriction. Soft deletion is neither access control nor encryption, an audit log, or a guarantee of legal erasure.
:::

Apply an explicit `deleted = false` predicate where needed, restrict database access, and authorize restore and permanent purge separately. The test's direct update is illustrative, not an exposed administrative endpoint.

Bulk deletes, cascades, relationships, caches, concurrency, and other database dialects need dedicated integration tests; do not assume every operation follows the single-entity path shown here. A production migration must add and backfill the indicator safely for existing rows, define retention and purge policy, and handle uniqueness conflicts before restoring a row. A unique constraint that includes deleted rows can prevent reuse; partial indexes and their syntax are database-specific. Clear or evict affected persistence contexts and caches around out-of-band updates.

The test transaction rolls back and the in-memory database disappears when the test process ends. To remove the local project, delete the directory you created after leaving it; there are no external resources to clean up.

---

## 🏁 Conclusion

You mapped a Hibernate soft-delete indicator, verified hidden and retained rows, and restored a record through an explicit update. Before using this pattern in an application, test its queries and lifecycle rules against the actual database and security model.
