---
title: 'Dynamic Filtering with Spring Data JPA'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Build and test a paginated product search with Spring Data JPA Specifications, optional filters, input validation, and literal text matching.'
thumbnail: '/images/spring-data-jpa-dynamic-filtering-thumbnail.webp'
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

## 🌟 Dynamic queries without a method for every combination

A product search may filter by name, status, minimum price, or maximum price independently. Defining a repository method for every combination quickly becomes awkward. A Spring Data JPA `Specification` builds a JPA Criteria predicate that can be combined with other predicates and executed by a `JpaSpecificationExecutor`.

This tutorial builds a small HTTP API with optional AND-combined filters, bounded pagination, literal substring matching, and integration tests. It uses H2 in memory so that it can run without a separate database. The sample is deliberately unauthenticated and is not a production authorization design.

## 📋 Prerequisites

- JDK 17 or later and Maven 3.6.3 or later.
- A terminal with `curl`. All commands below run from a new, empty project directory.
- Spring Boot 3.5.7, pinned in the POM for reproducibility. Spring Boot manages the compatible Spring Data JPA and Hibernate versions.

## 🛠️ Step 1: Create the project

Create `pom.xml` at the project root:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.7</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>product-search</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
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
  <build><plugins><plugin>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-maven-plugin</artifactId>
  </plugin></plugins></build>
</project>
```

Create `src/main/resources/application.properties`. The database and sample data disappear when the process stops; `create-drop` is only appropriate for this disposable example.

```properties filename="application.properties"
spring.datasource.url=jdbc:h2:mem:products
spring.jpa.hibernate.ddl-auto=create-drop
spring.jpa.open-in-view=false
```

## 🛠️ Step 2: Implement the search

Create `src/main/java/com/example/demo/ProductSearchApplication.java`. For a compact example the entity, repository, specifications, controller, and response records share one source file; a larger application should separate them. Attribute names are fixed in code, not supplied by clients.

```java filename="ProductSearchApplication.java"
package com.example.demo;

import java.math.BigDecimal;
import java.util.Locale;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@SpringBootApplication
public class ProductSearchApplication {
    public static void main(String[] args) {
        SpringApplication.run(ProductSearchApplication.class, args);
    }

    @Bean
    CommandLineRunner seed(ProductRepository products) {
        return args -> products.saveAll(java.util.List.of(
            new Product("Java Handbook", Status.ACTIVE, new BigDecimal("29.90")),
            new Product("Java Pocket Guide", Status.INACTIVE, new BigDecimal("15.00")),
            new Product("100% Cotton Bag", Status.ACTIVE, new BigDecimal("10.00"))
        ));
    }
}

enum Status { ACTIVE, INACTIVE }

@Entity
@Table(name = "products")
class Product {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false)
    private String name;
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private Status status;
    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal price;

    protected Product() {}
    Product(String name, Status status, BigDecimal price) {
        this.name = name;
        this.status = status;
        this.price = price;
    }
    Long getId() { return id; }
    String getName() { return name; }
    Status getStatus() { return status; }
    BigDecimal getPrice() { return price; }
}

interface ProductRepository extends JpaRepository<Product, Long>,
        JpaSpecificationExecutor<Product> {}

final class ProductSpecifications {
    private ProductSpecifications() {}

    static Specification<Product> nameContains(String name) {
        String literal = name.toLowerCase(Locale.ROOT)
            .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        return (root, query, cb) ->
            cb.like(cb.lower(root.get("name")), "%" + literal + "%", '\\');
    }

    static Specification<Product> hasStatus(Status status) {
        return (root, query, cb) -> cb.equal(root.get("status"), status);
    }

    static Specification<Product> priceAtLeast(BigDecimal price) {
        return (root, query, cb) -> cb.greaterThanOrEqualTo(root.get("price"), price);
    }

    static Specification<Product> priceAtMost(BigDecimal price) {
        return (root, query, cb) -> cb.lessThanOrEqualTo(root.get("price"), price);
    }
}

record ProductView(Long id, String name, Status status, BigDecimal price) {
    static ProductView from(Product product) {
        return new ProductView(product.getId(), product.getName(),
            product.getStatus(), product.getPrice());
    }
}

record ProductPage(java.util.List<ProductView> items, int page, int size,
                   long totalElements, int totalPages) {}

@RestController
class ProductController {
    private final ProductRepository products;
    ProductController(ProductRepository products) { this.products = products; }

    @GetMapping("/products")
    ProductPage search(@RequestParam(required = false) String name,
                       @RequestParam(required = false) Status status,
                       @RequestParam(required = false) BigDecimal minPrice,
                       @RequestParam(required = false) BigDecimal maxPrice,
                       @RequestParam(defaultValue = "0") int page,
                       @RequestParam(defaultValue = "20") int size) {
        if (page < 0 || page > 10_000 || size < 1 || size > 100 ||
            (name != null && name.length() > 100) ||
            (minPrice != null && minPrice.signum() < 0) ||
            (maxPrice != null && maxPrice.signum() < 0) ||
            (minPrice != null && maxPrice != null && minPrice.compareTo(maxPrice) > 0)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid filters or page");
        }

        Specification<Product> spec = (root, query, cb) -> cb.conjunction();
        if (name != null && !name.isBlank()) {
            spec = spec.and(ProductSpecifications.nameContains(name.trim()));
        }
        if (status != null) spec = spec.and(ProductSpecifications.hasStatus(status));
        if (minPrice != null) spec = spec.and(ProductSpecifications.priceAtLeast(minPrice));
        if (maxPrice != null) spec = spec.and(ProductSpecifications.priceAtMost(maxPrice));

        Page<ProductView> result = products.findAll(spec,
            PageRequest.of(page, size, Sort.by("id"))).map(ProductView::from);
        return new ProductPage(result.getContent(), result.getNumber(), result.getSize(),
            result.getTotalElements(), result.getTotalPages());
    }
}
```

An empty or whitespace-only `name` adds no predicate. Price bounds are inclusive; enum values are case-sensitive (`ACTIVE` or `INACTIVE`). `%`, `_`, and the escape character are escaped so they remain literal search characters rather than SQL LIKE wildcards. The database controls the exact behavior of case conversion and collation for non-ASCII text. Sorting by the unique ID makes page order deterministic for a fixed dataset, but concurrent inserts or deletes can still shift offset-based pages. A `Page` can require a separate count query.

## 🧪 Step 3: Test the actual HTTP and database path

Create `src/test/java/com/example/demo/ProductSearchApplicationTests.java`:

```java filename="ProductSearchApplicationTests.java"
package com.example.demo;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class ProductSearchApplicationTests {
    @Autowired MockMvc mvc;

    @Test void combinesFiltersAndIncludesBounds() throws Exception {
        mvc.perform(get("/products").param("name", "JAVA").param("status", "ACTIVE")
                .param("minPrice", "29.90").param("maxPrice", "29.90"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(1))
            .andExpect(jsonPath("$.items[0].name").value("Java Handbook"));
    }

    @Test void treatsWildcardsAsLiterals() throws Exception {
        mvc.perform(get("/products").param("name", "%"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.totalElements").value(1))
            .andExpect(jsonPath("$.items[0].name").value("100% Cotton Bag"));
    }

    @Test void paginatesAndAllowsNoMatches() throws Exception {
        mvc.perform(get("/products").param("page", "1").param("size", "1"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(3))
            .andExpect(jsonPath("$.items[0].name").value("Java Pocket Guide"));
        mvc.perform(get("/products").param("name", "missing"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
    }

    @Test void rejectsInvalidInputs() throws Exception {
        mvc.perform(get("/products").param("minPrice", "30").param("maxPrice", "10"))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/products").param("size", "101"))
            .andExpect(status().isBadRequest());
        mvc.perform(get("/products").param("status", "unknown"))
            .andExpect(status().isBadRequest());
    }
}
```

Run the tests:

```bash
mvn test
```

## ▶️ Step 4: Run and query

Start the application, then use another terminal:

```bash
mvn spring-boot:run
```

```bash
curl -G 'http://localhost:8080/products' \
  --data-urlencode 'name=java' --data-urlencode 'status=ACTIVE' \
  --data-urlencode 'minPrice=20' --data-urlencode 'size=10'
```

The response has one item, `Java Handbook`, with `totalElements: 1`. Try `--data-urlencode 'name=%'` for literal wildcard matching, or request `minPrice=30` and `maxPrice=10` to get HTTP 400. Invalid number and enum conversions also return 400. Stop the process with Ctrl+C; the in-memory database is discarded. Remove the project directory when finished.

## 🌟 Security and operational boundaries

Specifications are not authorization: add authentication and a mandatory tenant/ownership predicate derived from the authenticated principal before exposing real data. Never accept arbitrary entity paths, sort fields, or raw query fragments from a client. This example restricts its filters and sort in code, caps page size and depth, and validates ranges; production APIs also need appropriate request limits, observability, error handling, and deployment-specific database credentials. Avoid logging sensitive search values.

For real datasets, inspect generated SQL and query plans on the target database. Leading-wildcard and `lower(...)` searches may not use an ordinary index; count queries and large offsets can also be expensive. Select indexes or a search strategy based on measured workload and database behavior, not assumed benchmarks. For compiler-checked attribute names, consider the JPA static metamodel instead of string paths.

### References

- [Spring Data JPA Specifications](https://docs.spring.io/spring-data/jpa/reference/jpa/specifications.html)
- [Spring Boot Maven plugin](https://docs.spring.io/spring-boot/maven-plugin/)
- [Spring Data JPA paging and sorting](https://docs.spring.io/spring-data/jpa/reference/repositories/query-methods-details.html)

---

## 🏁 Conclusion

You built and tested a bounded product search that composes optional JPA predicates. Before applying it to real data, enforce authorization and evaluate its query plans on the database you actually deploy.
