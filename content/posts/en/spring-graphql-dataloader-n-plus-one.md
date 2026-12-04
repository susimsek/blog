---
title: 'Fixing GraphQL N+1 Queries with Spring for GraphQL: BatchLoaderRegistry and DataLoader'
publishedDate: '2026-12-01'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'Use Spring for GraphQL BatchLoaderRegistry and DataLoader to replace per-book author lookups with one parameterized SQL batch, then verify query counts with GraphQlTester.'
thumbnail: '/images/spring-graphql-dataloader-n-plus-one-thumbnail.webp'
readingTime: '12 min read'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'graphql'
    name: 'GraphQL'
    color: 'pink'
  - id: 'database'
    name: 'Database'
    color: 'cyan'
---

A GraphQL query can return a small list while quietly issuing one database query for every nested field. This tutorial builds a books-and-authors API, observes that N+1 pattern, then replaces per-book lookups with Spring for GraphQL's request-scoped `DataLoader` and one SQL batch.

## 🌟 What Changes with DataLoader?

The `books` field needs one query. If its resolver loads each book's author separately, four books mean one query for books plus four author queries. A mapped batch loader collects those author IDs and fetches them together, reducing this example to two SQL statements. The response shape stays the same.

The example deliberately uses `BatchLoaderRegistry` and a `DataLoader` argument rather than hiding the mechanism behind `@BatchMapping`. That makes the registration, deferred loads, request-local cache, and testable query boundary visible. Spring registers loader functions in a new `DataLoaderRegistry` for each GraphQL request, and DataLoader caches keys within that request. See the official [batch loading reference](https://docs.spring.io/spring-graphql/reference/request-execution.html) and [annotated controller reference](https://docs.spring.io/spring-graphql/reference/controllers.html).

## 📋 Prerequisites

- Java 17 or newer and Maven.
- An existing Spring Boot application whose parent or BOM manages dependency versions.
- Basic familiarity with GraphQL schemas, SQL, and Spring dependency injection.

The snippets use Spring MVC with blocking JDBC and H2 so the project can run locally without an external database. For a WebFlux application, do not run blocking JDBC work on the event-loop; use a reactive database client or isolate the blocking call on an appropriate scheduler.

## 🛠️ Step 1: Add the Dependencies

Add the GraphQL, JDBC, H2, and test modules. Let the Spring Boot parent or BOM manage Spring versions instead of pinning a separate Spring for GraphQL version.

```xml filename="pom.xml"
<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-graphql</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-jdbc</artifactId>
  </dependency>
  <dependency>
    <groupId>com.h2database</groupId>
    <artifactId>h2</artifactId>
    <scope>runtime</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.graphql</groupId>
    <artifactId>spring-graphql-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-test</artifactId>
    <scope>test</scope>
  </dependency>
</dependencies>
```

## 🛠️ Step 2: Define the Schema and Records

Spring Boot loads `.graphqls` schema files from `src/main/resources/graphql/` by default. Keep `author` nullable here so the API can represent a book whose author row is missing; change it to `Author!` only if the data model guarantees every referenced author exists.

```graphql filename="schema.graphqls"
type Query {
  books: [Book!]!
}

type Book {
  id: ID!
  title: String!
  author: Author
}

type Author {
  id: ID!
  name: String!
}
```

Use a scalar `authorId` in the parent record rather than an ORM association. This keeps the example's SQL visible and prevents an ORM from issuing hidden lazy-load queries that would obscure what the GraphQL resolver is doing.

```java filename="Author.java"
public record Author(long id, String name) {
}
```

```java filename="Book.java"
public record Book(long id, String title, long authorId) {
}
```

## 🛠️ Step 3: Add the JDBC Repositories and Sample Data

The batch repository method below runs exactly one `SELECT` for a non-empty ID set. `NamedParameterJdbcTemplate` expands the `:ids` collection into prepared-statement placeholders, so the values remain bound parameters rather than SQL text.

```java filename="BookRepository.java"
import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class BookRepository {

    private final JdbcTemplate jdbcTemplate;

    public BookRepository(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public List<Book> findAll() {
        return jdbcTemplate.query(
                "SELECT id, title, author_id FROM books ORDER BY id",
                (rs, rowNumber) -> new Book(
                        rs.getLong("id"),
                        rs.getString("title"),
                        rs.getLong("author_id")));
    }
}
```

```java filename="AuthorRepository.java"
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AuthorRepository {

    private static final RowMapper<Author> AUTHOR_MAPPER =
            (rs, rowNumber) -> new Author(rs.getLong("id"), rs.getString("name"));

    private final NamedParameterJdbcTemplate jdbcTemplate;

    public AuthorRepository(NamedParameterJdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    public Optional<Author> findById(long id) {
        List<Author> authors = jdbcTemplate.query(
                "SELECT id, name FROM authors WHERE id = :id",
                Map.of("id", id),
                AUTHOR_MAPPER);
        return authors.stream().findFirst();
    }

    public List<Author> findByIds(Set<Long> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }

        return jdbcTemplate.query(
                "SELECT id, name FROM authors WHERE id IN (:ids) ORDER BY id",
                Map.of("ids", ids),
                AUTHOR_MAPPER);
    }
}
```

The `author_id` column is intentionally not a foreign-key association in Java: the nested GraphQL field will own the lookup. Create the same schema and a small seed set in H2 so the result and query count are repeatable.

```yaml filename="application.yml"
spring:
  datasource:
    url: jdbc:h2:mem:library;DB_CLOSE_DELAY=-1
    username: sa
    password:
    driver-class-name: org.h2.Driver
  sql:
    init:
      mode: always
```

```sql filename="schema.sql"
CREATE TABLE authors (
    id BIGINT PRIMARY KEY,
    name VARCHAR(120) NOT NULL
);

CREATE TABLE books (
    id BIGINT PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    author_id BIGINT NOT NULL
);
```

```sql filename="data.sql"
INSERT INTO authors (id, name) VALUES
    (1, 'Ada Lovelace'),
    (2, 'Grace Hopper'),
    (3, 'Edsger Dijkstra');

INSERT INTO books (id, title, author_id) VALUES
    (101, 'Notes on Computation', 1),
    (102, 'Compilers and Systems', 2),
    (103, 'Analytical Engines', 1),
    (104, 'Structured Programming', 3);
```

For reference, Spring's JDBC documentation describes both `RowMapper` queries and collection expansion for an `IN` clause in [Passing in Lists of Values for IN Clause](https://docs.spring.io/spring-framework/reference/data-access/jdbc/parameter-handling.html).

## 🛠️ Step 4: Observe the N+1 Baseline

Start with a normal resolver that calls `findById` for every parent. This is the behavior to replace; do not keep this method alongside the optimized resolver because both map to the same GraphQL field.

```java filename="BookController.java"
import java.util.List;

import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.graphql.data.method.annotation.SchemaMapping;
import org.springframework.stereotype.Controller;

@Controller
public class BookController {

    private final BookRepository bookRepository;
    private final AuthorRepository authorRepository;

    public BookController(BookRepository bookRepository, AuthorRepository authorRepository) {
        this.bookRepository = bookRepository;
        this.authorRepository = authorRepository;
    }

    @QueryMapping
    public List<Book> books() {
        return bookRepository.findAll();
    }

    @SchemaMapping(typeName = "Book", field = "author")
    public Author author(Book book) {
        return authorRepository.findById(book.authorId()).orElse(null);
    }
}
```

Run this query against the four seeded books:

```graphql
query {
  books {
    id
    title
    author {
      id
      name
    }
  }
}
```

The books resolver issues one statement. The nested resolver then issues four more, even though two books share the same author: **five `SELECT` statements for four books**. This is the N+1 shape: one parent query plus one child query per parent.

## 🛠️ Step 5: Register a Mapped Batch Loader

Replace the baseline controller with this version. It registers a loader by key/value types, queues each book's `authorId`, and lets the batch function fetch all distinct IDs in one SQL statement.

```java filename="BookController.java"
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.stream.Collectors;

import org.dataloader.DataLoader;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.graphql.data.method.annotation.SchemaMapping;
import org.springframework.graphql.execution.BatchLoaderRegistry;
import org.springframework.stereotype.Controller;

import reactor.core.publisher.Mono;

@Controller
public class BookController {

    private final BookRepository bookRepository;

    public BookController(
            BookRepository bookRepository,
            AuthorRepository authorRepository,
            BatchLoaderRegistry registry) {
        this.bookRepository = bookRepository;

        registry.forTypePair(Long.class, Author.class)
                .registerMappedBatchLoader((authorIds, environment) ->
                        Mono.fromCallable(() -> authorRepository.findByIds(authorIds).stream()
                                .collect(Collectors.toMap(Author::id, author -> author))));
    }

    @QueryMapping
    public List<Book> books() {
        return bookRepository.findAll();
    }

    @SchemaMapping(typeName = "Book", field = "author")
    public CompletableFuture<Author> author(Book book, DataLoader<Long, Author> authorLoader) {
        return authorLoader.load(book.authorId());
    }
}
```

`forTypePair(Long.class, Author.class)` gives the loader its default name from the value type, so Spring can resolve `DataLoader<Long, Author>` in the controller. `registerMappedBatchLoader` is useful here because the result is a map keyed by author ID; absent IDs do not require the result list to be manually aligned with the input order. The official [`BatchLoaderRegistry` API](https://docs.spring.io/spring-graphql/docs/current/api/org/springframework/graphql/execution/BatchLoaderRegistry.html) documents the type-pair registration, while the [registration API](https://docs.spring.io/spring-graphql/docs/current/api/org/springframework/graphql/execution/BatchLoaderRegistry.RegistrationSpec.html) defines the mapped loader contract.

When GraphQL resolves the four `author` fields, each call to `load` returns a future. DataLoader defers dispatch, combines the unique keys `{1, 2, 3}`, and completes those futures from the map returned by the batch function. The SQL total is now **two statements**: one for books and one `IN` query for authors.

## 🧪 Step 6: Verify the Result and Query Count

Use a full application test so the real schema, controller, registry, and H2 repositories participate. The repository spies prove the number of SQL-bearing repository calls; each method in this example contains exactly one `SELECT`.

```java filename="BookControllerTests.java"
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import java.util.Set;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.graphql.ExecutionGraphQlService;
import org.springframework.graphql.test.tester.ExecutionGraphQlServiceTester;
import org.springframework.graphql.test.tester.GraphQlTester;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;

@SpringBootTest
class BookControllerTests {

    private static final String BOOKS_QUERY = """
            query {
              books {
                id
                title
                author {
                  id
                  name
                }
              }
            }
            """;

    @Autowired
    private ExecutionGraphQlService graphQlService;

    @MockitoSpyBean
    private BookRepository bookRepository;

    @MockitoSpyBean
    private AuthorRepository authorRepository;

    private GraphQlTester graphQlTester;

    @BeforeEach
    void setUp() {
        graphQlTester = ExecutionGraphQlServiceTester.create(graphQlService);
    }

    @Test
    void batchesAuthorsOnceForEachGraphQlExecution() {
        executeAndAssertBooks();

        verify(bookRepository, times(1)).findAll();
        verify(authorRepository, times(1)).findByIds(Set.of(1L, 2L, 3L));
        verify(authorRepository, never()).findById(anyLong());

        clearInvocations(bookRepository, authorRepository);
        executeAndAssertBooks();

        verify(bookRepository, times(1)).findAll();
        verify(authorRepository, times(1)).findByIds(Set.of(1L, 2L, 3L));
        verify(authorRepository, never()).findById(anyLong());
    }

    private void executeAndAssertBooks() {
        GraphQlTester.Response response = graphQlTester.document(BOOKS_QUERY).execute();
        response.errors().verify();
        response.path("books[0].author.name").entity(String.class).isEqualTo("Ada Lovelace");
        response.path("books[1].author.name").entity(String.class).isEqualTo("Grace Hopper");
        response.path("books[2].author.name").entity(String.class).isEqualTo("Ada Lovelace");
        response.path("books[3].author.name").entity(String.class).isEqualTo("Edsger Dijkstra");
    }
}
```

The first execution proves one parent query and one batch query, with no per-book `findById` calls. The second execution repeats the batch call: the loader cache belongs to a single GraphQL request and does not become a cross-request cache. Spring's [GraphQlTester guide](https://docs.spring.io/spring-graphql/reference/testing.html) covers execution-service tests; the [Spring Framework bean-override guide](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/bean-overriding.html) documents `@MockitoSpyBean`.

The test uses `@MockitoSpyBean`, available with Spring Framework 6.2 and later. If an older Spring Boot line is pinned, use that line's supported spy annotation or a JDBC-level datasource proxy instead; do not silently treat repository-method counts as exact SQL counts when one method can issue multiple statements.

## ▶️ Step 7: Run the API

Place the schema under `src/main/resources/graphql/`, the SQL scripts and `application.yml` under `src/main/resources/`, and the Java types in the application's component-scan package. Then run the integration test and start the service.

```bash
mvn test
mvn spring-boot:run
```

The test should pass and verify one `BookRepository.findAll()` call plus one `AuthorRepository.findByIds(...)` call per GraphQL execution. Send the same query over HTTP to Spring Boot's default `/graphql` endpoint:

```bash
curl -s http://localhost:8080/graphql \
  -H 'Content-Type: application/json' \
  --data '{"query":"{ books { id title author { id name } } }"}'
```

Expect four books with their author names in the response. If the API returns `null` for `author`, inspect the seed IDs and the mapped result keys; if it returns a GraphQL error, check that the schema field name and `@SchemaMapping` field agree.

## 🛠️ Step 8: Harden the Pattern for Production

DataLoader solves query fan-out; it does not replace authorization, pagination, or database limits. Keep these constraints alongside the loader:

- Enforce tenant and row-level access in the batch query itself. A GraphQL request context can be propagated to a Spring-registered batch loader, but authorization must still be applied to every returned record.
- Bound parent list sizes and batch sizes. A single `IN` clause can become too large when clients request an unbounded collection.
- Treat missing keys deliberately. A mapped loader can omit absent records; the schema's nullability determines whether GraphQL returns `null` or propagates an execution error.
- Keep each loader request-scoped. A static or singleton cache can leak stale or user-specific data across requests.
- Measure the database, not only resolver latency. Add SQL metrics or tracing in production and inspect other nested fields; fixing `Book.author` does not fix N+1 queries in another relationship.

For a simple association that needs no custom key mapping or contextual filtering, Spring's [`@BatchMapping`](https://docs.spring.io/spring-graphql/reference/controllers.html) can reduce the registration boilerplate. Keep `BatchLoaderRegistry` when the field needs explicit loader keys, custom options, or access to request context.

---

## 🏁 Conclusion

`BatchLoaderRegistry` connects a GraphQL field to a request-scoped `DataLoader`, while `registerMappedBatchLoader` turns the collected author IDs into one parameterized SQL lookup. The example changes four child queries into one without changing the GraphQL response; a practical next step is to add tenant-aware predicates and SQL tracing, then repeat the same count test for every nested relationship.
