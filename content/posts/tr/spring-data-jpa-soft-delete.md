---
title: 'Spring Data JPA ile Soft Delete'
publishedDate: '2026-12-03'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'Spring Data JPA ile Hibernate soft delete özelliğini kullanın, saklanan satırları doğrulayın ve bir kaydı veritabanında geri yükleyin.'
thumbnail: '/images/spring-data-jpa-soft-delete-thumbnail.webp'
topics:
  - id: spring-boot
    name: Spring Boot
    color: green
  - id: spring-data
    name: Spring Data
    color: yellow
  - id: jpa
    name: JPA
    color: blue
  - id: java
    name: Java
    color: red
---

Bir kaydı silmek her zaman onu hemen yok etmek anlamına gelmez. Soft delete, satırı belirlenen saklama süresi boyunca veritabanında tutarken normal uygulama sorgularından gizler.

## 🌟 Neler Yapacağız?

Hibernate'in `@SoftDelete` anotasyonunu kullanan küçük bir Spring Data repository oluşturacak; silmeyi, kayıt bulunamaması hatasını ve açık bir geri yüklemeyi test edeceğiz. Hibernate'e özgü bu anotasyon taşınabilir JPA özelliği değildir; Hibernate yükseltilirken davranışı doğrulanmalıdır.

## 📋 Gereksinimler

- JDK 17 veya 21 ve Maven 3.6.3 ya da üzeri.
- Boş bir yerel dizin, Maven bağımlılıkları için ağ erişimi ve temel Java ile SQL bilgisi.
- Spring Boot `3.4.5`, aşağıdaki bağımlılıkların sürümlerini yönetir; bunlar arasında Spring Data JPA `3.4.5`, Hibernate ORM `6.6.13.Final` ve H2 `2.3.232` bulunur. H2 bellekte çalışır; harici veritabanı veya kimlik bilgisi gerekmez.

## 🛠️ Adım 1: Projeyi Oluşturun

Proje kökünde `pom.xml` dosyasını oluşturun:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.4.5</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>soft-delete-demo</artifactId>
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

`src/main/java/com/example/softdelete/DemoApplication.java` dosyasını oluşturun:

```java filename="DemoApplication.java"
package com.example.softdelete;

import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class DemoApplication {
}
```

Bu sınıf repository testinin yapılandırmasını sağlar; örnekte HTTP sunucusu veya herkese açık API yoktur.

## 🛠️ Adım 2: Entity ve Repository Tanımlayın

`src/main/java/com/example/softdelete/Note.java` dosyasını oluşturun:

```java filename="Note.java"
package com.example.softdelete;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.SoftDelete;

@Entity
@Table(name = "notes")
@SoftDelete
public class Note {
  @Id
  @GeneratedValue
  private Long id;

  private String title;

  protected Note() {}

  public Note(String title) {
    this.title = title;
  }

  public Long getId() {
    return id;
  }
}
```

`src/main/java/com/example/softdelete/NoteRepository.java` dosyasını oluşturun:

```java filename="NoteRepository.java"
package com.example.softdelete;

import org.springframework.data.jpa.repository.JpaRepository;

public interface NoteRepository extends JpaRepository<Note, Long> {
}
```

Varsayılan `DELETED` stratejisinde Hibernate Boolean türündeki `deleted` göstergesini yönetir: `false` görünür, `true` silinmiş demektir. Yönetilen bir entity silindiğinde gösterge güncellenir; normal Hibernate entity sorguları silinmiş satırları dışlar. Burada gösterge bir Java alanına eşlenmez. Ayrıntılar için [Hibernate 6.6 soft delete kılavuzuna](https://docs.hibernate.org/orm/6.6/userguide/html_single/Hibernate_User_Guide.html#soft-delete) bakın.

## 🧪 Adım 3: Silme, Eksik Kayıt ve Geri Yüklemeyi Test Edin

`src/test/java/com/example/softdelete/NoteRepositoryTest.java` dosyasını oluşturun:

```java filename="NoteRepositoryTest.java"
package com.example.softdelete;

import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DataJpaTest
class NoteRepositoryTest {
  @Autowired NoteRepository notes;
  @Autowired EntityManager entityManager;
  @Autowired JdbcTemplate jdbc;

  @Test
  void deleteAndRestore() {
    Note note = notes.saveAndFlush(new Note("Keep for review"));
    Long id = note.getId();

    notes.delete(note);
    notes.flush();
    entityManager.clear();

    assertThat(notes.findById(id)).isEmpty();
    assertThat(notes.findAll()).isEmpty();
    assertThat(jdbc.queryForObject(
        "select deleted from notes where id = ?", Boolean.class, id)).isTrue();

    assertThatThrownBy(() -> notes.findById(id)
        .orElseThrow(() -> new IllegalArgumentException("Note not found")))
        .isInstanceOf(IllegalArgumentException.class)
        .hasMessage("Note not found");

    int restored = jdbc.update(
        "update notes set deleted = false where id = ? and deleted = true", id);
    assertThat(restored).isEqualTo(1);
    assertThat(jdbc.update(
        "update notes set deleted = false where id = ? and deleted = true", id))
        .isZero();
    entityManager.clear();
    assertThat(notes.findById(id)).isPresent();
  }
}
```

Proje kökünden çalıştırın:

```bash
mvn test
```

Beklenen sonuç bir başarılı test ve `BUILD SUCCESS` çıktısıdır. Girdi, başlığı `Keep for review` olan bir nottur; silmeden sonra JPA okumaları notu bulamaz, doğrudan SQL ise `deleted = true` görür. Bulunmayan veya zaten silinmiş kayıt için örnekteki istisna oluşur. Geri yükleme bir satırı günceller; tekrarlandığında sıfır satır güncellenir. Gerçek bir serviste sıfır sonucunu API sözleşmesine göre bulunamadı veya çakışma olarak ele alın. `flush()` bekleyen değişiklikleri yazar; `clear()` persistence context'in eski yönetilen durumu döndürmesini önler.

## 🛠️ Adım 4: Operasyonel Sınırları Planlayın

:::warning
Native SQL ve JDBC, Hibernate'in görünürlük kısıtını atlar. Soft delete; erişim kontrolü, şifreleme, denetim günlüğü veya yasal silme garantisi değildir.
:::

Gereken sorgulara açıkça `deleted = false` koşulu ekleyin, veritabanı erişimini kısıtlayın ve geri yükleme ile kalıcı silmeyi ayrı ayrı yetkilendirin. Testteki doğrudan güncelleme örnek amaçlıdır; dışa açılmış bir yönetim endpoint'i değildir.

Toplu silme, cascade işlemleri, ilişkiler, önbellekler, eşzamanlılık ve diğer veritabanı dialect'leri için ayrı entegrasyon testleri gerekir; her işlemin burada gösterilen tek entity yolunu izlediğini varsaymayın. Canlı ortam geçişinde mevcut satırlara gösterge güvenle eklenip doldurulmalı, saklama ve kalıcı silme politikası belirlenmeli ve geri yüklemeden önce benzersizlik çakışmaları ele alınmalıdır. Silinen satırları da kapsayan bir unique constraint yeniden kullanımı engelleyebilir; kısmi indeksler ve sözdizimi veritabanına özgüdür. Harici güncellemelerde etkilenen persistence context ve önbellekleri temizleyin.

Test transaction'ı geri alınır ve test süreci bittiğinde bellekteki veritabanı kaybolur. Yerel projeyi kaldırmak için dizinden çıktıktan sonra oluşturduğunuz dizini silin; temizlenecek harici kaynak yoktur.

---

## 🏁 Sonuç

Hibernate soft delete göstergesini eşlediniz, gizlenen ve saklanan satırları doğruladınız ve açık bir güncellemeyle kaydı geri yüklediniz. Bu yaklaşımı uygulamada kullanmadan önce sorguları ve yaşam döngüsü kurallarını gerçek veritabanı ve güvenlik modeliyle test edin.
