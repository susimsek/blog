---
title: 'Spring Data JPA ile N+1 Sorgularını Çözmek'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Hibernate ile N+1 sorgularını yeniden oluşturun; JOIN FETCH ve EntityGraph yaklaşımlarını eksiksiz bir Spring Data JPA testiyle karşılaştırın.'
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

Bir repository çağrısı zararsız görünebilir; ancak sonuçlara erişirken her satır için ayrı sorgu çalışabilir. N+1 problemi, bir sorgunun N ana varlığı yüklemesi ve sonraki sorguların ilişkili verileri getirmesidir. Bu davranışı yeniden oluşturup bir işlemin ihtiyaç duyduğu verileri yüklemek için iki yöntemi karşılaştıracağız.

## 🌟 İşleme Uygun Yükleme Planını Seçin

İlişkili verilere her zaman ihtiyaç duyulmuyorsa tembel yükleme yararlıdır; tek başına hata değildir. Sorun, bir döngünün her ana varlığın ilişkisini ayrı ayrı yüklemesiyle ortaya çıkar. Bu örnekte başlangıçta yüklenmemiş üç ayrı sipariş koleksiyonu için bir sipariş sorgusu ve üç koleksiyon sorgusu çalışır. Farklı ilişkiler, önbellek, toplu yükleme ve sağlayıcılar sorgu sayısını değiştirebilir.

`JOIN FETCH`, yüklemeyi JPQL sorgusunda belirtir. Spring Data `@EntityGraph` ise bir repository metodunun ihtiyaç duyduğu alanları tanımlar. İkisi de yetkilendirmeyi veya bir API'nin döndürdüğü alanları değil, yüklemeyi etkiler. Belirli bir SQL biçimini varsaymak yerine ifadeleri ölçeceğiz.

## 📋 Gereksinimler

- JDK 17-25 ve Maven 3.6.3 veya üzeri. Örnek Spring Boot 3.5.16 ve Java 17 bayt kodunu sabitler; Spring Boot'un yönettiği Hibernate ve bellek içi H2 veritabanını kullanır.
- Java, Maven ve temel varlık ilişkileri hakkında bilgi. Yeni ve boş bir dizinde çalışın; harici veritabanı veya uygulama sunucusu gerekmez.

## 🛠️ Adım 1: Projeyi Oluşturun

Proje kökünde `pom.xml` oluşturun. Test bağımlılığı JUnit ve Spring'in JPA test desteğini sağlar; H2 yalnızca testte kullanılır. Bu, web uygulaması değil, test üzerinden çalışan bir örnektir.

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

Aşağıdaki sınıfı `src/main/java/com/example/nplusone/NPlusOneApplication.java` konumuna ekleyin. Bu sınıf test dilimine Spring Boot yapılandırmasını sağlar.

```java filename="NPlusOneApplication.java"
package com.example.nplusone;

import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class NPlusOneApplication {}
```

## 🛠️ Adım 2: Siparişleri ve Satırları Eşleyin

İki dosyayı da `src/main/java/com/example/nplusone/` altında oluşturun. Yabancı anahtarın sahibi satırdır; yardımcı metot ilişkinin iki tarafını günceller. Cascade bu örnekte siparişe özel satırlarla sınırlıdır.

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

`List.copyOf` çağrıldığında tembel koleksiyon yüklenir. Kalıcılık bağlamı açıkken, bir transaction içinde erişin; bağlam kapandıktan sonra yüklenmemiş bir ilişkiye erişmek `LazyInitializationException` oluşturabilir. Veri bu sınırın dışına çıkacaksa transaction içinde DTO'ya dönüştürün. Her şeyi eager yapmak veya Open Session in View'a güvenmek açık bir yükleme planının yerine geçmez ve ek sorguları gizleyebilir. JPA, tekil ilişkiler için lazy seçimini bir ipucu olarak değerlendirir; eager ilişkiler de ek sorgular üretebilir.

## 🛠️ Adım 3: Üç Repository Metodu Tanımlayın

`src/main/java/com/example/nplusone/PurchaseOrderRepository.java` dosyasını oluşturun:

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

Left fetch join, satırı olmayan siparişleri de korur; inner fetch join bunları dışlar. Koleksiyon join'i, eşleşen her satır için SQL sonucunda ana varlığın sütunlarını tekrarlar. Hibernate 6, fetch join kaynaklı yinelenen ana varlıkları bellekte ayıklar; buna rağmen veritabanı tüm join satırlarını aktarır. Bu örnekte Hibernate 6 üzerinde ana varlıkları tekilleştirmek için `distinct` gerekmez.

Spring Data'nın geçici grafiği varsayılan olarak `FETCH` kullanır: fetch-graph kurallarında listelenen alanlar eager, listelenmeyenler lazy kabul edilir; sağlayıcı izin verilen ek yüklemeleri yapabilir. `LOAD` ise listelenmeyen alanların eşleme varsayılanlarını korur. Grafik neyin yükleneceğini belirtir; tek SQL join'i veya tek ifade için taşınabilir bir garanti vermez. Kullandığınız sağlayıcının ve sorgunun SQL çıktısını inceleyin. Bkz. [Spring Data JPA entity graph belgeleri](https://docs.spring.io/spring-data/jpa/reference/jpa/query-methods.html#jpa.entity-graph) ve [Hibernate yükleme rehberi](https://docs.jboss.org/hibernate/orm/6.6/userguide/html_single/Hibernate_User_Guide.html#fetching).

## 🧪 Adım 4: Sorguları Ölçün

`src/test/java/com/example/nplusone/FetchPlanTest.java` dosyasını oluşturun. Test üç sipariş ekler: ikisi sırasıyla iki ve bir satırlıdır, üçüncüsü boştur. Hibernate istatistiklerini sıfırlamadan önce kalıcılık bağlamını flush ve clear eder; böylece ekleme sorguları ve zaten yönetilen varlıklar okuma sorgularını gizlemez.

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

Proje kökünde çalıştırın:

```bash
mvn test
```

Üç testin de geçmesi beklenir. Sabitlenmiş Hibernate/H2 kurulumunda temel yöntem dört, her iki yükleme stratejisi ise bir ifade hazırlar. `@DataJpaTest` SQL günlüğünde temel yöntemin ana sorgusu ve tekrarlanan satır sorguları görülür. `Statistics` Hibernate'e özgüdür ve session factory tarafından paylaşılır; bu nedenle sorgu sayısı testini eş zamanlı veritabanı işlemlerinden yalıtın. Test transaction'ı her testten sonra geri alınır; H2 veritabanı bellektedir. İşiniz bittiğinde örnek dizini silebilirsiniz.

## 🛠️ Adım 5: Sayfalama ve Daha Büyük Grafikleri Ele Alın

Yüklenen bir koleksiyon üzerinde offset ile sayfalama yapmaktan kaçının: join sonucu satırları ana varlık satırları değildir ve Hibernate tüm eşleşmeleri yükleyip bellekte sayfalama yapabilir. `hibernate.query.fail_on_pagination_over_collection_fetch=true` ayarıyla bu durumun hata vermesini sağlayın. Koleksiyon entity graph'ı join ile uygulanırsa aynı risk oluşabilir; üretilen SQL'i ve uyarıları inceleyin.

Bir ana varlık sayfasını eksiksiz alt verileriyle getirmek için önce kararlı ve benzersiz bir sırayla ana varlık ID'lerini sayfalayın; ardından ikinci sorguda bu ID'lere ait varlıkları ve alt verileri yükleyin. `IN` sıralamayı garanti etmediğinden uygulama kodunda ilk ID sırasını geri kurun, boş ID sayfasında ikinci sorguyu çalıştırmayın ve eş zamanlı değişiklikler önemliyse uygun transaction/izolasyon düzeyini kullanın. `Page` için ayrıca bir count sorgusu gerekebilir. Büyük koleksiyonlarda ayrı alt veri sorgusunu, DTO projeksiyonunu veya Hibernate batch/subselect yüklemesini değerlendirin; veritabanı parametre sınırlarını ve sorgu planlarını doğrulayın. Birden fazla koleksiyonu birleştirmek satırları çarpabilir; birden fazla bag ise `MultipleBagFetchException` oluşturabilir.

Yükleme planını değiştirmeden önce ve sonra SQL'i ve temsilî iş yüklerini ölçün. Üretimde hassas parametre değerlerini loglamayın veya ayrıntılı Hibernate istatistiklerini ayrım gözetmeden açmayın. Çok daha fazla satır ya da sütun taşıyan tek bir sorgu otomatik olarak daha hızlı değildir.

---

## 🏁 Sonuç

Test, bir koleksiyondaki N+1 yüklemesini görünür kılar ve boş sipariş dahil aynı veriler üzerinde iki yükleme planını doğrular. İşleme uygun planı seçin; ardından gerçek veritabanında SQL'i, satır hacmini, sayfalamayı ve transaction sınırlarını kontrol edin.
