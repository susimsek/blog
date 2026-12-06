---
title: 'Spring Boot ile MockMvc REST API Testleri'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Bir Spring MVC REST controller için @WebMvcTest ve MockMvc ile JSON yanıtlarını, doğrulamayı, bulunamayan kaynakları ve servis çağrılarını test edin.'
thumbnail: '/images/spring-boot-webmvctest-mockmvc-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Bir controller birim testinde doğru görünse de Spring isteği nesneye dönüştürürken veya yanıtı JSON olarak üretirken hata oluşabilir. Web katmanı testi, sunucu başlatmadan veya veritabanına bağlanmadan HTTP tarafındaki bu davranışı sınar.

## 🌟 Neleri Test Edeceğiz?

Küçük bir kitap API'si oluşturup controller'ını `@WebMvcTest` ve `MockMvc` ile test edeceğiz. Testler yönlendirmeyi, JSON içeriğini, doğrulamayı, durum kodlarını, `Location` başlığını ve taklit edilmiş servise yapılan çağrıları kapsayacak. Uygulamanın kendisi ise bağımsız olarak da çalıştırılabilmesi için bellek içi bir servis kullanacak.

`@WebMvcTest`, uygulamanın tamamı yerine MVC ile ilgili bileşenleri yükler. `MockMvc`, benzetilmiş servlet isteklerini Spring MVC üzerinden işler; ağ portu açmaz. Bu test, gerçek servisin, veritabanının veya dağıtılmış sunucunun çalıştığını kanıtlamaz. Bu sınırlar için servis testleri ve tam uygulama bağlamı veya uçtan uca testler kullanın. Bkz. [Spring Boot test rehberi](https://docs.spring.io/spring-boot/reference/testing/spring-boot-applications.html) ve [MockMvc dokümantasyonu](https://docs.spring.io/spring-framework/reference/testing/mockmvc.html).

## 📋 Gereksinimler

- JDK 17 veya üzeri ve Maven 3.6.3 veya üzeri.
- Temel Java, HTTP ve Maven bilgisi. Örnekte Spring Boot `4.0.0` sabitlenmiştir; gösterilen import ve starter'lar 4.x düzenine aittir.
- Maven bağımlılıklarını indirmek için ağ erişimi. Veritabanı, kimlik bilgisi veya harici servis gerekmez.

Boş bir dizin oluşturun, `pom.xml` dosyasını köküne yerleştirin ve aşağıdaki paket yollarını oluşturun. Komutları bu kök dizinden çalıştırın. Spring Boot 3.x farklı bir `@WebMvcTest` paketi ve farklı starter adları kullanır; o sürümün import'larını bu örnekle karıştırmayın.

## 🛠️ Adım 1: Maven Yapılandırmasını Oluşturun

Web MVC test starter'ı MVC test dilimini ve test kütüphanelerini sağlar. Validation starter'ı ise `@Valid` için Bean Validation uygulamasını içerir.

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

## 🛠️ Adım 2: API'yi Oluşturun

Bu üç dosyayı `src/main/java/com/example/books/` dizinine yerleştirin. Uygulama sınıfı bileşen taramasının başlangıç noktasıdır ve testin bulabileceği bir `@SpringBootConfiguration` sağlar.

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

Servis kitapları yalnızca süreç çalıştığı sürece bellekte tutar. Test diliminde değiştirilebilmesi için controller'dan ayrı tutulmuştur.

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

API, boş olmayan bir başlık alır; göreli `Location` başlığıyla `201 Created` döndürür ve kitap yoksa `404` üretir.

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

## 🧪 Adım 3: MVC Dilimini Test Edin

`src/test/java/com/example/books/BookControllerTest.java` dosyasını oluşturun. `@MockitoBean`, test bağlamına bir Mockito mock'u sağlar; bellek içi uygulamayı çalıştırmaz. Mockito, test metotları arasında mock'u sıfırlar.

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

`400` testleri özellikle belirli bir hata gövdesini değil, durum kodunu doğrular: varsayılan hata gösterimi bu API'nin sözleşmesinde tanımlanmamıştır. İstemciler kararlı bir hata şemasına bağlıysa açık bir exception handler ve ilgili doğrulamaları ekleyin. `verifyNoInteractions`, geçersiz isteklerin servise ulaşmadığını doğrular; veri saklamayı test etmez.

## ▶️ Adım 4: Çalıştırın ve Doğrulayın

```bash
mvn test
```

Beş testin hatasız tamamlanmasını ve `BUILD SUCCESS` çıktısını bekleyin. Gerçek bellek içi servisi denemek için bir terminalde uygulamayı başlatın:

```bash
mvn spring-boot:run
```

Başka bir terminalde ilk kitabı oluşturup ardından getirin:

```bash
curl -i -X POST http://localhost:8080/books -H 'Content-Type: application/json' -d '{"title":"Spring"}'
curl -i http://localhost:8080/books/1
```

Yeni başlatılmış bir süreçte ilk yanıt, `Location: /books/1` başlığı ve `id: 1`, `title: "Spring"` içeren JSON ile `201` döner; ikinci istek aynı kitapla `200` döner. İstekler geldikçe ID artar. Sunucuyu `Ctrl+C` ile durdurun; bellekteki tüm kitaplar silinir. 8080 portu doluysa `mvn spring-boot:run -Dspring-boot.run.arguments=--server.port=8081` ile başlatıp iki istekte de 8081 portunu kullanın.

### Güvenlik ve test kapsamı

Bu örnekte Spring Security bağımlılığı, kimlik doğrulama veya yetkilendirme yoktur; örneği korumalı bir API olarak erişime açmayın. Spring Security mevcut olduğunda MVC dilim testleri güvenlik filtre zincirini içerebilir. Uygulamanın gerçek güvenlik yapılandırmasını kimlik doğrulanmış ve doğrulanmamış isteklerle, gerekli yetkilerle ve uygun olduğunda durum değiştiren istekler için CSRF token'larıyla test edin. Sırf test geçsin diye filtreleri kapatmayın; ilgili güvenlik yapılandırmasını içe aktarmanız gerekebilir. Bkz. [Spring Security MockMvc entegrasyonu](https://docs.spring.io/spring-security/reference/servlet/test/mockmvc/index.html).

Benzetilmiş MVC isteklerini tam uygulama bağlamıyla kullanmak için `@SpringBootTest` ve `@AutoConfigureMockMvc` birleştirilebilir; gerçek ağ ve sunucu davranışı için çalışan sunucuyla test gerekir. Bu yazıda servisin mock kullanılarak değiştirilmesi, uygulamasının bilinçli olarak test dışında bırakıldığı anlamına gelir.

---

## 🏁 Sonuç

Küçük bir REST API oluşturduk ve testlerde sunucu başlatmadan MVC sözleşmesini doğruladık. Bu odaklı kontrolleri gerçek servis testleriyle ve gerektiğinde güvenli uygulamanın uçtan uca testleriyle tamamlayın.
