---
title: 'Spring Boot ile API Versiyonlama'
publishedDate: '2026-11-30'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'Bir istek başlığıyla iki Spring MVC uç nokta versiyonu oluşturup test edin; versiyon hatalarını, önbelleği ve güvenlik sınırlarını inceleyin.'
thumbnail: '/images/spring-boot-api-versioning-thumbnail.webp'
topics:
  - id: spring-boot
    name: Spring Boot
    color: green
  - id: java
    name: Java
    color: red
---

Bir API, tüm istemcileri aynı gün geçiş yapmaya zorlamadan gelişebilir. Bu yazıda aynı URL üzerinde iki farklı yanıt sunacak ve istemciden versiyonu açıkça seçmesini isteyeceğiz.

## 🌟 Neler Oluşturacağız?

`API-Version` başlığını kullanan, iki sabit eşlemeye sahip küçük bir Spring MVC servisi çalıştıracağız. `1.0` versiyonu bir ad döndürür; `2.0` para birimini ekler. Eksik veya desteklenmeyen versiyonlar reddedilir. Örnek, Spring Framework `7.0.5` sürümünü yöneten Spring Boot `4.0.3` sürümünü hedefler; burada kullanılan `version` eşleme özelliği ve `configureApiVersioning`, Framework 7 özellikleridir ve Spring Boot 3 veya önceki sürümlere doğrudan uygulanamaz.

## 📋 Gereksinimler

- JDK 25, Maven 3.6.3 veya üzeri ve `curl`. Spring Boot 4.0.3 en az Java 17 gerektirir; başka bir JDK seçmeden önce uyumluluğunu kontrol edin.
- İlk derlemede Maven Central erişimi ve boş bir yerel `18080` portu.
- POSIX kabuğu olan bir terminal. Örnek veritabanı veya kimlik bilgisi gerektirmez.

## 🛠️ Adım 1: Projeyi Oluşturun

Boş bir `api-versioning` dizini oluşturup köküne `pom.xml` ekleyin. Üst POM, Spring Boot sürümünü `4.0.3` olarak sabitler ve MVC starter ile eklentinin sürümlerini yönetir.

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.0.3</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>api-versioning</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-webmvc</artifactId>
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

## 🛠️ Adım 2: Versiyonlamayı ve Controller Sınıfını Yapılandırın

`src/main/java/com/example/versioning/VersioningApplication.java` dosyasını oluşturun. Başlık çözümleyicisi MVC versiyonlamasını etkinleştirir; desteklenen versiyonlar controller eşlemelerinden belirlenir. Aşağıdaki eşlemeler sabittir: `1.0`, `2.0` ile otomatik olarak eşleşmez.

```java filename="VersioningApplication.java"
package com.example.versioning;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.config.annotation.ApiVersionConfigurer;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@SpringBootApplication
public class VersioningApplication {
    public static void main(String[] args) {
        SpringApplication.run(VersioningApplication.class, args);
    }
}

@Configuration
class WebConfiguration implements WebMvcConfigurer {
    @Override
    public void configureApiVersioning(ApiVersionConfigurer configurer) {
        configurer.useRequestHeader("API-Version");
    }
}

@RestController
@RequestMapping("/products/42")
class ProductController {
    record ProductV1(long id, String name) {}
    record ProductV2(long id, String name, String currency) {}

    @GetMapping(version = "1.0")
    ResponseEntity<ProductV1> v1() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new ProductV1(42, "Notebook"));
    }

    @GetMapping(version = "2.0")
    ResponseEntity<ProductV2> v2() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(new ProductV2(42, "Notebook", "USD"));
    }
}
```

`1.0` ve `2.0` yanıtları bilerek farklı tutulmuştur. `1.0+` gibi bir temel versiyon eşlemesinin kuralları farklıdır ve istenen versiyonun yine de desteklenmesi gerekir. Ayrıntılar için [Spring MVC versiyonlama](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-config/api-version.html) ve [eşleme](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-requestmapping.html) belgelerine bakın.

## ▶️ Adım 3: Yerelde Çalıştırın

Proje kökünden servisi yalnızca yerel arayüze bağlayarak başlatın:

```bash
mvn spring-boot:run -Dspring-boot.run.arguments='--server.address=127.0.0.1 --server.port=18080'
```

Başlangıç mesajını bekleyin. Maven bağımlılıkları indiremiyorsa ağ erişimini kontrol edin; port kullanımdaysa başka bir port seçip aşağıdaki komutları güncelleyin. Bu terminali açık bırakın.

## 🧪 Adım 4: Versiyonları ve Hataları Doğrulayın

Başka bir terminalde her versiyonu isteyin:

```bash
curl -i -H 'API-Version: 1.0' http://127.0.0.1:18080/products/42
curl -i -H 'API-Version: 2.0' http://127.0.0.1:18080/products/42
```

İki yanıtın da durumu `200`, başlığı ise `Cache-Control: no-store` olur. JSON gövdeleri sırasıyla şöyledir:

```json
{ "id": 42, "name": "Notebook" }
```

```json
{ "id": 42, "name": "Notebook", "currency": "USD" }
```

Reddedilen istekleri ve farklı bir URL'yi kontrol edin:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:18080/products/42
curl -s -o /dev/null -w '%{http_code}\n' -H 'API-Version: 3.0' http://127.0.0.1:18080/products/42
curl -s -o /dev/null -w '%{http_code}\n' -H 'API-Version: 1.0' http://127.0.0.1:18080/missing
```

Beklenen durumlar sırasıyla `400`, `400` ve `404` değerleridir. Eksik başlık ve desteklenmeyen versiyon aynı `400` durumunu döndürse de farklı hatalardır; varsayılan hata gövdesini kararlı bir açık sözleşme olarak kabul etmeyin. İstemcilerin belgelenmiş bir hata biçimine ihtiyacı varsa açık hata işleme ve entegrasyon testleri ekleyin.

## 🛠️ Adım 5: İstemci Geçişini ve Temizliği Planlayın

Her iki yanıt şemasını yayınlayın, `1.0` için kullanım sonu tarihini duyurun, versiyon kullanımını izleyin ve kaldırmadan önce istemcileri taşıyın. URL yolu ve medya türü üzerinden versiyonlama da seçeneklerdir; tek bir sözleşme seçin ve gerçek ağ geçidiniz üzerinden test edin. Başlığa göre seçim, önbellek yapılandırması gerektirir: bu örnek başarılı yanıtlarda `no-store` gönderir. Daha sonra önbellek açarsanız ilgili tüm önbellekleri `API-Version` değerini ayırt edecek şekilde yapılandırın ve uygun bir `Vary: API-Version` başlığı gönderin; hata yanıtlarını ve aracı sistemleri de doğrulayın.

Örnekte kimlik doğrulama, yetkilendirme, TLS, hız sınırlama veya girdiye bağlı veri yoktur. Yerel arayüze bağlanmak bu çalıştırmanın erişimini sınırlar, ancak versiyonlama bir güvenlik sınırı değildir. Gerçek ortamda bu kontrolleri ekleyip test edin, iki versiyonu da tutarlı biçimde koruyun ve örneği güvenilmeyen bir ağa açmayın. Yukarıdaki komutlar Java 25 ile yerelde test edildi; diğer JDK'lar, ağ geçitleri, önbellekler ve üretim güvenlik kontrolleri test edilmedi. İşlemi `Ctrl+C` ile durdurun; işiniz bitince `api-versioning` dizinini silebilirsiniz. Uzak kaynak oluşturulmaz.

---

## 🏁 Sonuç

İki açık Spring MVC API versiyonu oluşturup başarılı ve hatalı istekleri kontrol ettiniz. Bu sözleşmeyi benimsemeden önce istemcileriniz ve altyapınızla test edin ve eski versiyonlar için bir kullanım sonu politikası belirleyin.
