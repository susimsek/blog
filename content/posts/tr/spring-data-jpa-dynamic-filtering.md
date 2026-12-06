---
title: 'Spring Data JPA ile Dinamik Filtreleme'
publishedDate: '2026-11-07'
category:
  id: programming
  name: Programlama
summary: 'Spring Data JPA Specifications ile isteğe bağlı filtreler, girdi doğrulama ve düz metin eşleştirme içeren sayfalı ürün araması geliştirin ve test edin.'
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

## 🌟 Her kombinasyon için metot yazmadan dinamik sorgular

Bir ürün araması ad, durum, minimum fiyat veya maksimum fiyata göre bağımsız olarak filtrelenebilir. Her kombinasyon için ayrı bir repository metodu tanımlamak kısa sürede yönetilmesi zor bir yapıya dönüşür. Spring Data JPA `Specification`, diğer koşullarla birleştirilebilen ve `JpaSpecificationExecutor` ile çalıştırılabilen bir JPA Criteria koşulu oluşturur.

Bu yazıda isteğe bağlı filtreleri AND ile birleştiren, sınırlandırılmış sayfalama ve düz alt dize eşleştirmesi sunan küçük bir HTTP API'si ve entegrasyon testleri geliştireceğiz. Ayrı bir veritabanı gerektirmemesi için bellek içi H2 kullanacağız. Örnekte bilerek kimlik doğrulama bulunmuyor; bu bir üretim yetkilendirme tasarımı değildir.

## 📋 Gereksinimler

- JDK 17 veya üzeri ve Maven 3.6.3 veya üzeri.
- `curl` bulunan bir terminal. Aşağıdaki tüm komutlar yeni ve boş bir proje dizininde çalıştırılır.
- Tekrarlanabilirlik için POM dosyasında sabitlenen Spring Boot 3.5.7. Uyumlu Spring Data JPA ve Hibernate sürümlerini Spring Boot yönetir.

## 🛠️ Adım 1: Projeyi oluşturun

Proje kökünde `pom.xml` oluşturun:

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

`src/main/resources/application.properties` dosyasını oluşturun. Süreç durduğunda veritabanı ve örnek veriler silinir; `create-drop` yalnızca bu geçici örnek için uygundur.

```properties filename="application.properties"
spring.datasource.url=jdbc:h2:mem:products
spring.jpa.hibernate.ddl-auto=create-drop
spring.jpa.open-in-view=false
```

## 🛠️ Adım 2: Aramayı geliştirin

`src/main/java/com/example/demo/ProductSearchApplication.java` dosyasını oluşturun. Örneği kısa tutmak için entity, repository, specification'lar, controller ve yanıt record'ları aynı kaynak dosyasında bulunuyor; daha büyük bir uygulamada bunları ayırın. Alan adları kodda sabittir, istemciden alınmaz.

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

Boş veya yalnızca boşluk içeren `name` bir koşul eklemez. Fiyat sınırları dahildir; enum değerleri büyük/küçük harfe duyarlıdır (`ACTIVE` veya `INACTIVE`). `%`, `_` ve kaçış karakteri, SQL LIKE joker karakterleri yerine düz arama karakterleri olarak kalmaları için kaçırılır. ASCII dışı metinde büyük/küçük harf dönüşümünün ve karşılaştırmanın kesin davranışı veritabanına bağlıdır. Benzersiz ID ile sıralama, sabit bir veri kümesinde sayfa sırasını belirli kılar; ancak eşzamanlı ekleme veya silmeler offset tabanlı sayfaları yine de kaydırabilir. Bir `Page` ayrı bir sayma sorgusu gerektirebilir.

## 🧪 Adım 3: HTTP ve veritabanı akışını test edin

`src/test/java/com/example/demo/ProductSearchApplicationTests.java` dosyasını oluşturun:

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

Testleri çalıştırın:

```bash
mvn test
```

## ▶️ Adım 4: Çalıştırın ve sorgulayın

Uygulamayı başlatın ve ardından başka bir terminal kullanın:

```bash
mvn spring-boot:run
```

```bash
curl -G 'http://localhost:8080/products' \
  --data-urlencode 'name=java' --data-urlencode 'status=ACTIVE' \
  --data-urlencode 'minPrice=20' --data-urlencode 'size=10'
```

Yanıtta `Java Handbook` adlı tek bir öğe ve `totalElements: 1` bulunur. Joker karakteri düz metin olarak eşleştirmek için `--data-urlencode 'name=%'` deneyin veya HTTP 400 almak için `minPrice=30` ve `maxPrice=10` isteyin. Geçersiz sayı ve enum dönüşümleri de 400 döndürür. Süreci Ctrl+C ile durdurun; bellek içi veritabanı silinir. İşiniz bitince proje dizinini kaldırın.

## 🌟 Güvenlik ve operasyon sınırları

Specification'lar yetkilendirme değildir: gerçek verileri sunmadan önce kimlik doğrulama ve doğrulanmış kullanıcıdan türetilen zorunlu tenant/sahiplik koşulu ekleyin. İstemciden keyfi entity yolları, sıralama alanları veya ham sorgu parçaları kabul etmeyin. Bu örnek filtreleri ve sıralamayı kodda sınırlar, sayfa boyutu ve derinliğine üst sınır koyar ve aralıkları doğrular; üretim API'leri ayrıca uygun istek sınırlarına, gözlemlenebilirliğe, hata yönetimine ve ortama özgü veritabanı kimlik bilgilerine ihtiyaç duyar. Hassas arama değerlerini loglamayın.

Gerçek veri kümelerinde üretilen SQL'i ve sorgu planlarını hedef veritabanında inceleyin. Başında joker karakter bulunan ve `lower(...)` kullanan aramalar sıradan bir indeksi kullanamayabilir; sayma sorguları ve büyük offset değerleri de maliyetli olabilir. İndeksleri veya arama stratejisini varsayımsal performans sonuçlarına değil, ölçülen iş yüküne ve veritabanı davranışına göre seçin. Derleyicinin kontrol ettiği alan adları için metin tabanlı yollar yerine JPA statik metamodelini değerlendirin.

### Kaynaklar

- [Spring Data JPA Specifications](https://docs.spring.io/spring-data/jpa/reference/jpa/specifications.html)
- [Spring Boot Maven plugin](https://docs.spring.io/spring-boot/maven-plugin/)
- [Spring Data JPA paging and sorting](https://docs.spring.io/spring-data/jpa/reference/repositories/query-methods-details.html)

---

## 🏁 Sonuç

İsteğe bağlı JPA koşullarını birleştiren, sınırlandırılmış bir ürün araması geliştirdiniz ve test ettiniz. Gerçek verilere uygulamadan önce yetkilendirmeyi zorunlu kılın ve sorgu planlarını gerçekten kullanacağınız veritabanında değerlendirin.
