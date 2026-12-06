---
title: 'Spring Boot REST API Tests with MockMvc'
publishedDate: '2026-11-02'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Test a Spring MVC REST controller with @WebMvcTest and MockMvc, covering JSON responses, validation, missing resources, and service interactions.'
thumbnail: '/images/spring-boot-webmvctest-mockmvc-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

A controller can look correct in a unit test and still fail when Spring binds a request or serializes its response. A web slice test exercises that HTTP-facing behavior without starting a server or connecting to a database.

## 🌟 What We Will Test

We will build a small book API and test its controller with `@WebMvcTest` and `MockMvc`. The tests cover routing, JSON, validation, status codes, a `Location` header, and calls to a mocked service. The application itself uses an in-memory service so it can also be started independently.

`@WebMvcTest` loads MVC-related components rather than the entire application. `MockMvc` dispatches simulated servlet requests through Spring MVC; it does not open a network port. The slice does not prove that the real service, database, or deployed server works. Use service tests and full-context or end-to-end tests for those boundaries. See the [Spring Boot testing guide](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html) and [MockMvc documentation](https://docs.spring.io/spring-framework/reference/testing/mockmvc.html).

## 📋 Prerequisites

- JDK 17 or later and Maven 3.6.3 or later.
- Familiarity with Java, HTTP, and Maven. This example pins Spring Boot `4.0.0`; the imports and starters shown are for the 4.x layout.
- Network access to download Maven dependencies. No database, credentials, or external service is required.

Create an empty directory, place `pom.xml` at its root, and create the package paths shown below. Run the commands from that root. Spring Boot 3.x uses a different `@WebMvcTest` package and different starter conventions; do not mix those imports with this example.

## 🛠️ Step 1: Configure Maven

The web MVC test starter provides the MVC test slice and test libraries. The validation starter supplies a Bean Validation implementation for `@Valid`.

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.0.0</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>books</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-webmvc</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-validation</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-webmvc-test</artifactId>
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

## 🛠️ Step 2: Build the API

Put these three files in `src/main/java/com/example/books/`. The application class anchors component scanning and gives the test a `@SpringBootConfiguration` to discover.

```java filename="BooksApplication.java"
package com.example.books;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class BooksApplication {
    public static void main(String[] args) {
        SpringApplication.run(BooksApplication.class, args);
    }
}
```

The service stores books only for the lifetime of the process. It is deliberately separate from the controller so the slice test can replace it.

```java filename="BookService.java"
package com.example.books;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

import org.springframework.stereotype.Service;

@Service
public class BookService {
    private final Map<Long, Book> books = new ConcurrentHashMap<>();
    private final AtomicLong ids = new AtomicLong();

    public Optional<Book> find(long id) {
        return Optional.ofNullable(books.get(id));
    }

    public Book create(String title) {
        long id = ids.incrementAndGet();
        Book book = new Book(id, title);
        books.put(id, book);
        return book;
    }

    public record Book(long id, String title) {}
}
```

The API accepts a nonblank title, returns `201 Created` with a relative `Location`, and returns `404` when a book is absent.

```java filename="BookController.java"
package com.example.books;

import java.net.URI;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/books")
public class BookController {
    private final BookService books;

    public BookController(BookService books) {
        this.books = books;
    }

    @GetMapping("/{id}")
    public BookService.Book get(@PathVariable long id) {
        return books.find(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @PostMapping
    public ResponseEntity<BookService.Book> create(@Valid @RequestBody CreateBook request) {
        BookService.Book book = books.create(request.title());
        return ResponseEntity.created(URI.create("/books/" + book.id())).body(book);
    }

    public record CreateBook(@NotBlank String title) {}
}
```

## 🧪 Step 3: Test the MVC Slice

Create `src/test/java/com/example/books/BookControllerTest.java`. `@MockitoBean` supplies a Mockito mock in the test context; it does not exercise the in-memory implementation. Mockito resets the mock between test methods.

```java filename="BookControllerTest.java"
package com.example.books;

import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(BookController.class)
class BookControllerTest {
    @Autowired
    MockMvc mvc;

    @MockitoBean
    BookService books;

    @Test
    void getReturnsJsonForAnExistingBook() throws Exception {
        when(books.find(7L)).thenReturn(Optional.of(new BookService.Book(7, "Spring")));

        mvc.perform(get("/books/7").accept(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.id").value(7))
                .andExpect(jsonPath("$.title").value("Spring"));
        verify(books).find(7L);
    }

    @Test
    void getReturnsNotFoundForAnAbsentBook() throws Exception {
        when(books.find(99L)).thenReturn(Optional.empty());

        mvc.perform(get("/books/99"))
                .andExpect(status().isNotFound());
        verify(books).find(99L);
    }

    @Test
    void postReturnsCreatedBookAndLocation() throws Exception {
        when(books.create("Spring")).thenReturn(new BookService.Book(7, "Spring"));

        mvc.perform(post("/books")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Spring\"}"))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "/books/7"))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.id").value(7))
                .andExpect(jsonPath("$.title").value("Spring"));
        verify(books).create("Spring");
    }

    @Test
    void postRejectsBlankTitleBeforeCallingService() throws Exception {
        mvc.perform(post("/books")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"  \"}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(books);
    }

    @Test
    void postRejectsMalformedJsonBeforeCallingService() throws Exception {
        mvc.perform(post("/books")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{not-json}"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(books);
    }
}
```

The `400` tests intentionally assert the status, not a particular error body: the default error representation is not defined as this API's contract. Add an explicit exception handler and assertions if clients depend on a stable error schema. `verifyNoInteractions` confirms invalid requests did not reach the service; it does not test persistence.

## ▶️ Step 4: Run and Check

```bash
mvn test
```

Expect five tests with zero failures and a `BUILD SUCCESS`. To exercise the real in-memory service, start the app in one terminal:

```bash
mvn spring-boot:run
```

In another terminal, create and then fetch the first book:

```bash
curl -i -X POST http://localhost:8080/books -H 'Content-Type: application/json' -d '{"title":"Spring"}'
curl -i http://localhost:8080/books/1
```

On a fresh process, the first response is `201` with `Location: /books/1` and JSON containing `id: 1` and `title: "Spring"`; the second is `200` with the same book. IDs increase as requests arrive. Stop the server with `Ctrl+C`; all in-memory books are discarded. If port 8080 is occupied, start with `mvn spring-boot:run -Dspring-boot.run.arguments=--server.port=8081` and use port 8081 in both requests.

### Security and test scope

This demonstration has no Spring Security dependency, authentication, or authorization; do not expose it as a protected API. When Spring Security is present, MVC slice tests can include its filter chain. Test the application's actual security configuration with authenticated and unauthenticated requests, required authorities, and CSRF tokens for state-changing requests where applicable. Do not disable filters merely to make a test pass; importing the relevant security configuration may be necessary. See [Spring Security's MockMvc integration](https://docs.spring.io/spring-security/reference/servlet/test/mockmvc/index.html).

For a full application context with simulated MVC requests, combine `@SpringBootTest` and `@AutoConfigureMockMvc`; a running-server test is needed for real network and container behavior. Mocking the service in this article intentionally leaves its implementation untested.

---

## 🏁 Conclusion

We built a small REST API and verified its MVC contract without starting a server in the tests. Keep these focused checks alongside tests of the real service and, where needed, the secured application running end to end.
