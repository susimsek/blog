---
title: 'Spring Boot’ta Sayfalama ve Sıralama'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Spring Data JPA ile sayfalı bir endpoint kurun; sıralamayı izin verilen alanlarla sınırlayın, sayfa boyutunu doğrulayın ve MockMvc testleriyle kararlı sonuçları sınayın.'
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
    name: 'Veritabanı'
    color: 'cyan'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

Bir liste endpoint'i tüm tabloyu yükleyip sonuçları Java tarafında bölmek yerine yalnızca istenen kayıtları döndürmelidir. Bu rehber Spring Data JPA ile küçük bir kitap API'si kurar, `Page` ve `Slice` seçimlerini açıklar ve istemciden gelen sayfalama ile sıralama parametrelerini repository'ye ulaşmadan doğrular.

## 🌟 Ne Oluşturacağız?

Endpoint sıfır tabanlı bir sayfa numarası, üst sınırı olan bir sayfa boyutu ve izin verilen iki sıralama alanından birini kabul edecek. Spring'in iç `Page` temsilini doğrudan açmak yerine küçük bir yanıt DTO'su döndürecek. İkinci sıralama ölçütü olarak benzersiz veritabanı kimliği kullanılacak; böylece başlıklar veya tarihler eşitse kayıtların sırası kararlı kalacak.

[Spring Data JPA başvuru kılavuzu](https://docs.spring.io/spring-data/jpa/reference/repositories/core-extensions.html) repository sayfalama ve sıralama API'lerini açıklar. Spring Data `Pageable` ofsetini ve limitini veritabanı sorgusuna uygular; aşağıdaki endpoint sayfalama için tüm satırları uygulama belleğine almaz.

## 📋 Gereksinimler

- JDK ve Maven Wrapper (`./mvnw`); seçtiğiniz Spring Boot sürümünün istediği JDK sürümünü kullanın.
- Java sınıfları, REST endpoint'leri ve ilişkisel tablolar hakkında temel bilgi.
- Spring Boot 4.x Maven projesi. Mevcut bir Boot 3 projesini izliyorsanız, yalnızca bu örnek için proje sürümünü değiştirmek yerine onunla uyumlu web starter'ını kullanın.
- Örnekler ayrı bir veritabanı servisi gerektirmemesi için bellekte çalışan H2 kullanır.

## 🛠️ Adım 1: Projeyi Oluşturup H2'yi Yapılandırın

Spring Web MVC, Spring Data JPA, H2 Database ve Spring Boot Test bağımlılıklarını seçerek bir proje oluşturun. Güncel Spring Boot 4 projesinde sürümleri Spring Boot parent yönettiği için aşağıdaki bağımlılıkları oluşturulan `pom.xml` dosyasına ekleyin.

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

H2'yi yapılandırıp örnek tabloyu Hibernate'in oluşturmasını sağlayın. `open-in-view=false`, serileştirme sırasında fazladan sorgular tetiklemek yerine veritabanı erişimini uygulama isteğinin çalışma sınırında tutar.

```properties filename="application.properties"
spring.datasource.url=jdbc:h2:mem:books;DB_CLOSE_DELAY=-1
spring.datasource.username=sa
spring.datasource.password=
spring.jpa.hibernate.ddl-auto=create-drop
spring.jpa.open-in-view=false
spring.jpa.defer-datasource-initialization=true
```

Uygulamayı başlattığınızda endpoint'in öngörülebilir kayıtlar döndürmesi için küçük bir SQL veri kümesi ekleyin. Açıkça belirtilen `created_at` sütun adı aşağıdaki entity ile eşleşir.

```sql filename="data.sql"
INSERT INTO books (title, author, created_at)
VALUES ('The Pragmatic Programmer', 'David Thomas', '2024-01-01');

INSERT INTO books (title, author, created_at)
VALUES ('Clean Code', 'Robert C. Martin', '2024-01-01');

INSERT INTO books (title, author, created_at)
VALUES ('Effective Java', 'Joshua Bloch', '2024-02-15');
```

## 🛠️ Adım 2: Kitap Entity'sini ve Repository'yi Oluşturun

Entity; üretilen bir kimlik, iki metin alanı ve sıralanabilir bir tarih içerir. JPA, korumalı parametresiz constructor'ı kullanır; public constructor ise örneği ve testleri daha anlaşılır kılar.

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

Spring Data, `JpaRepository` üzerinden olağan `findAll(Pageable)` uygulamasını sağlar. Türetilmiş metot, aynı `Pageable` nesnesinin filtreli ve `Slice` döndüren bir sorguda da kullanılabildiğini gösterir.

```java filename="BookRepository.java"
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;

public interface BookRepository extends JpaRepository<Book, Long> {
  Slice<Book> findByAuthorContainingIgnoreCase(String author, Pageable pageable);
}
```

## 🛠️ Adım 3: `Page` ile `Slice` Arasında Seçim Yapın

Her iki tür de sonuçların geçerli bölümünü taşır. İstemcinin gerçekten ihtiyaç duyduğu bilgiye göre seçim yapın:

- `Page<T>`, `getTotalElements()` ve `getTotalPages()` gibi toplamları içerir. Spring Data bunları hesaplamak için bir sayım sorgusu çalıştırabilir. Numaralı sayfalama kontrolü için faydalıdır; ancak büyük veya karmaşık sorgularda sayım maliyetli olabilir.
- `Slice<T>`, kesin satır sayısını garanti etmeden `hasNext()` ile sonraki bölüm olup olmadığını bildirir. Toplam sayıya gerek olmayan “Daha fazla yükle” veya ileri/geri gezinme ekranları için daha uygundur.

Yanıt toplam kayıt sayısını içerdiğinden bu örnek `Page` kullanıyor. Toplam sayfa sayısının gösterilmediği yüksek hacimli bir akışta repository metodunu `Slice` döndürecek şekilde değiştirip `hasNext` alanını sunabilirsiniz. Her iki durumda da satırları veritabanında sınırlamak için `Pageable` nesnesini repository'ye iletin.

## 🛠️ Adım 4: Kararlı Bir Yanıt Şekli Tanımlayın

`Page<Book>` nesnesini doğrudan döndürmek, herkese açık JSON sözleşmesini framework türüne bağlar. Sayfayı size ait record'lara dönüştürün; böylece API yalnızca desteklemeyi amaçladığı alanları ve sayfalama metaverisini sunar.

```java filename="BookResponse.java"
import java.time.LocalDate;

public record BookResponse(Long id, String title, String author, LocalDate createdAt) {
  public static BookResponse from(Book book) {
    return new BookResponse(
        book.getId(), book.getTitle(), book.getAuthor(), book.getCreatedAt());
  }
}
```

Yanıt sarmalayıcısı sayfanın sıfır tabanlı indeksini ve istenen boyutu kullanır. `content`, tüm tabloyu değil yalnızca o sayfadaki kayıtları taşır.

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

## 🛠️ Adım 5: Sayfalamayı Doğrulayın ve Sıralama Alanlarını Allowlist'e Alın

Spring'in `PageRequest` sınıfı sıfır tabanlı indeks kullanır: `page=0` ilk sayfadır. Controller negatif sayfa numaralarını ve `1..100` aralığı dışındaki boyutları reddeder. Ayrıca keyfi istek metnini `Sort.by` metoduna vermek yerine dışarıya açık sıralama adlarını bilinen entity alanlarına eşler.

`id ASC` ölçütü belirleyici bir eşitlik bozucu ekler. Bu ölçüt olmazsa aynı başlığa veya tarihe sahip iki kitap, istekler arasında farklı sıralanabilir; kullanıcı sayfalar arasında tekrar ya da atlanan kayıtlar görebilir. Ancak bu, ayrı istekleri tutarlı bir anlık görüntüye dönüştürmez: ekleme, silme veya sıralama anahtarının değişmesi offset tabanlı sayfaları yine kaydırabilir. Değişen veri kümelerinde API'nin tutarlılık gereksinimlerine göre keyset pagination veya açık bir snapshot stratejisi değerlendirin.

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

Sıralama allowlist'i API sözleşmesinin bir parçasıdır: istemciler `title` veya `createdAt` alanına göre sıralayabilir, ancak entity'deki her alanı kullanamaz. Yeni bir sıralama seçeneği eklerseniz onu açıkça eşleyin ve veritabanı maliyetini kontrol edin. İstek verisini bir sıralama ifadesi olarak kabul etmeyin veya `JpaSort.unsafe` ile kullanmayın.

## 🧪 Adım 6: Endpoint'i Çağırıp Yanıtı İnceleyin

Uygulamayı başlatın ve başlığa göre sıralanmış ilk iki kitabı isteyin. `sort` değerindeki virgül sorgu parametresinin parçası olduğundan URL'yi kabuk komutunda tırnak içine alın.

```bash
./mvnw spring-boot:run
```

Beklenen başlangıç kontrolü: uygulama başladığını bildirir ve `8080` portunu dinler. Başka bir terminalden isteği gönderin:

```bash
curl -s 'http://localhost:8080/api/books?page=0&size=2&sort=title,asc'
```

Eklenen veri kümesiyle ilk sayfa `Clean Code` ve `Effective Java` kayıtlarını içerir; yanıt üç toplam kayıt ve iki toplam sayfa bildirir. Veritabanında önceden veri varsa üretilen kimlikler farklı olabilir.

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

Sonraki istek `page=1` olur ve kalan kaydı döndürür. `page=1&size=2`, “bir satır atla” demek değildir; ilk iki satırı atla demektir. `size=101` veya `sort=author,asc` isteği repository çağrılmadan önce HTTP `400 Bad Request` alır.

## 🧪 Adım 7: Sayfalama, Kararlı Sıralama ve Hatalı Girdileri Test Edin

Test, ikincil `id` sıralamasının görülebilmesi için aynı başlığa sahip iki kitap ekler. Sayfa metaverisini doğrular ve izin verilmeyen sıralama alanı ile aşırı büyük sayfanın HTTP 400 döndürdüğünü sınar.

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

Testleri çalıştırın:

```bash
./mvnw test
```

Beklenen sonuç: üç `BookControllerTest` testi de geçer. İlk test, sonuçların yalnızca iki satır içerdiğini ve eşit başlıkların ID sırasını izlediğini doğrular; diğer ikisi bilinmeyen sıralama anahtarının ve ayarlı üst sınırı aşan sayfa boyutunun reddedildiğini kanıtlar. [`@SpringBootTest` ve `MockMvc` kurulumu](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html) Spring Boot test kılavuzunda açıklanıyor.

---

## 🏁 Sonuç

Endpoint veritabanında sayfalama yapar, amaçlanan yanıt biçimini sunar, istemcinin talep edebileceği işi sınırlar ve yalnızca izin verilen alanlara göre sıralama yapar. Derin sayfa numaralarının veya sık eklenen kayıtların bulunduğu üretim akışlarında sonraki adım, keyset sayfalamayı değerlendirmek ve filtrelerle sıralama düzenine uygun indeksler eklemektir.
