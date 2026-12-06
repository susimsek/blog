---
title: 'Spring Boot ve Liquibase ile Veritabanı Migration Yönetimi'
publishedDate: '2026-11-04'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Liquibase ile sürümlü veritabanı şeması yönetin, migration işlemlerini Spring Boot açılışında çalıştırın ve tekrar çalıştırmayı izole bir entegrasyon testiyle doğrulayın.'
thumbnail: '/images/spring-boot-liquibase-database-migrations-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'database'
    name: 'Veritabanı'
    color: 'cyan'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Bir uygulama değiştiğinde veritabanı şemasının da onunla birlikte değişmesi gerekir. SQL komutlarını elle uygulamak, hangi değişikliğin hangi ortama ulaştığını takip etmeyi zorlaştırır. Liquibase, migration değişikliklerini kodla birlikte saklar ve hangilerinin çalıştırıldığını takip eder.

## 🌟 Neler Yapacağız?

Dosya tabanlı bir H2 veritabanı başlatan, `customer` tablosunu oluşturan ve ikinci bir change set ile `status` sütununu ekleyen küçük bir Spring Boot uygulaması hazırlayacağız. Entegrasyon testi şemayı, varsayılan değeri ve migration işleminin tekrar çalıştırılmasını doğrulayacak. H2 örneği bağımsız çalıştırmamızı sağlar; aynı migration'ların üretim veritabanında çalışacağını kanıtlamaz.

Liquibase bir change set'i `id`, `author` ve changelog dosyasının yoluyla tanımlar. Çalıştırma geçmişini ve checksum değerlerini `DATABASECHANGELOG` tablosunda tutar; eş zamanlı Liquibase işlemlerini koordine etmek için `DATABASECHANGELOGLOCK` kullanır. Bir change set paylaşılan bir ortama ulaştıktan sonra kendisini ve dosya yolunu değişmez kabul edin: eskisini düzenlemek yerine yeni bir change set ekleyin. Checksum hatası, değerleri sorgulamadan temizleme değil araştırma işaretidir.

Starter yapılandırıldığında Spring Boot, Liquibase'i uygulama açılışında ve testlerden önce çalıştırır. Varsayılan changelog konumu `db/changelog/db.changelog-master.yaml` dosyasıdır; örnekte konumu açıkça belirtiyoruz. [Spring Boot veritabanı başlatma rehberine](https://docs.spring.io/spring-boot/how-to/data-initialization.html) ve [Liquibase changelog belgelerine](https://docs.liquibase.com/concepts/changelogs/home.html) bakabilirsiniz.

## 📋 Gereksinimler

- JDK 17 veya üzeri ve Maven 3.6.3 veya üzeri. Örnek, Spring Boot 4.1.1 ve onun yönettiği bağımlılık sürümlerini kullanır.
- Boş bir çalışma dizini ve Maven bağımlılıkları için ağ erişimi. Komutları bu dizinde çalıştırın.
- Temel Java, SQL ve Maven bilgisi. Ayrı bir veritabanı sunucusu gerekmez.

## 🛠️ Adım 1: Maven Projesini Oluşturun

Proje kökünde `pom.xml` oluşturun. JDBC starter bağlantı havuzunu ve `JdbcTemplate` bileşenini sağlar; Liquibase starter changelog'u çalıştırır; H2 yerel veritabanıdır. JPA şema üretimi veya `schema.sql` kullanılmaz.

```xml filename="pom.xml"
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.1.1</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>liquibase-demo</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-jdbc</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-liquibase</artifactId>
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

`src/main/java/com/example/migrations/MigrationApplication.java` dosyasını oluşturun:

```java filename="MigrationApplication.java"
package com.example.migrations;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class MigrationApplication {
    public static void main(String[] args) {
        SpringApplication.run(MigrationApplication.class, args);
    }
}
```

## 🛠️ Adım 2: Yerel Veritabanını Yapılandırın

`src/main/resources/application.yaml` dosyasını oluşturun:

```yaml filename="application.yaml"
spring:
  datasource:
    url: jdbc:h2:file:./data/catalog
    username: sa
    password: ''
  liquibase:
    change-log: classpath:db/changelog/db.changelog-master.yaml
```

Bu yerel veritabanı, işlem çalışma dizinine göre `data/` altında kalıcı olarak saklanır. Boş parolalı `sa` hesabı yalnızca bu izole örnek içindir. Hesabı dışarıya açmayın veya bu bilgileri paylaşılan ortamlarda kullanmayın. Gerçek bir veritabanında uygun JDBC sürücüsünü ve URL'yi kullanın, kimlik bilgilerini bir gizli bilgi yöneticisinden sağlayın, ağ erişimini kısıtlayın ve migration hesabına yalnızca gerekli yetkileri verin. Ayrı bir migration görevi veya Liquibase datasource'u, DDL yetkilerini uygulamanın çalışma zamanı hesabından uzak tutabilir.

## 🛠️ Adım 3: Sürümlü Değişiklikleri Tanımlayın

`src/main/resources/db/changelog/db.changelog-master.yaml` dosyasını oluşturun:

```yaml filename="db.changelog-master.yaml"
databaseChangeLog:
  - changeSet:
      id: '001-create-customer'
      author: example
      changes:
        - createTable:
            tableName: customer
            columns:
              - column:
                  name: id
                  type: bigint
                  constraints:
                    primaryKey: true
                    nullable: false
              - column:
                  name: email
                  type: varchar(255)
                  constraints:
                    nullable: false
                    unique: true
  - changeSet:
      id: '002-add-status'
      author: example
      changes:
        - addColumn:
            tableName: customer
            columns:
              - column:
                  name: status
                  type: varchar(20)
                  defaultValue: ACTIVE
                  constraints:
                    nullable: false
```

İkinci değişiklik, veritabanı varsayılan değerine sahip ve null kabul etmeyen bir sütun ekler. Örnekte `status` belirtilmeden eklenen kayıtlar `ACTIVE` değerini alır. Mevcut bir üretim tablosunda dağıtımdan önce hedef veritabanının mevcut satırları, varsayılan değerleri, kilitleri ve uzun süren DDL işlemlerini nasıl ele aldığını doğrulayın. Önce null kabul eden sütunu eklemek, verileri doldurmak ve kısıtı sonra uygulamak daha güvenli olabilir. H2 davranışının başka bir veritabanıyla aynı olduğunu varsaymayın.

Proje büyüdüğünde değişiklikleri dosyalara ayırıp ana changelog'dan sabit bir sırayla dahil edin. Mevcut yolları değiştirmeyin, üretilen SQL'i gerçek veritabanı için inceleyin ve sıfırdan kurulumun yanı sıra önceki şemanın bir kopyasından yükseltmeyi test edin. Liquibase açık varsayımları kontrol etmek için [precondition](https://docs.liquibase.com/concepts/changelogs/preconditions.html) desteği sunar; beklenmeyen bir şemayı sessizce migrate edilmiş olarak işaretlemeyin.

## ▶️ Adım 4: Uygulayın ve Tekrarlayın

Uygulamayı iki kez çalıştırın; her komutun tamamlanmasını bekleyin:

```bash
mvn spring-boot:run
mvn spring-boot:run
```

İlk çalıştırmada Liquibase iki change set'i uygular ve `DATABASECHANGELOG` tablosuna kaydeder. İkinci çalıştırmada her iki kaydı da bulur ve yeni bir change set uygulamaz. Bu bir web uygulaması olmadığı için açılışın ardından kapanır. Başarısız bir migration açılışı da başarısız kılmalıdır; tekrar denemeden önce özellikle DDL işlemleri tam olarak transaction içinde çalışmayan veritabanlarında hatayı ve veritabanının durumunu inceleyin.

## 🧪 Adım 5: Şemayı ve Tekrar Çalıştırmayı Test Edin

`src/test/java/com/example/migrations/MigrationApplicationTest.java` dosyasını oluşturun. Test, Adım 4'teki dosya tabanlı veritabanını değil bellek içi bir H2 veritabanını kullanır. Spring'i başlatır, iki geçmiş kaydını kontrol eder, durum belirtmeden bir müşteri ekler ve Liquibase'i aynı veritabanında yeniden çalıştırır.

```java filename="MigrationApplicationTest.java"
package com.example.migrations;

import static org.assertj.core.api.Assertions.assertThat;

import liquibase.integration.spring.SpringLiquibase;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:migrationtest;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa",
    "spring.datasource.password="
})
class MigrationApplicationTest {
    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    SpringLiquibase liquibase;

    @Test
    void appliesChangesAndDoesNotReapplyThem() throws Exception {
        assertThat(jdbc.queryForObject(
            "select count(*) from DATABASECHANGELOG", Integer.class)).isEqualTo(2);

        jdbc.update("insert into customer (id, email) values (?, ?)", 1L, "ada@example.test");
        assertThat(jdbc.queryForObject(
            "select status from customer where id = ?", String.class, 1L)).isEqualTo("ACTIVE");

        liquibase.afterPropertiesSet();

        assertThat(jdbc.queryForObject(
            "select count(*) from DATABASECHANGELOG", Integer.class)).isEqualTo(2);
        assertThat(jdbc.queryForObject(
            "select count(*) from customer", Integer.class)).isEqualTo(1);
    }
}
```

Testi çalıştırın:

```bash
mvn test
```

Maven bir başarılı test bildirmelidir. Bu test yeni bir H2 şemasını ve tekrar çalıştırmanın değişiklik yapmadığını doğrular; önceden müşteri satırları içeren bir yükseltmeyi veya üretim veritabanının kilit ve SQL davranışını doğrulamaz. Bir migration'a güvenmeden önce CI ortamına yükseltme testi ve gerçek veritabanı motoruyla çalışan bir test ekleyin.

## 🛠️ Adım 6: Dağıtımı ve Kurtarmayı Planlayın

Tek bir şema yönetim yöntemi kullanın: bu migration'ları Hibernate'in otomatik şema değişiklikleriyle veya ayrıca çalışan `schema.sql` başlatmasıyla birleştirmeyin. Kademeli dağıtımlarda değişiklikleri uygulamanın hem eski hem yeni sürümleriyle uyumlu tutun; eski sütunları ancak tüm tüketiciler geçiş yaptıktan sonra kaldırın. Birden fazla uygulama örneği birlikte başlıyorsa ayrı bir migration görevi değerlendirin; Liquibase kilidi Liquibase işlemlerini koordine eder, ancak uygulama uyumluluğu ve DDL kilidi risklerini ortadan kaldırmaz.

Dağıtımdan önce rollback SQL'ini ve veri kaybı sonuçlarını inceleyin. Liquibase bazı değişiklik türleri için rollback üretebilir, ancak hepsi için üretemez; bir sütunu veya tabloyu silen rollback kaybolan verileri geri getiremez. Hedef veritabanında kurtarma prosedürünü ve yedekleri test edin. Şemayı geri almak veri kaybına yol açacaksa ileriye dönük düzeltici bir migration tercih edin. Kullandığınız sürüm ve dağıtım süreci için [Liquibase rollback rehberine](https://docs.liquibase.com/commands/rollback/rollback.html) bakın.

Yerel örneği kaldırmak için veritabanını kullanan tüm işlemleri durdurun, ardından yalnızca örnek projenin `data/` ve Maven `target/` dizinlerini silin. Bu işlem örnek veritabanını ve geçmişini kalıcı olarak siler; paylaşılan veya üretim veritabanlarında uygulamayın.

---

## 🏁 Sonuç

Uygulama artık takip edilen iki şema değişikliğini uyguluyor ve tekrar çalıştırmanın bunlara dokunmadığını doğruluyor. Bu yaklaşımı üretimde kullanmadan önce yükseltme ve kurtarma yolunu gerçek veritabanı motorunda, gerçekçi veri ve yetkilerle test edin.
