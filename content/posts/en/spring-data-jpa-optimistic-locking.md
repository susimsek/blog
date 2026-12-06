---
title: 'Spring Data JPA Optimistic Locking with @Version'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Prevent lost updates with a JPA version field, reproduce a stale write in an integration test, and handle conflicts at transaction boundaries.'
thumbnail: '/images/spring-data-jpa-optimistic-locking-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'spring-data'
    name: 'Spring Data'
    color: 'yellow'
  - id: 'jpa'
    name: 'JPA'
    color: 'blue'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Two requests can read the same row and save different changes. Without a concurrency check, the later write can overwrite the earlier one. A JPA `@Version` field lets the persistence provider detect that the row changed after it was read.

## 🌟 What the Version Protects

When a versioned entity is updated, the provider checks the version it read against the database and advances it on a successful update. Conceptually, the generated SQL looks like this; the exact SQL and initial version depend on the provider:

```sql
update products set name = ?, version = ? where id = ? and version = ?;
```

If another transaction already changed the row, the old version no longer matches. The write fails instead of silently overwriting the newer data. The check also applies to versioned deletes. It protects the versioned entity, not every row or business invariant involved in an operation; constraints, isolation, or a different locking strategy may still be needed.

## 📋 Prerequisites

- JDK 17 or later and Maven 3.6.3 or later, with access to Maven Central.
- Basic Java, Spring transactions, and relational database knowledge.
- This standalone example uses Spring Boot 3.5.16, Spring Data JPA, Hibernate, and an in-memory H2 database. It has no HTTP endpoint or external database.

## 🛠️ Step 1: Create the Project

Create an empty directory and place this complete Maven configuration in `pom.xml`:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.example</groupId>
  <artifactId>optimistic-locking</artifactId>
  <version>1.0.0</version>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.16</version>
    <relativePath/>
  </parent>
  <properties>
    <java.version>17</java.version>
  </properties>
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

Add the following application class at `src/main/java/com/example/locking/LockingApplication.java`:

```java filename="LockingApplication.java"
package com.example.locking;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class LockingApplication {
    public static void main(String[] args) {
        SpringApplication.run(LockingApplication.class, args);
    }
}
```

Set the local database configuration in `src/main/resources/application.properties`:

```properties filename="application.properties"
spring.datasource.url=jdbc:h2:mem:lockingdb;DB_CLOSE_DELAY=-1
spring.datasource.username=sa
spring.datasource.password=
spring.jpa.hibernate.ddl-auto=create-drop
```

This configuration is for a disposable local demo: the database is in memory, the local H2 user has no password, and Hibernate creates and drops the schema. Do not use these settings for a shared or production database. Use access controls, secret management, and a reviewed migration for the version column there.

## 🛠️ Step 2: Add a Versioned Entity and Repository

Create `src/main/java/com/example/locking/Product.java`:

```java filename="Product.java"
package com.example.locking;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.util.Objects;

@Entity
@Table(name = "products")
public class Product {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Version
    @Column(nullable = false)
    private Long version;

    @Column(nullable = false)
    private String name;

    protected Product() {}

    public Product(String name) {
        rename(name);
    }

    public void rename(String name) {
        this.name = Objects.requireNonNull(name);
    }

    public Long getId() { return id; }
    public Long getVersion() { return version; }
    public String getName() { return name; }
}
```

Use `jakarta.persistence.Version`, not a similarly named annotation from another package. The nullable `Long` also lets Spring Data recognize a new entity before persistence. The provider owns the version: do not set or increment it in application code. A real schema migration must provide a non-null version for existing rows, coordinated with all writers.

Create `src/main/java/com/example/locking/ProductRepository.java`:

```java filename="ProductRepository.java"
package com.example.locking;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ProductRepository extends JpaRepository<Product, Long> {}
```

## 🧪 Step 3: Reproduce a Stale Update

Create `src/test/java/com/example/locking/OptimisticLockingTest.java`. Each `TransactionTemplate` call below starts and completes its own transaction. Both reads therefore produce detached snapshots, with no thread scheduling or sleeps needed.

```java filename="OptimisticLockingTest.java"
package com.example.locking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest
class OptimisticLockingTest {
    @Autowired ProductRepository products;
    @Autowired PlatformTransactionManager transactionManager;

    @Test
    void staleSnapshotCannotOverwriteCommittedChange() {
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        Long id = tx.execute(status -> products.saveAndFlush(new Product("Original")).getId());

        Product first = tx.execute(status -> products.findById(id).orElseThrow());
        Product stale = tx.execute(status -> products.findById(id).orElseThrow());
        assertThat(first.getVersion()).isEqualTo(stale.getVersion());

        first.rename("First update");
        tx.executeWithoutResult(status -> products.saveAndFlush(first));

        stale.rename("Stale update");
        assertThatThrownBy(() -> tx.executeWithoutResult(status -> products.saveAndFlush(stale)))
                .isInstanceOf(OptimisticLockingFailureException.class);

        Product stored = tx.execute(status -> products.findById(id).orElseThrow());
        assertThat(stored.getName()).isEqualTo("First update");
        assertThat(stored.getVersion()).isGreaterThan(stale.getVersion());
    }
}
```

Run from the project directory:

```bash
mvn test
```

Expected: one test passes. The first update commits, the stale save throws a Spring `OptimisticLockingFailureException`, and a fresh read still returns `First update` with a newer version. `saveAndFlush` makes pending SQL execute before that call returns, but flush is not commit. With detached entities the provider may detect the stale version during `merge`, flush, or commit; avoid depending on an exact point or exception message. Spring translates persistence exceptions at supported boundaries; code using JPA directly can instead see `jakarta.persistence.OptimisticLockException` or a transaction-level wrapper.

The in-memory database disappears when the test JVM exits. Delete the example project directory when you no longer need it.

## 🛠️ Step 4: Handle Conflicts Across Requests

In an edit form or API, send the version obtained with the original read back with the proposed changes. A service that simply reloads the latest entity and applies an old client request without comparing the submitted version can miss a conflict that happened before the reload. Compare the supplied version to the loaded one, then update inside the same transaction; the JPA version check still catches a concurrent write between that comparison and flush. Treat client input as untrusted and authorize access independently of the version value.

Catch a conflict outside the failed transaction, then return a conflict response such as HTTP 409 or 412 according to your API contract. Let the client reload and reconcile changes. Do not continue using a transaction marked for rollback. Retry only when the operation is safe to repeat: start a new transaction, reread state, re-evaluate business rules, and bound retries; avoid repeating external side effects. Blindly replaying a user's stale edit can still discard someone else's intent.

JPQL or Criteria bulk updates and native SQL bypass normal entity-level optimistic checks and can leave managed entities stale. If such a writer participates in this protocol, explicitly check the expected version and increment it atomically, inspect the affected row count, and manage the persistence context; every writer must follow the same rules. A single `@Version` field does not protect cross-row invariants or unrelated unversioned entities. Test concurrency against your production database and isolation level as well: its behavior can differ from H2.

For details see the [Jakarta Persistence specification on optimistic locking](https://jakarta.ee/specifications/persistence/3.2/jakarta-persistence-spec-3.2#optimistic-locking) and [Spring Data JPA transaction documentation](https://docs.spring.io/spring-data/jpa/reference/jpa/transactions.html).

---

## 🏁 Conclusion

The example uses a provider-managed version to reject a stale update and verifies that the committed value survives. Before applying it to an existing system, coordinate the version-column migration and conflict policy with every writer and test against the actual database.
