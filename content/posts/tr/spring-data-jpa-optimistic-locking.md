---
title: 'Spring Data JPA ile @Version ve İyimser Kilitleme'
publishedDate: '2026-11-03'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'JPA sürüm alanıyla kayıp güncellemeleri önleyin, entegrasyon testinde eski veriyi yakalayın ve çakışmaları transaction sınırında yönetin.'
thumbnail: '/images/spring-data-jpa-optimistic-locking-thumbnail.webp'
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

İki istek aynı satırı okuyup farklı değişiklikler kaydedebilir. Eşzamanlılık kontrolü yoksa daha sonra yapılan kayıt, önceki değişikliği silebilir. JPA `@Version` alanı, verinin okunmasından sonra satırın değiştiğini persistence sağlayıcısının fark etmesini sağlar.

## 🌟 Sürüm Alanı Neyi Korur?

Sürüm alanı olan bir entity güncellenirken sağlayıcı, okuduğu sürümü veritabanındaki sürümle karşılaştırır ve güncelleme başarılıysa sürümü ilerletir. Mantıksal olarak üretilen SQL aşağıdakine benzer; gerçek SQL ve ilk sürüm değeri sağlayıcıya bağlıdır:

```sql
update products set name = ?, version = ? where id = ? and version = ?;
```

Başka bir transaction satırı daha önce değiştirdiyse eski sürüm artık eşleşmez. Böylece yeni veri sessizce ezilmek yerine yazma işlemi başarısız olur. Kontrol, sürümlenmiş silme işlemleri için de geçerlidir. Yalnızca sürümlenmiş entity'yi korur; işlemdeki tüm satırları veya iş kurallarını korumaz. Gerektiğinde veritabanı kısıtları, izolasyon ya da farklı bir kilitleme stratejisi de kullanılmalıdır.

## 📋 Gereksinimler

- JDK 17 veya üzeri ve Maven 3.6.3 veya üzeri; Maven Central erişimi.
- Temel Java, Spring transaction ve ilişkisel veritabanı bilgisi.
- Bu bağımsız örnek Spring Boot 3.5.16, Spring Data JPA, Hibernate ve bellek içi H2 veritabanı kullanır. HTTP endpoint'i veya harici veritabanı yoktur.

## 🛠️ Adım 1: Projeyi Oluşturun

Boş bir dizin oluşturun ve bu eksiksiz Maven yapılandırmasını `pom.xml` dosyasına ekleyin:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.example</groupId>
  <artifactId>optimistic-locking</artifactId>
  <version>1.0.0</version>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.16</version>
    <relativePath/>
  </parent>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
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
</project>
```

Uygulama sınıfını `src/main/java/com/example/locking/LockingApplication.java` konumuna ekleyin:

```java filename="LockingApplication.java"
package com.example.locking;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class LockingApplication {
    public static void main(String[] args) {
        SpringApplication.run(LockingApplication.class, args);
    }
}
```

Yerel veritabanı ayarlarını `src/main/resources/application.properties` dosyasına yazın:

```properties filename="application.properties"
spring.datasource.url=jdbc:h2:mem:lockingdb;DB_CLOSE_DELAY=-1
spring.datasource.username=sa
spring.datasource.password=
spring.jpa.hibernate.ddl-auto=create-drop
```

Bu ayarlar yalnızca geçici yerel örnek içindir: veritabanı bellektedir, yerel H2 kullanıcısının parolası yoktur ve Hibernate şemayı oluşturup siler. Bunları paylaşılan veya üretim veritabanında kullanmayın. Orada erişim kontrolleri, güvenli kimlik bilgisi yönetimi ve sürüm sütunu için gözden geçirilmiş bir migration kullanın.

## 🛠️ Adım 2: Sürümlü Entity ve Repository Ekleyin

`src/main/java/com/example/locking/Product.java` dosyasını oluşturun:

```java filename="Product.java"
package com.example.locking;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.util.Objects;

@Entity
@Table(name = "products")
public class Product {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Version
    @Column(nullable = false)
    private Long version;

    @Column(nullable = false)
    private String name;

    protected Product() {}

    public Product(String name) {
        rename(name);
    }

    public void rename(String name) {
        this.name = Objects.requireNonNull(name);
    }

    public Long getId() { return id; }
    public Long getVersion() { return version; }
    public String getName() { return name; }
}
```

Başka bir paketteki benzer isimli annotation yerine `jakarta.persistence.Version` kullanın. Null alabilen `Long` tipi, Spring Data'nın kaydedilmemiş entity'yi tanımasına da yardımcı olur. Sürüm sağlayıcı tarafından yönetilir; uygulama kodunda sürümü ayarlamayın veya artırmayın. Gerçek bir şema migration'ı, mevcut satırlar için null olmayan sürüm değerini tüm yazıcılarla koordineli biçimde sağlamalıdır.

`src/main/java/com/example/locking/ProductRepository.java` dosyasını oluşturun:

```java filename="ProductRepository.java"
package com.example.locking;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ProductRepository extends JpaRepository<Product, Long> {}
```

## 🧪 Adım 3: Eski Veriyle Güncelleme Çakışmasını Oluşturun

`src/test/java/com/example/locking/OptimisticLockingTest.java` dosyasını oluşturun. Aşağıdaki her `TransactionTemplate` çağrısı kendi transaction'ını başlatıp tamamlar. Bu nedenle iki okuma da detached snapshot üretir; thread zamanlamasına veya beklemeye gerek yoktur.

```java filename="OptimisticLockingTest.java"
package com.example.locking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest
class OptimisticLockingTest {
    @Autowired ProductRepository products;
    @Autowired PlatformTransactionManager transactionManager;

    @Test
    void staleSnapshotCannotOverwriteCommittedChange() {
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        Long id = tx.execute(status -> products.saveAndFlush(new Product("Original")).getId());

        Product first = tx.execute(status -> products.findById(id).orElseThrow());
        Product stale = tx.execute(status -> products.findById(id).orElseThrow());
        assertThat(first.getVersion()).isEqualTo(stale.getVersion());

        first.rename("First update");
        tx.executeWithoutResult(status -> products.saveAndFlush(first));

        stale.rename("Stale update");
        assertThatThrownBy(() -> tx.executeWithoutResult(status -> products.saveAndFlush(stale)))
                .isInstanceOf(OptimisticLockingFailureException.class);

        Product stored = tx.execute(status -> products.findById(id).orElseThrow());
        assertThat(stored.getName()).isEqualTo("First update");
        assertThat(stored.getVersion()).isGreaterThan(stale.getVersion());
    }
}
```

Proje dizininde çalıştırın:

```bash
mvn test
```

Beklenen sonuç: bir test başarılı olur. İlk güncelleme commit edilir, eski snapshot ile yapılan kayıt Spring `OptimisticLockingFailureException` hatası üretir ve yeni bir okuma daha yüksek sürümle birlikte `First update` değerini döndürür. `saveAndFlush`, bekleyen SQL'in çağrı dönmeden çalıştırılmasını sağlar, ancak flush commit değildir. Detached entity için sağlayıcı eski sürümü `merge`, flush veya commit sırasında fark edebilir; belirli bir ana veya hata mesajına bağlı kalmayın. Spring, desteklenen sınırlarda persistence hatalarını dönüştürür; doğrudan JPA kullanan kod `jakarta.persistence.OptimisticLockException` veya transaction düzeyinde sarmalanmış bir hata görebilir.

Test JVM'i kapandığında bellek içi veritabanı kaybolur. İhtiyacınız kalmadığında örnek proje dizinini silebilirsiniz.

## 🛠️ Adım 4: İstekler Arasındaki Çakışmaları Yönetin

Bir düzenleme formunda veya API'de, ilk okumada alınan sürümü önerilen değişikliklerle birlikte geri gönderin. Servis yalnızca güncel entity'yi yeniden yükleyip eski istemci isteğini sürümü karşılaştırmadan uygularsa bu yüklemeden önce oluşan çakışmayı kaçırabilir. Gönderilen sürümü yüklenen sürümle karşılaştırın ve aynı transaction içinde güncelleyin; JPA sürüm kontrolü karşılaştırma ile flush arasındaki eşzamanlı yazmayı da yakalar. İstemci girdisine güvenmeyin ve sürüm değerinden bağımsız olarak yetki kontrolü yapın.

Çakışmayı başarısız transaction'ın dışında yakalayın ve API sözleşmenize göre HTTP 409 veya 412 gibi bir çakışma yanıtı döndürün. İstemcinin veriyi yeniden yükleyip değişiklikleri uzlaştırmasını sağlayın. Rollback için işaretlenmiş transaction'ı kullanmaya devam etmeyin. Yalnızca tekrarlanması güvenli işlemleri yeniden deneyin: yeni transaction başlatın, veriyi yeniden okuyun, iş kurallarını tekrar değerlendirin ve deneme sayısını sınırlayın; harici yan etkileri tekrarlamaktan kaçının. Kullanıcının eski düzenlemesini körü körüne uygulamak başka birinin değişikliklerini yine silebilir.

JPQL veya Criteria toplu güncellemeleri ve native SQL, normal entity düzeyindeki iyimser kilitleme kontrollerini atlar ve yönetilen entity'leri eski durumda bırakabilir. Böyle bir yazıcı bu protokole katılıyorsa beklenen sürümü açıkça kontrol edip atomik olarak artırın, etkilenen satır sayısını inceleyin ve persistence context'i yönetin; tüm yazıcılar aynı kurallara uymalıdır. Tek bir `@Version` alanı, satırlar arası iş kurallarını veya ilgisiz sürümsüz entity'leri korumaz. Eşzamanlılığı üretimdeki veritabanı ve izolasyon seviyesiyle de test edin; davranış H2'den farklı olabilir.

Ayrıntılar için [Jakarta Persistence iyimser kilitleme tanımına](https://jakarta.ee/specifications/persistence/3.2/jakarta-persistence-spec-3.2#optimistic-locking) ve [Spring Data JPA transaction belgelerine](https://docs.spring.io/spring-data/jpa/reference/jpa/transactions.html) bakın.

---

## 🏁 Sonuç

Örnekte sağlayıcının yönettiği sürüm alanı eski bir güncellemeyi reddediyor ve commit edilmiş değerin korunduğu doğrulanıyor. Mevcut bir sisteme geçmeden önce sürüm sütunu migration'ını ve çakışma politikasını tüm yazıcılarla koordine edin; gerçek veritabanında test edin.
