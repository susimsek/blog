---
title: 'Spring Boot’ta Caffeine ile Yerel Önbellekleme'
publishedDate: '2026-10-03'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Spring Boot’a sınırlandırılmış Caffeine önbelleği ekleyin, erişime göre süre sonu belirleyin, servis okumalarını önbelleğe alıp güncelleme sonrasında girdileri silin.'
thumbnail: '/images/spring-boot-caffeine-local-cache-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'caching'
    name: 'Önbellekleme'
    color: 'brown'
---

Aynı referans verilerinin tekrar tekrar okunması veritabanına gereksiz yük ve gecikme ekleyebilir. Yerel bir Caffeine önbelleği, yakın zamandaki sonuçları tek bir Spring Boot süreci içinde yeniden kullanabilir. Bu rehberde önbellek boyutunu sınırlandıracak, etkin olmayan girdileri silecek ve ürün güncellendiğinde önbelleği temizleyeceğiz.

## 🌟 Ne Oluşturacaksınız?

Spring Boot önbellek soyutlaması, servis metotlarının neyi önbelleğe alacağını belirtmesini sağlar; Caffeine ise bellek içi uygulamayı sunar. Örnekte okumalar için `@Cacheable`, başarılı güncelleme sonrasında ise `@CacheEvict` kullanılır. Bu önbellek tek sürece özeldir; uygulama kopyaları arasındaki girdileri eşitlemez. Ayrıntılar için [Spring Boot önbellekleme belgesine](https://docs.spring.io/spring-boot/reference/io/caching.html) bakın.

## 📋 Gereksinimler

- Servisi ve ürün repository’si bulunan Spring Boot uygulaması ve Java 17 veya üzeri.
- Spring Boot bağımlılık yönetimini kullanan bir Maven projesi.
- Erişim bazlı süre sonunda girdilerin uzun süre eski kalabilmesi dahil, eski veriyi tolere eden bir ürün sorgusu.

## 🛠️ Adım 1: Önbellek Bağımlılıklarını Ekleyin

Mevcut projeye Spring önbellek starter’ını ve Caffeine’i ekleyin. Bu bağımlılıkların uyumlu sürümlerini ayrı ayrı belirlemek yerine Spring Boot parent veya BOM’un yönetmesine izin verin.

```xml filename="pom.xml"
<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-cache</artifactId>
  </dependency>
  <dependency>
    <groupId>com.github.ben-manes.caffeine</groupId>
    <artifactId>caffeine</artifactId>
  </dependency>
</dependencies>
```

Cache starter’ı Spring’in önbellek entegrasyonunu sağlar. Caffeine classpath’te bulunduğunda Boot, Caffeine tabanlı bir cache manager yapılandırabilir.

## 🛠️ Adım 2: Önbelleği Etkinleştirin

Uygulama bağlamında cache anotasyonlarını bir kez etkinleştirin. Anotasyonu metotlar arasında açıp kapatmak yerine bir yapılandırma veya uygulama sınıfında tutun.

```java filename="CacheConfiguration.java"
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableCaching
public class CacheConfiguration {
}
```

Spring bu anotasyonları proxy üzerinden uygular; bu nedenle bean dışından gelen çağrının anotasyonlu metoda proxy üzerinden ulaşması gerekir.

## 🛠️ Adım 3: Önbellek Adı, Boyut Sınırı ve Süre Sonu Belirleyin

Önbelleği başlangıçta tanımlayın ve sınırsız büyümeyi önlemek için Caffeine spec kullanın. `expireAfterAccess=600s`, on dakika boyunca okunmayan bir girdiyi siler; başarılı her okuma bu hareketsizlik aralığını yeniden başlatır.

```properties filename="application.properties"
spring.cache.cache-names=products
spring.cache.caffeine.spec=maximumSize=500,expireAfterAccess=600s
```

Boyut sınırı ve süre sonu farklı sorunları çözer: ilki önbelleğin tuttuğu girdi sayısını, ikincisi ise kullanılmayan girdinin yeniden kullanılabilir kalacağı süreyi sınırlar. Erişim bazlı süre sonu, sık okunan bir girdinin yaşını sınırlamaz. Girdi yaşını sınırlamak gerekiyorsa `expireAfterWrite` seçeneğini de değerlendirin ve güncellik politikasını test edin; süre sonu veya yerel geçersiz kılma, harici yazımlarla anında tutarlılık garantisi vermez.

## 🛠️ Adım 4: Okumaları Önbelleğe Alıp Güncellenen Ürünleri Silin

Okuma ve yazma işlemlerinde aynı kararlı önbellek adını kullanın. Bu örnek `ProductRepository` sınıfının ürünleri yükleyip kaydettiğini, `Product` türünün de `id` ve `name` alanları olan bir record olduğunu varsayar; güncelleme yalnızca metot başarılı olduktan sonra ilgili anahtarı siler.

```java filename="ProductService.java"
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

@Service
public class ProductService {
  private final ProductRepository repository;

  public ProductService(ProductRepository repository) {
    this.repository = repository;
  }

  @Cacheable(cacheNames = "products", key = "#p0")
  public Product findById(long id) {
    return repository.findById(id)
        .orElseThrow(() -> new ProductNotFoundException(id));
  }

  @CacheEvict(cacheNames = "products", key = "#p0")
  public Product update(long id, UpdateProductRequest request) {
    Product current = repository.findById(id)
        .orElseThrow(() -> new ProductNotFoundException(id));
    return repository.save(new Product(current.id(), request.name()));
  }
}
```

:::warning
Bir ID için ilk çağrı repository’den veri yükler; sonraki çağrı önbellekteki değeri yeniden kullanabilir. Eşzamanlı istek yoksa başarılı güncellemeden sonraki ilk okuma yeni değeri yükler. Eşzamanlı bir okuma eski değeri güncellemeden önce yükleyip geçersiz kılmadan sonra önbelleğe yazabilir; bu nedenle örnek tek başına yarış durumlarında tutarlılık garantisi vermez. Kaydetme başarısız olursa varsayılan silme zamanlaması önceki girdiyi korur; uygulamanın tutarlılık gereksinimlerine uygun eşzamanlılık ve geçersiz kılma politikası seçin.
:::

## 🧪 Adım 5: Önbellek Davranışını Doğrulayın

Aynı ürün endpoint’ini iki kez çağırıp repository sorgu loglarını veya bir test spy’ını inceleyin. İlk çağrı sorgu çalıştırmalı, ikincisi çalıştırmamalıdır. Ürünü güncelledikten sonra okuma endpoint’ini yeniden çağırın ve yeni adın başka bir repository sorgusundan sonra geldiğini doğrulayın.

Deterministik testler için her testte yeni bir uygulama bağlamı kullanın veya testler arasında önbelleği açıkça temizleyin. Süre sonunu yalnızca zamanlamaya bakarak kanıtlamayın; test profilinde kısa bir süre yapılandırıp hareketsiz girdinin bu aralıktan sonra yeniden yüklendiğini doğrulayın.

---

## 🏁 Sonuç

Spring Cache ve Caffeine, tekrar eden yerel okumaları sınırlı bir önbellek ve güncelleme sonrası açık geçersiz kılmayla azaltır. Üretim öncesinde isabet oranı ile bellek kullanımını ölçün, kabul edilebilir eski veri aralığını belirleyin ve birden fazla uygulama kopyasının tutarlı kalması gerekiyorsa paylaşılan önbellek veya geçersiz kılma stratejisi kullanın.
