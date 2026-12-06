---
title: 'Fixing N+1 Queries with Spring Data JPA'
publishedDate: '2026-11-01'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Reproduce N+1 queries with Hibernate, then compare JOIN FETCH and EntityGraph using a complete Spring Data JPA test.'
thumbnail: '/images/spring-data-jpa-n-plus-one-thumbnail.webp'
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

A repository call can look harmless while accessing its results causes a query per row. This is the N+1 problem: one query loads N parent entities and subsequent queries load their associations. We will reproduce it and compare two ways to fetch the data needed by one operation.

## 🌟 Choose a Fetch Plan for the Operation

Lazy loading is useful when an association is not always needed; it is not itself a bug. The problem appears when a loop initializes that association separately for each parent. For three orders with distinct, initially uninitialized collections, this example executes one order query and three collection queries. Other relationships, caches, batching and providers can change the count.

`JOIN FETCH` expresses the fetch in JPQL. A Spring Data `@EntityGraph` declares the attributes a repository method needs. Both affect loading, not authorization or the fields returned by an API. We will measure SQL statements rather than assume either technique always produces a particular SQL shape.

## 📋 Prerequisites

- JDK 17 to 25 and Maven 3.6.3 or later. The example pins Spring Boot 3.5.16 and Java 17 bytecode; it uses Hibernate and an in-memory H2 database managed by Spring Boot.
- Familiarity with Java, Maven, and basic entity relationships. Run this in a new, empty directory; no external database or application server is required.

## 🛠️ Step 1: Create the Project

Create `pom.xml` in the project root. The test dependency supplies JUnit and Spring's JPA test support; H2 is test-only. This is a test-driven demonstration, not a web application.

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.16</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>n-plus-one</artifactId>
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
      <scope>test</scope>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
    </dependency>
  </dependencies>
</project>
```

Put the following class in `src/main/java/com/example/nplusone/NPlusOneApplication.java`. It gives the test slice a Spring Boot configuration.

```java filename="NPlusOneApplication.java"
package com.example.nplusone;

import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class NPlusOneApplication {}
```

## 🛠️ Step 2: Map Orders and Lines

Create the following two files in `src/main/java/com/example/nplusone/`. The line owns the foreign key; the helper updates both sides. Cascade is limited to this example's private order lines.

```java filename="PurchaseOrder.java"
package com.example.nplusone;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "purchase_orders")
public class PurchaseOrder {
    @Id
    @GeneratedValue
    private Long id;

    @OneToMany(mappedBy = "order", fetch = FetchType.LAZY, cascade = CascadeType.PERSIST)
    private List<OrderLine> lines = new ArrayList<>();

    protected PurchaseOrder() {}

    public void addLine(String product) {
        lines.add(new OrderLine(this, product));
    }

    public List<OrderLine> getLines() {
        return List.copyOf(lines);
    }
}
```

```java filename="OrderLine.java"
package com.example.nplusone;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

@Entity
@Table(name = "order_lines")
public class OrderLine {
    @Id
    @GeneratedValue
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "order_id", nullable = false)
    private PurchaseOrder order;

    @Column(nullable = false)
    private String product;

    protected OrderLine() {}

    OrderLine(PurchaseOrder order, String product) {
        this.order = order;
        this.product = product;
    }
}
```

`List.copyOf` initializes the lazy collection when called. Access it within a transaction while the persistence context is open; accessing an uninitialized association after it closes can raise `LazyInitializationException`. Map to a DTO inside the transaction if data must leave that boundary. Making everything eager or relying on Open Session in View does not replace an explicit fetch plan and may conceal extra queries. JPA treats lazy loading for to-one associations as a hint, and eager associations can also produce secondary selects.

## 🛠️ Step 3: Define Three Repository Methods

Create `src/main/java/com/example/nplusone/PurchaseOrderRepository.java`:

```java filename="PurchaseOrderRepository.java"
package com.example.nplusone;

import java.util.List;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface PurchaseOrderRepository extends JpaRepository<PurchaseOrder, Long> {
    @Query("select o from PurchaseOrder o order by o.id")
    List<PurchaseOrder> findBaseline();

    @Query("select o from PurchaseOrder o left join fetch o.lines order by o.id")
    List<PurchaseOrder> findWithJoinFetch();

    @EntityGraph(attributePaths = "lines")
    List<PurchaseOrder> findAllByOrderByIdAsc();
}
```

The left fetch join retains orders without lines; an inner fetch join would exclude them. A collection join repeats parent columns in SQL for each matching line. Hibernate 6 removes duplicate root entities caused by fetch joins in memory, but the database still transfers the joined rows. This example does not need `distinct` to deduplicate roots on Hibernate 6.

Spring Data's ad-hoc graph defaults to `FETCH`: listed attributes are treated as eager and unlisted attributes as lazy under fetch-graph semantics, subject to the provider's permitted extra fetching. `LOAD` instead retains mapping defaults for unlisted attributes. A graph specifies what to load, not a portable guarantee of one SQL join or one statement; inspect the SQL for your provider and query. See the [Spring Data JPA entity graph documentation](https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html#jpa.entity-graph) and [Hibernate fetching guide](https://docs.jboss.org/hibernate/orm/6.6/userguide/html_single/Hibernate_User_Guide.html#fetching).

## 🧪 Step 4: Measure the Queries

Create `src/test/java/com/example/nplusone/FetchPlanTest.java`. The test inserts three orders: one with two lines, one with one line, and one empty. It flushes and clears the persistence context before resetting Hibernate's statistics, so inserts and already-managed entities do not hide the reads.

```java filename="FetchPlanTest.java"
package com.example.nplusone;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import java.util.List;
import java.util.function.Supplier;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;

@DataJpaTest(properties = {
    "spring.jpa.properties.hibernate.generate_statistics=true",
    "spring.jpa.properties.hibernate.cache.use_second_level_cache=false",
    "spring.jpa.properties.hibernate.default_batch_fetch_size=1"
})
class FetchPlanTest {
    @Autowired EntityManager entityManager;
    @Autowired EntityManagerFactory entityManagerFactory;
    @Autowired PurchaseOrderRepository orders;

    @BeforeEach
    void seed() {
        PurchaseOrder first = new PurchaseOrder();
        first.addLine("Book");
        first.addLine("Pen");
        PurchaseOrder second = new PurchaseOrder();
        second.addLine("Paper");
        entityManager.persist(first);
        entityManager.persist(second);
        entityManager.persist(new PurchaseOrder());
        entityManager.flush();
        entityManager.clear();
    }

    @Test
    void baselineLoadsEachCollectionSeparately() {
        assertFetch(orders::findBaseline, 4);
    }

    @Test
    void joinFetchLoadsTheRequiredCollections() {
        assertFetch(orders::findWithJoinFetch, 1);
    }

    @Test
    void entityGraphLoadsTheRequiredCollections() {
        assertFetch(orders::findAllByOrderByIdAsc, 1);
    }

    private void assertFetch(Supplier<List<PurchaseOrder>> query, long expectedStatements) {
        Statistics statistics = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        statistics.clear();
        List<PurchaseOrder> result = query.get();
        assertThat(result).hasSize(3);
        assertThat(result.stream().mapToInt(order -> order.getLines().size()).sum()).isEqualTo(3);
        assertThat(result.stream().filter(order -> order.getLines().isEmpty()).count()).isEqualTo(1);
        assertThat(statistics.getPrepareStatementCount()).isEqualTo(expectedStatements);
    }
}
```

Run from the project root:

```bash
mvn test
```

Expect three passing tests. With this pinned Hibernate/H2 setup, the baseline prepares four statements, while each fetch strategy prepares one. SQL logging from `@DataJpaTest` shows the root select and repeated line selects in the baseline. `Statistics` is Hibernate-specific and shared by the session factory, so keep this count test isolated from concurrent database activity. The test transaction rolls back after each test; the H2 database is in memory. Delete the example directory when finished.

## 🛠️ Step 5: Handle Pagination and Larger Graphs

Avoid offset pagination over a fetched collection: joined rows are not parent rows, and Hibernate may load all matching rows and paginate in memory. Enable `hibernate.query.fail_on_pagination_over_collection_fetch=true` to fail instead of silently accepting that behavior. A collection entity graph can have the same risk when implemented as a join; inspect generated SQL and warnings.

For a page of parents with complete children, first page stable, uniquely ordered parent IDs; then fetch those parents and their children by ID in a second query. Restore the original ID order in application code because `IN` does not guarantee it, handle an empty ID page without issuing the second query, and use an appropriate transaction/isolation level if concurrent changes matter. A `Page` may also require a separate count query. For large collections, consider a child query, DTO projection, or Hibernate batch/subselect fetching instead; validate database parameter limits and query plans. Joining multiple collections can multiply rows and multiple bags can trigger `MultipleBagFetchException`.

Log SQL and measure representative workloads before and after changing the fetch plan. Do not log sensitive bind values or enable detailed Hibernate statistics indiscriminately in production. One query is not automatically faster if it transfers far more rows or columns.

---

## 🏁 Conclusion

The test exposes an N+1 collection load and verifies two fetch plans against the same data, including an empty order. Use the plan that matches the operation, then check SQL, row volume, pagination and transaction boundaries on the actual database.
