---
title: 'Spring for GraphQL’de N+1 Sorununu Çözme: BatchLoaderRegistry ve DataLoader'
publishedDate: '2026-12-01'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-04'
summary: 'Spring for GraphQL BatchLoaderRegistry ve DataLoader ile kitap başına yazar sorgularını tek parametreli SQL grubuna indirin; sorgu sayısını GraphQlTester ile doğrulayın.'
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
    name: 'Veritabanı'
    color: 'cyan'
---

Bir GraphQL sorgusu küçük bir liste döndürürken her iç içe alan için fark ettirmeden ayrı bir veritabanı sorgusu çalıştırabilir. Bu yazıda kitap-yazar API’sini kurup N+1 örüntüsünü görecek, ardından kitap başına sorguları Spring for GraphQL’in istek kapsamlı `DataLoader` yapısı ve tek bir SQL grubu ile değiştireceğiz.

## 🌟 DataLoader Ne Değiştirir?

`books` alanı için tek sorgu yeterlidir. Çözücü her kitabın yazarını ayrı ayrı yüklüyorsa dört kitap, kitaplar için bir ve yazarlar için dört sorgu demektir. Eşlenmiş bir batch loader yazar kimliklerini toplar ve birlikte getirir; bu örnekte toplam SQL ifadesi ikiye düşer. GraphQL yanıtının biçimi değişmez.

Mekanizmayı gizleyen `@BatchMapping` yerine özellikle `BatchLoaderRegistry` ve `DataLoader` argümanını kullanıyoruz. Böylece kayıt, ertelenmiş yüklemeler, istek içi önbellek ve test edilebilir sorgu sınırı açıkça görülür. Spring, loader işlevlerini her GraphQL isteği için yeni bir `DataLoaderRegistry` içine kaydeder; DataLoader da anahtarları o istek boyunca önbelleğe alır. Ayrıntılar için resmi [batch loading belgesine](https://docs.spring.io/spring-graphql/reference/request-execution.html) ve [annotation tabanlı controller belgesine](https://docs.spring.io/spring-graphql/reference/controllers.html) bakabilirsiniz.

## 📋 Gereksinimler

- Java 17 veya üzeri ve Maven.
- Bağımlılık sürümlerini yöneten Spring Boot parent veya BOM kullanan bir uygulama.
- GraphQL şeması, SQL ve Spring dependency injection hakkında temel bilgi.

Örnek, harici veritabanı gerektirmeden yerelde çalışması için Spring MVC, blocking JDBC ve H2 kullanıyor. WebFlux kullanıyorsanız blocking JDBC çağrısını event-loop üzerinde çalıştırmayın; reaktif bir veritabanı istemcisi kullanın veya blocking işi uygun bir scheduler üzerinde izole edin.

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

GraphQL, JDBC, H2 ve test modüllerini ekleyin. Spring sürümünü ayrıca sabitlemek yerine Spring Boot parent veya BOM’un yönetmesine izin verin.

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

## 🛠️ Adım 2: Şemayı ve Kayıtları Tanımlayın

Spring Boot, `.graphqls` şema dosyalarını varsayılan olarak `src/main/resources/graphql/` altından yükler. Burada `author` alanını nullable bırakıyoruz; böylece yazar satırı bulunmayan bir kitap API’de temsil edilebilir. Her `authorId` için yazar satırının bulunması veri modeli tarafından garanti ediliyorsa alanı `Author!` yapabilirsiniz.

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

Üst kayıtta ORM ilişkisi yerine `authorId` skaler alanını kullanın. Bu tercih SQL’i görünür kılar ve ORM’nin gizli lazy-load sorgularının GraphQL çözücüsünün davranışını belirsizleştirmesini önler.

```java filename="Author.java"
public record Author(long id, String name) {
}
```

```java filename="Book.java"
public record Book(long id, String title, long authorId) {
}
```

## 🛠️ Adım 3: JDBC Depolarını ve Örnek Veriyi Ekleyin

Aşağıdaki batch metodu boş olmayan bir kimlik kümesi için tam olarak bir `SELECT` çalıştırır. `NamedParameterJdbcTemplate`, `:ids` koleksiyonunu prepared statement parametrelerine açar; değerler SQL metnine eklenmek yerine bağlı parametre olarak kalır.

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

`author_id` alanı Java tarafında bilerek bir foreign-key ilişkisi olarak tanımlanmıyor; iç içe GraphQL alanının yükleme sorumluluğunu göstereceğiz. Sonucu ve sorgu sayısını tekrarlanabilir kılmak için H2 üzerinde aynı şemayı ve küçük bir seed verisini oluşturun.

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

Spring JDBC belgesi, `RowMapper` sorgularını ve `IN` koşulunda koleksiyon parametresi açılımını [Passing in Lists of Values for IN Clause](https://docs.spring.io/spring-framework/reference/data-access/jdbc/parameter-handling.html) bölümünde açıklar.

## 🛠️ Adım 4: N+1 Temel Durumunu Gözlemleyin

Her üst kayıt için `findById` çağıran sıradan bir çözücüyle başlayın. Bu, değiştireceğimiz davranıştır; aynı GraphQL alanına eşlenen iki çözücüyü birlikte bırakmayın.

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

Seed edilen dört kitap üzerinde bu sorguyu çalıştırın:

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

Kitap çözücüsü bir SQL ifadesi çalıştırır. Ardından iç alan çözücüsü, iki kitap aynı yazarı paylaşsa bile dört ayrı sorgu gönderir: dört kitap için toplam **beş `SELECT`**. N+1 biçimi budur: üst liste için bir sorgu ve her üst kayıt için bir alt sorgu.

## 🛠️ Adım 5: Eşlenmiş Batch Loader’ı Kaydedin

Temel controller’ı aşağıdaki sürümle değiştirin. Loader’ı anahtar ve değer türleriyle kaydediyor, her kitabın `authorId` değerini kuyruğa alıyor ve tüm farklı kimlikleri tek SQL sorgusunda getiriyoruz.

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

`forTypePair(Long.class, Author.class)` loader adını varsayılan olarak değer türünden üretir; böylece Spring, controller içindeki `DataLoader<Long, Author>` argümanını bulabilir. `registerMappedBatchLoader` burada uygundur; sonuç yazar kimliğine göre haritadır ve bulunmayan kimlikler için giriş sırasına göre liste oluşturmak gerekmez. Resmi [`BatchLoaderRegistry` API belgesi](https://docs.spring.io/spring-graphql/docs/current/api/org/springframework/graphql/execution/BatchLoaderRegistry.html) tür çiftiyle kaydı, [registration API belgesi](https://docs.spring.io/spring-graphql/docs/current/api/org/springframework/graphql/execution/BatchLoaderRegistry.RegistrationSpec.html) ise eşlenmiş loader sözleşmesini açıklar.

GraphQL dört `author` alanını çözerken her `load` çağrısı bir future döndürür. DataLoader dispatch’i erteler, benzersiz `{1, 2, 3}` anahtarlarını toplar ve batch işlevinin döndürdüğü haritadan future’ları tamamlar. SQL toplamı artık **iki ifade** olur: kitaplar için bir sorgu ve yazarlar için bir `IN` sorgusu.

## 🧪 Adım 6: Sonucu ve Sorgu Sayısını Doğrulayın

Gerçek şema, controller, registry ve H2 depolarını birlikte çalıştırmak için tam uygulama testi kullanın. Depo spy’ları SQL çalıştıran çağrıların sayısını kanıtlıyor; bu örnekte her depo metodu tam olarak bir `SELECT` içeriyor.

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

İlk çalıştırma, üst kayıtlar için bir sorgu ve batch için bir sorgu olduğunu, kitap başına `findById` çağrılmadığını gösterir. İkinci çalıştırmada batch çağrısı yeniden yapılır: loader önbelleği tek bir GraphQL isteğine aittir, istekler arasında paylaşılan önbellek değildir. Spring'in [GraphQlTester rehberi](https://docs.spring.io/spring-graphql/reference/testing.html) execution-service testlerini; [Spring Framework bean override rehberi](https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/bean-overriding.html) ise `@MockitoSpyBean` kullanımını açıklar.

Testteki `@MockitoSpyBean`, Spring Framework 6.2 ve sonrasında bulunur. Daha eski Spring Boot sürümündeyseniz o sürümün desteklediği spy anotasyonunu veya JDBC seviyesinde bir datasource proxy’sini kullanın. Bir depo metodu birden fazla SQL ifadesi çalıştırabiliyorsa depo metodu sayısını gerçek SQL sayısı olarak kabul etmeyin.

## ▶️ Adım 7: API’yi Çalıştırın

Şemayı `src/main/resources/graphql/`, SQL dosyalarını ve `application.yml` dosyasını `src/main/resources/` altına; Java türlerini de uygulamanın component-scan kapsamındaki pakete koyun. Önce entegrasyon testini, ardından servisi çalıştırın.

```bash
mvn test
mvn spring-boot:run
```

Test geçmeli ve her GraphQL çalıştırmasında bir `BookRepository.findAll()` ile bir `AuthorRepository.findByIds(...)` çağrısını doğrulamalıdır. Aynı sorguyu Spring Boot’un varsayılan `/graphql` HTTP endpoint’ine gönderin:

```bash
curl -s http://localhost:8080/graphql \
  -H 'Content-Type: application/json' \
  --data '{"query":"{ books { id title author { id name } } }"}'
```

Yanıtta dört kitabı ve yazar adlarını görmelisiniz. `author` alanı `null` ise seed kimliklerini ve eşlenmiş sonuç anahtarlarını kontrol edin. GraphQL hatası varsa şemadaki alan adıyla `@SchemaMapping` alanının aynı olduğundan emin olun.

## 🛠️ Adım 8: Üretim İçin Sağlamlaştırın

DataLoader sorgu çoğalmasını azaltır; yetkilendirme, sayfalama veya veritabanı sınırlarının yerini almaz. Loader ile birlikte şu kuralları uygulayın:

- Tenant ve satır düzeyindeki erişim koşullarını batch sorgusunun kendisinde uygulayın. Spring’e kaydedilmiş batch loader’a GraphQL istek bağlamı aktarılabilir; yine de dönen her kayıt için yetki denetimi yapılmalıdır.
- Üst liste ve batch boyutlarını sınırlandırın. İstemcinin sınırsız liste istemesine izin verilirse tek bir `IN` ifadesi bile aşırı büyüyebilir.
- Bulunamayan anahtarların davranışını bilinçli seçin. Eşlenmiş loader eksik kayıtları haritaya koymayabilir; GraphQL şemasının nullability tanımı `null` dönmesini veya yürütme hatasının yukarı yayılmasını belirler.
- Loader’ı istek kapsamlı tutun. Statik veya singleton bir önbellek istekler arasında eski ya da kullanıcıya özel veri sızdırabilir.
- Yalnızca resolver süresini değil, veritabanını da ölçün. Üretimde SQL metrikleri veya tracing ekleyin ve diğer iç içe alanları inceleyin; `Book.author` sorununu çözmek başka ilişkilerdeki N+1 sorunlarını çözmez.

Ek bağlam veya özel anahtar eşlemesi gerektirmeyen basit bir ilişki için Spring’in [`@BatchMapping`](https://docs.spring.io/spring-graphql/reference/controllers.html) anotasyonu kayıt kodunu azaltabilir. Alanın açık loader anahtarlarına, özel seçeneklere veya istek bağlamına ihtiyacı olduğunda `BatchLoaderRegistry` kullanmaya devam edin.

---

## 🏁 Sonuç

`BatchLoaderRegistry`, GraphQL alanını istek kapsamlı bir `DataLoader` ile bağlar; `registerMappedBatchLoader` ise toplanan yazar kimliklerini tek parametreli SQL sorgusuna dönüştürür. Örnek, GraphQL yanıtını değiştirmeden dört alt sorguyu bire indiriyor. Üretim için sonraki adım, tenant koşullarını ve SQL tracing’i ekleyip aynı sorgu sayımı testini her iç içe ilişki için tekrarlamaktır.
