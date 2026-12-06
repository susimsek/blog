---
title: 'Pagination and Sorting in Spring Boot with Spring Data JPA'
publishedDate: '2026-09-14'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Build a pageable Spring Data JPA endpoint with a safe sort allowlist, bounded page sizes, stable ordering, clear response metadata, and MockMvc tests.'
thumbnail: '/images/spring-boot-pagination-sorting-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'spring-data'
    name: 'Spring Data'
    color: 'yellow'
  - id: 'database'
    name: 'Database'
    color: 'cyan'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

A list endpoint should return only the requested records, not load a whole table and trim it in Java. This tutorial builds a small books API with Spring Data JPA, explains when to return `Page` or `Slice`, and validates client-controlled pagination and sorting before they reach the repository.

## 🌟 What You'll Build

The endpoint will accept a zero-based page number, a bounded page size, and one of two approved sort fields. It returns a small response DTO instead of exposing Spring's internal `Page` representation. A secondary sort by the unique database ID keeps rows in a predictable order when titles or dates tie.

The [Spring Data JPA reference](https://docs.spring.io/spring-data/jpa/reference/repositories/core-extensions.html) documents repository paging and sorting. Spring Data applies the `Pageable` offset and limit to the database query; the endpoint below never fetches every row to paginate in application memory.

## 📋 Prerequisites

- A JDK and Maven Wrapper (`./mvnw`); use the JDK version required by the Spring Boot release selected for the project.
- Basic familiarity with Java classes, REST endpoints, and relational tables.
- A Spring Boot 4.x Maven project. If you are following an existing Boot 3 project, use its compatible web starter instead of changing the project generation line just for this example.
- The examples use an in-memory H2 database so they can run without a separate database service.

## 🛠️ Step 1: Create the Project and Configure H2

Create a project with Spring Web MVC, Spring Data JPA, H2 Database, and Spring Boot Test. In a current Spring Boot 4 project, add these dependencies inside the generated `pom.xml`; the Spring Boot parent manages their versions.

```xml filename="pom.xml"
<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc</artifactId>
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
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc-test</artifactId>
    <scope>test</scope>
  </dependency>
</dependencies>
```

Configure H2 and let Hibernate create the example table. `open-in-view=false` keeps database access inside the application service/request work instead of allowing serialization to trigger extra queries.

```properties filename="application.properties"
spring.datasource.url=jdbc:h2:mem:books;DB_CLOSE_DELAY=-1
spring.datasource.username=sa
spring.datasource.password=
spring.jpa.hibernate.ddl-auto=create-drop
spring.jpa.open-in-view=false
spring.jpa.defer-datasource-initialization=true
```

Use a tiny SQL fixture so the endpoint has predictable data when you start the application. The explicit `created_at` column name matches the entity below.

```sql filename="data.sql"
INSERT INTO books (title, author, created_at)
VALUES ('The Pragmatic Programmer', 'David Thomas', '2024-01-01');

INSERT INTO books (title, author, created_at)
VALUES ('Clean Code', 'Robert C. Martin', '2024-01-01');

INSERT INTO books (title, author, created_at)
VALUES ('Effective Java', 'Joshua Bloch', '2024-02-15');
```

## 🛠️ Step 2: Model a Book and Create the Repository

The entity has a generated ID, two text fields, and a date that can be sorted. The protected no-argument constructor is for JPA; the public constructor makes the sample and its tests easy to read.

```java filename="Book.java"
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.LocalDate;

@Entity
@Table(name = "books")
public class Book {
  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  private Long id;

  @Column(nullable = false, length = 160)
  private String title;

  @Column(nullable = false, length = 120)
  private String author;

  @Column(name = "created_at", nullable = false)
  private LocalDate createdAt;

  protected Book() {}

  public Book(String title, String author, LocalDate createdAt) {
    this.title = title;
    this.author = author;
    this.createdAt = createdAt;
  }

  public Long getId() {
    return id;
  }

  public String getTitle() {
    return title;
  }

  public String getAuthor() {
    return author;
  }

  public LocalDate getCreatedAt() {
    return createdAt;
  }
}
```

Spring Data provides the usual `findAll(Pageable)` implementation through `JpaRepository`. The derived method is included to show how the same `Pageable` can be used with a filtered query that returns a `Slice`.

```java filename="BookRepository.java"
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BookRepository extends JpaRepository<Book, Long> {
  Slice<Book> findByAuthorContainingIgnoreCase(String author, Pageable pageable);
}
```

## 🛠️ Step 3: Choose Between `Page` and `Slice`

Both types contain the current chunk of results. Choose based on the information the client actually needs:

- `Page<T>` includes totals such as `getTotalElements()` and `getTotalPages()`. Spring Data may execute a count query to calculate them. That is useful for a numbered pagination control, but the count can be expensive for a large or complex query.
- `Slice<T>` tells you whether another slice exists with `hasNext()`, without promising a total row count. It is a better fit for “Load more” or next/previous navigation when an exact total is unnecessary.

This tutorial uses `Page` because its response includes total counts. For a high-volume feed where total pages are not displayed, change the repository operation to return a `Slice` and expose `hasNext` instead. In either case, pass `Pageable` to the repository so the database limits the rows.

## 🛠️ Step 4: Define a Stable Response Shape

Returning `Page<Book>` directly couples the public JSON shape to a framework type. Map the page into records you own; the API then exposes only the fields and pagination metadata it intends to support.

```java filename="BookResponse.java"
import java.time.LocalDate;

public record BookResponse(Long id, String title, String author, LocalDate createdAt) {
  public static BookResponse from(Book book) {
    return new BookResponse(
        book.getId(), book.getTitle(), book.getAuthor(), book.getCreatedAt());
  }
}
```

The response wrapper uses the page's zero-based index and requested size. Its `content` holds only the current page, not the full table.

```java filename="PageResponse.java"
import java.util.List;
import org.springframework.data.domain.Page;

public record PageResponse<T>(
    List<T> content,
    int page,
    int size,
    long totalElements,
    int totalPages,
    boolean first,
    boolean last) {

  public static <T> PageResponse<T> from(Page<T> source) {
    return new PageResponse<>(
        source.getContent(),
        source.getNumber(),
        source.getSize(),
        source.getTotalElements(),
        source.getTotalPages(),
        source.isFirst(),
        source.isLast());
  }
}
```

## 🛠️ Step 5: Validate Paging and Allowlist Sort Fields

Spring's `PageRequest` uses a zero-based index: `page=0` is the first page. The controller rejects negative page numbers and sizes outside `1..100`. It also maps the public sort names to known entity properties instead of passing arbitrary request text to `Sort.by`.

Appending `id ASC` creates a deterministic tie-breaker. Without it, two books with the same title or date can change relative positions between requests, producing duplicates or omissions across pages. This does not make separate requests a consistent snapshot: inserts, deletes, or changes to a sort key can still shift offset-based pages. For a changing dataset, consider keyset pagination or an explicit snapshot strategy according to the API's consistency requirements.

```java filename="BookController.java"
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/books")
public class BookController {
  private static final int MAX_PAGE_SIZE = 100;

  private final BookRepository bookRepository;

  public BookController(BookRepository bookRepository) {
    this.bookRepository = bookRepository;
  }

  @GetMapping
  public PageResponse<BookResponse> listBooks(
      @RequestParam(defaultValue = "0") int page,
      @RequestParam(defaultValue = "20") int size,
      @RequestParam(defaultValue = "createdAt,desc") String sort) {
    if (page < 0) {
      throw badRequest("page must be zero or greater");
    }
    if (size < 1 || size > MAX_PAGE_SIZE) {
      throw badRequest("size must be between 1 and " + MAX_PAGE_SIZE);
    }

    Page<Book> result = bookRepository.findAll(
        PageRequest.of(page, size, safeSort(sort)));
    return PageResponse.from(result.map(BookResponse::from));
  }

  private Sort safeSort(String requestedSort) {
    String[] parts = requestedSort.split(",", -1);
    if (parts.length != 2) {
      throw badRequest("sort must use the form field,asc or field,desc");
    }

    String property = switch (parts[0].trim()) {
      case "title" -> "title";
      case "createdAt" -> "createdAt";
      default -> throw badRequest("sort field must be title or createdAt");
    };

    Sort.Direction direction;
    try {
      direction = Sort.Direction.fromString(parts[1].trim());
    } catch (IllegalArgumentException exception) {
      throw badRequest("sort direction must be asc or desc");
    }

    return Sort.by(direction, property).and(Sort.asc("id"));
  }

  private ResponseStatusException badRequest(String message) {
    return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
  }
}
```

The sort allowlist is an API contract: clients may sort by `title` or `createdAt`, but not by every field in the entity. If you add a new public sort option, map it explicitly and verify that its database cost is acceptable. Do not accept expressions or call `JpaSort.unsafe` with request data.

## 🧪 Step 6: Call the Endpoint and Read the Response

Start the app and request the first two books ordered by title. The comma in the `sort` value is part of the query parameter, so quote the URL in a shell command.

```bash
./mvnw spring-boot:run
```

Expected startup check: the application reports that it has started and listens on port `8080`. In another terminal, make the request:

```bash
curl -s 'http://localhost:8080/api/books?page=0&size=2&sort=title,asc'
```

With the included fixture, the first page contains `Clean Code` and `Effective Java`; the response has three total records and two total pages. Generated IDs can differ if the database already contains data.

```json
{
  "content": [
    {
      "id": 2,
      "title": "Clean Code",
      "author": "Robert C. Martin",
      "createdAt": "2024-01-01"
    },
    {
      "id": 3,
      "title": "Effective Java",
      "author": "Joshua Bloch",
      "createdAt": "2024-02-15"
    }
  ],
  "page": 0,
  "size": 2,
  "totalElements": 3,
  "totalPages": 2,
  "first": true,
  "last": false
}
```

The next request is `page=1`; it returns the remaining record. `page=1&size=2` does not mean “skip one row”: it means skip the first two rows. A request with `size=101` or `sort=author,asc` receives HTTP `400 Bad Request` before the repository is called.

## 🧪 Step 7: Test Paging, Stable Sorting, and Rejected Inputs

The test inserts two books with the same title so the secondary ID sort is observable. It checks the page metadata and verifies that oversized pages and unapproved sort fields fail with HTTP 400.

```java filename="BookControllerTest.java"
import java.time.LocalDate;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class BookControllerTest {
  @Autowired
  private MockMvc mockMvc;

  @Autowired
  private BookRepository bookRepository;

  @BeforeEach
  void prepareBooks() {
    bookRepository.deleteAll();
    bookRepository.saveAll(List.of(
        new Book("Clean Code", "Robert C. Martin", LocalDate.of(2024, 1, 1)),
        new Book("Clean Code", "A. Reader", LocalDate.of(2024, 1, 1)),
        new Book("Effective Java", "Joshua Bloch", LocalDate.of(2024, 2, 15))));
  }

  @Test
  void returnsOneBoundedPageInStableOrder() throws Exception {
    mockMvc.perform(get("/api/books")
            .param("page", "0")
            .param("size", "2")
            .param("sort", "title,asc"))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.page").value(0))
        .andExpect(jsonPath("$.size").value(2))
        .andExpect(jsonPath("$.totalElements").value(3))
        .andExpect(jsonPath("$.content.length()").value(2))
        .andExpect(jsonPath("$.content[0].author").value("Robert C. Martin"))
        .andExpect(jsonPath("$.content[1].author").value("A. Reader"));
  }

  @Test
  void rejectsAnUnknownSortField() throws Exception {
    mockMvc.perform(get("/api/books").param("sort", "author,asc"))
        .andExpect(status().isBadRequest());
  }

  @Test
  void rejectsAnOversizedPage() throws Exception {
    mockMvc.perform(get("/api/books").param("size", "101"))
        .andExpect(status().isBadRequest());
  }
}
```

Run the test suite:

```bash
./mvnw test
```

Expected result: all three `BookControllerTest` cases pass. The first proves the result contains only two rows and that tied titles follow ID order; the other two prove the API rejects an unknown sort key and a page larger than the configured maximum. The [Spring Boot testing reference](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html) documents `@SpringBootTest` and `MockMvc` setup.

---

## 🏁 Conclusion

The endpoint pages in the database, publishes an intentional response shape, limits the amount of work requested by a client, and only sorts by approved fields. For a production feed with deep page numbers or frequent inserts, the next step is to evaluate keyset pagination and add indexes that match the filters and sort order.
