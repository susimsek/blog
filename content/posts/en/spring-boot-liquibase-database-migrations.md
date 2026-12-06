---
title: 'Database Migrations with Spring Boot and Liquibase'
publishedDate: '2026-11-04'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Manage a versioned database schema with Liquibase, run migrations at Spring Boot startup, and verify repeat runs with an isolated integration test.'
thumbnail: '/images/spring-boot-liquibase-database-migrations-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'database'
    name: 'Database'
    color: 'cyan'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

When an application changes, its database schema often needs to change with it. Applying SQL by hand makes it difficult to know which environment received which change. Liquibase records migrations alongside the code and tracks which ones have already run.

## 🌟 What We Will Build

We will create a small Spring Boot application that initializes a file-backed H2 database, creates a `customer` table, and adds a `status` column in a second change set. An integration test checks the schema, the default value, and a second migration run. H2 keeps the example self-contained; it does not prove that the same migrations work on your production database.

Liquibase identifies a change set by its `id`, `author`, and changelog file path. It stores execution history and checksums in `DATABASECHANGELOG`, and uses `DATABASECHANGELOGLOCK` to coordinate concurrent Liquibase runs. Once a change set has reached a shared environment, treat it and its path as immutable: append a new change set instead of editing the old one. A checksum failure is a signal to investigate, not a reason to clear checksums blindly.

Spring Boot runs Liquibase on startup and before tests when configured with the starter. Its default changelog location is `db/changelog/db.changelog-master.yaml`; the example sets it explicitly. See the [Spring Boot database initialization guide](https://docs.spring.io/spring-boot/how-to/data-initialization.html) and [Liquibase changelog documentation](https://docs.liquibase.com/concepts/changelogs/home.html).

## 📋 Prerequisites

- JDK 17 or later and Maven 3.6.3 or later. This example uses Spring Boot 4.1.1 and its managed dependency versions.
- An empty working directory and network access for Maven dependencies. Run commands from that directory.
- Basic Java, SQL, and Maven knowledge. No separate database server is needed.

## 🛠️ Step 1: Create the Maven Project

Create `pom.xml` in the project root. The JDBC starter supplies a connection pool and `JdbcTemplate`; the Liquibase starter runs the changelog; H2 is the local database. No JPA schema generation or `schema.sql` is used.

```xml filename="pom.xml"
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.1.1</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>liquibase-demo</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-jdbc</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-liquibase</artifactId>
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
  <build>
    <plugins>
      <plugin>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-maven-plugin</artifactId>
      </plugin>
    </plugins>
  </build>
</project>
```

Create `src/main/java/com/example/migrations/MigrationApplication.java`:

```java filename="MigrationApplication.java"
package com.example.migrations;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class MigrationApplication {
    public static void main(String[] args) {
        SpringApplication.run(MigrationApplication.class, args);
    }
}
```

## 🛠️ Step 2: Configure the Local Database

Create `src/main/resources/application.yaml`:

```yaml filename="application.yaml"
spring:
  datasource:
    url: jdbc:h2:file:./data/catalog
    username: sa
    password: ''
  liquibase:
    change-log: classpath:db/changelog/db.changelog-master.yaml
```

This local-only database persists under `data/` relative to the process working directory. The `sa` account with an empty password is for this isolated demonstration only. Do not expose it or use these credentials in a shared environment. For a real database, use its JDBC driver and URL, inject credentials from a secret manager, restrict network access, and grant the migration identity only the permissions it needs. A separate migration job or Liquibase datasource can keep DDL privileges away from the application's runtime identity.

## 🛠️ Step 3: Define Versioned Changes

Create `src/main/resources/db/changelog/db.changelog-master.yaml`:

```yaml filename="db.changelog-master.yaml"
databaseChangeLog:
  - changeSet:
      id: '001-create-customer'
      author: example
      changes:
        - createTable:
            tableName: customer
            columns:
              - column:
                  name: id
                  type: bigint
                  constraints:
                    primaryKey: true
                    nullable: false
              - column:
                  name: email
                  type: varchar(255)
                  constraints:
                    nullable: false
                    unique: true
  - changeSet:
      id: '002-add-status'
      author: example
      changes:
        - addColumn:
            tableName: customer
            columns:
              - column:
                  name: status
                  type: varchar(20)
                  defaultValue: ACTIVE
                  constraints:
                    nullable: false
```

The second change adds a non-null column with a database default. In this demo, inserts that omit `status` receive `ACTIVE`. On an existing production table, verify how the target database handles existing rows, defaults, locks, and long-running DDL before deployment; a staged nullable column, backfill, and later constraint may be safer. Do not assume H2's behavior matches another database.

For a growing project, split changes into files and include them in a stable order from the master changelog. Keep existing paths stable, review generated SQL against the actual database, and test upgrades from a copy of the previous schema as well as fresh installs. Liquibase supports [preconditions](https://docs.liquibase.com/concepts/changelogs/preconditions.html) for explicit assumptions; do not silently mark an unexpected schema as migrated.

## ▶️ Step 4: Apply and Repeat

Run the application twice, allowing each invocation to exit:

```bash
mvn spring-boot:run
mvn spring-boot:run
```

On the first run, Liquibase applies both change sets and records them in `DATABASECHANGELOG`. On the second, it finds both entries and applies no new change sets. This is a non-web application, so it exits after startup. A failed migration should fail startup; inspect the error and database state before retrying, especially on databases whose DDL is not fully transactional.

## 🧪 Step 5: Test the Schema and Repeat Run

Create `src/test/java/com/example/migrations/MigrationApplicationTest.java`. The test uses an in-memory H2 database, not the file database from Step 4. It starts Spring, checks both history rows, inserts a customer without a status, and runs Liquibase again against the same database.

```java filename="MigrationApplicationTest.java"
package com.example.migrations;

import static org.assertj.core.api.Assertions.assertThat;

import liquibase.integration.spring.SpringLiquibase;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:migrationtest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa",
    "spring.datasource.password="
})
class MigrationApplicationTest {
    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SpringLiquibase liquibase;

    @Test
    void appliesChangesAndDoesNotReapplyThem() throws Exception {
        assertThat(jdbc.queryForObject(
            "select count(*) from DATABASECHANGELOG", Integer.class)).isEqualTo(2);

        jdbc.update("insert into customer (id, email) values (?, ?)", 1L, "ada@example.test");
        assertThat(jdbc.queryForObject(
            "select status from customer where id = ?", String.class, 1L)).isEqualTo("ACTIVE");

        liquibase.afterPropertiesSet();

        assertThat(jdbc.queryForObject(
            "select count(*) from DATABASECHANGELOG", Integer.class)).isEqualTo(2);
        assertThat(jdbc.queryForObject(
            "select count(*) from customer", Integer.class)).isEqualTo(1);
    }
}
```

Run the test:

```bash
mvn test
```

Maven should report one passing test. It verifies a fresh H2 schema and a no-op repeat, not an upgrade containing pre-existing customer rows or a production database's locking and SQL behavior. Add an upgrade test and a test against the actual database engine in CI before relying on a migration.

## 🛠️ Step 6: Plan Deployment and Recovery

Use one schema-management mechanism: do not combine these migrations with Hibernate automatic schema changes or competing `schema.sql` initialization. For rolling releases, make changes compatible with both old and new application versions, and remove old columns only after all consumers have moved. Consider a dedicated migration job when several application instances start together; Liquibase's lock coordinates Liquibase processes but does not eliminate application compatibility or DDL lock risks.

Review rollback SQL and data-loss consequences before deployment. Some Liquibase change types support generated rollback, but not all do; a rollback that drops a column or table cannot restore its lost data. Test a recovery procedure and backups on the target database. Prefer a forward corrective migration when reverting schema would destroy data. Use [Liquibase rollback guidance](https://docs.liquibase.com/commands/rollback/rollback.html) for your exact version and deployment process.

To remove the local example, stop all processes using its database, then delete only the demo project's `data/` directory and Maven's `target/` directory. This permanently removes the demo database and its history; never apply this cleanup to a shared or production database.

---

## 🏁 Conclusion

The application now applies two tracked schema changes and verifies that a repeat run leaves them alone. Before using the pattern in production, test the upgrade and recovery path on the actual database engine with realistic data and permissions.
