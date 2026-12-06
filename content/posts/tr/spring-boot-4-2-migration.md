---
title: 'Spring Boot 4.2’ye Geçiş: 3.x’ten Uygulamalı Migration'
publishedDate: '2026-09-04'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: '3.x’ten 4.2’ye aşamalı geçiş: 4.0 modül değişiklikleri, yapılandırma güncellemeleri, uyumluluk kontrolleri ve sürüm doğrulaması.'
thumbnail: '/images/spring-boot-4-2-migration-thumbnail.webp'
readingTime: '10 min read'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'configuration'
    name: 'Yapılandırma'
    color: 'cyan'
---

Üretimde çalışan bir uygulamayı Spring Boot 3.x’ten 4.2’ye taşımak yalnızca sürüm numarasını değiştirmekten ibaret değil. Ana sürüm modülleri ve starter’ları yeniden düzenliyor; 4.2 ise yapılandırma değişiklikleri getirip 4.0’da kullanımdan kaldırılmış API’leri kaldırıyor. Bu rehber, hataların hangi değişiklikten kaynaklandığını ayırt edebilmek için geçişi küçük ve doğrulanabilir adımlara böler.

## 🌟 Genel Bakış

Geçişi kontrol noktalarıyla yürütün: önce en güncel 3.5 sürümünde kararlı hale gelin, ardından 4.0 sınırını geçin, 4.1 testlerini tamamlayın ve son olarak 4.2.0’a yükseltin. Sonraki sürüme geçmeden önce her aşama derlenip test edilebilmeli. Bu sıra, Spring’in 4.0’a geçmeden önce 3.5’e yükselme ve arada atlanan sürümlerin notlarını inceleme önerisini izler. Büyük modül değişiklikleri için [Spring Boot 4.0 Geçiş Kılavuzu](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.0-Migration-Guide), son adım için [4.2 sürüm notları](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes) kullanılabilir.

Örnekler Maven, Spring MVC ve JPA kullanıyor; aynı kontrol noktaları Gradle ve diğer starter’lar için de geçerlidir. Hedef, snapshot değil yayımlanmış Spring Boot 4.2.0 sürümüdür.

## 📋 Gereksinimler

- Kontrol edilen Maven veya Gradle wrapper’ıyla derlenebilen bir Spring Boot 3.x uygulaması.
- En az Java 17 araç zinciri. Spring Boot 4.2.0 ayrıca Spring Framework 7.1 veya üstünü gerektirir; Boot’un bağımlılık yönetimini kullanırsanız uyumlu sürümler yönetilir.
- Maven 3.6.3 veya üstü ya da 8.x serisinde Gradle 8.14+ veya Gradle 9.x. CI imajınızın ve yerel wrapper’ınızın [resmi sistem gereksinimlerini](https://docs.spring.io/spring-boot/4.2/system-requirements.html) karşıladığını doğrulayın.
- Veritabanı, mesaj aracısı, kimlik sağlayıcı ve ters proxy ayarları gibi entegrasyon testlerinin ihtiyaç duyduğu servisler.

## 🛠️ Adım 1: 3.x Tabanını Kararlı Hale Getirin

Uygulamanız 3.5’ten eskiyse önce en güncel 3.5.x düzeltme sürümüne geçin. Spring’in 4.0 geçiş kılavuzu bu adımı özellikle önerir; güncel 3.5 hattı daha temiz bir başlangıç sağlar ve ana sürüm yükseltmesinden önce kullanımdan kaldırılmış API’leri görünür kılar. Bu işi ilgisiz framework veya Java değişiklikleriyle birleştirmeyin.

Mevcut Java sürümünü, etkin profilleri, bağımlılık sürüm sabitlemelerini, başlangıç süresini ve test sonuçlarını kaydedin. Kullandığınız derleme aracının tam doğrulama komutunu çalıştırıp çıktıyı saklayın. Ayrıca Spring Framework, Jackson, Hibernate, Spring Cloud ve üretici SDK’ları için doğrudan bağımlılıkları veya sürüm sabitlemelerini arayın; Boot’un bağımlılık yönetimi, bağımsız olarak sabitlenmiş bir sürümün uyumlu olmasını garanti edemez.

```bash
./mvnw clean verify
./gradlew clean check
```

Projenizin kullandığı wrapper’a ait komutu çalıştırmanız yeterlidir. Referans sonuçları ancak başarılıysa ve üretim profilini temsil ediyorsa anlamlıdır. Önceden var olan hataları kaydedin; böylece geçiş regresyonlarıyla karıştırılmazlar.

## 🛠️ Adım 2: 4.0 Sınırını Planlı Geçin

Sürümü değiştirmeden önce 3.5’ten 4.0’a geçiş kılavuzunu okuyun. Boot 4’ün modülleri daha küçük ve amaca yönelik; starter adları da daha belirgindir. 3.x’teki bir web uygulamasında `spring-boot-starter-web`, `spring-boot-starter-webmvc` olur. Test desteği de teknolojiye göre ayrılır; MVC ve JPA testleri için `spring-boot-starter-webmvc-test` ve `spring-boot-starter-data-jpa-test` kullanılabilir.

Büyük bir uygulamada, geçiş kılavuzunda import’ları düzeltip davranışı doğrularken geçici köprü olarak klasik starter’lar kullanma yöntemi anlatılır. Bunları son bağımlılık tasarımı değil, geçiş iskelesi olarak değerlendirin. Küçük bir serviste odaklı starter’lara doğrudan geçip her bağımlılık grubundan sonra derleyebilirsiniz. Uygulamanızın kullandığı her teknoloji için kılavuzdaki tabloları inceleyin; Flyway gibi üçüncü taraf kütüphaneler için artık ilgili Boot starter’ı gerekebilir. Başka HTTP servislerini çağıran uygulamalara `spring-boot-starter-restclient` ve testler için `spring-boot-starter-restclient-test` ekleyin.

4.0 derlemesi temizlendikten sonra 4.1 sürüm notlarını inceleyin ve yükseltmeyi doğrulayın; ardından 4.2’ye geçin. Boot sürümünün tek kaynağı parent veya plugin olsun. Aşağıdaki örnek son Maven koordinatlarını gösteriyor. Aşamalı ilerlerken `4.2.0` değerini kontrol noktası sürümüyle değiştirin, testleri çalıştırın ve sonraki sürüme ayrı bir değişiklikle geçin.

```xml filename="pom.xml"
<parent>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-parent</artifactId>
  <version>4.2.0</version>
  <relativePath/>
</parent>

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
    <artifactId>spring-boot-starter-data-jpa</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-restclient</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-webmvc-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-data-jpa-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-restclient-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-properties-migrator</artifactId>
    <scope>runtime</scope>
  </dependency>
</dependencies>
```

Son bağımlılık 3. adımda geçici olarak kaldırılacak. Teknolojiye özel test starter’ları ortak Boot test altyapısını geçişli olarak getirir; geçiş kılavuzunu kontrol etmeden `spring-boot-starter-test` bağımlılığını otomatik olarak eklemeyin.

## 🛠️ Adım 3: Import’ları ve Yapılandırma Bağlamasını Düzeltin

4.0 modül değişikliği yalnızca Maven artifact adlarını değil, paketlerin sahipliğini de değiştirir. Derleyici hatalarını artık ilgili API’yi içeren modülün paketini izleyerek giderin; eski sınıfları projenize kopyalamayın veya bakımı yapılmayan geniş uyumluluk bağımlılıkları eklemeyin. Özel Jackson yapılandırmanız varsa Jackson 3 ile doğrulayın: Boot 4 JSON varsayılanlarını ve mapper kurulumunu değiştirir. Belgelenen uyumluluk anahtarını yalnızca geçici geçiş çözümü olarak kullanın ve serileştirilmiş yanıtları gerçek istemcilerle sınayın.

Örnekteki properties migrator, başlangıçta yeniden adlandırılmış veya kaldırılmış özellikleri bildirir ve desteklenen değerleri geçici olarak uyarlayabilir. Uygulamayı gerçek profillerle başlatın, her tanı mesajını kaydedin, kaynak yapılandırmayı düzeltin ve yeniden başlatın. Araç, her mekanizmayla ortama geç eklenen değerleri inceleyemez; çözümlenmiş yapılandırmayı ve dağıtım ortamını da karşılaştırın. Uyarılar giderildikten sonra migrator’ı kaldırın; kalıcı üretim bağımlılığı değil, tanı aracıdır. Sınırlar ve davranış için [Spring Boot yükseltme kılavuzuna](https://docs.spring.io/spring-boot/4.2/upgrading.html) bakın.

Her kontrol noktasında `clean verify` veya `clean check` çalıştırın. Yalnızca derlemenin başarılı olması yeterli değildir: yapılandırma bağlaması ve JSON çıktısı, Java derleyicisi hata vermeden de değişebilir.

## 🛠️ Adım 4: 4.2 Yapılandırma Değişikliklerini Uygulayın

Yapılandırmanızı 4.2 sürüm notları ve yapılandırma değişiklikleriyle karşılaştırın. Etkisi yüksek bir örnek, forwarded header yönetimidir. 4.2’de `server.forward-headers-strategy` kullanımdan kaldırılır ve yerine `server.request.header.forwarded.strategy` gelir. Eski `native` değeri `web-server` olur; `framework` ve `none` adlarını korur. İki özelliği birlikte bırakmayın; ikisi de ayarlanırsa uygulama başlangıçta hata verir.

Daha önce framework stratejisini kullanan bir uygulama için yeni yapılandırma şöyledir:

```yaml filename="application.yaml"
server:
  request:
    header:
      forwarded:
        strategy: framework
```

4.2’de `X-Forwarded-Prefix` varsayılan olarak yok sayılır. Gateway’iniz bu başlığı kullanıyorsa `server.request.header.forwarded.use-prefix` ayarını yalnızca sunucunuzun desteklediğini doğruladıktan sonra açın; Tomcat bu seçeneği desteklemez. İstekleri yalnızca localhost üzerinden değil gerçek proxy üzerinden de sınayın ve uç proxy’nin güvenilmeyen forwarded başlıklarını ezdiğinden emin olun.

Servlet’e özel Tomcat ayarlarını da `server.tomcat.servlet` altına taşıyın. Örneğin `server.tomcat.use-relative-redirects`, `server.tomcat.servlet.use-relative-redirects` olur; yeni varsayılanı `true` değeridir. Yönlendirmeleriniz eski varsayılana bağlıysa önceki davranışı açıkça ayarlayın. Bu değişiklikler [4.2 yükseltme notlarında](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes) listelenmiştir.

## 🧪 Adım 5: API’leri ve Entegrasyon Davranışını Doğrulayın

Boot 4.2, 4.0’da kullanımdan kaldırılan API’leri kaldırır. Bu nedenle uyarıları son sürüm numarası değişikliğine bırakmak yerine önceden giderin. Uygulama ve test kodunda `RestTemplate`, `TestRestTemplate` ve Boot builder’larını arayın. 4.2’de Boot’un `RestTemplate` desteği `RestClient` lehine kullanımdan kaldırılmak üzere işaretlenmiştir; `TestRestTemplate` için de benzer bir uyarı vardır ve `RestTestClient` pratik bir test alternatifi olarak belgelenir. Çağrıları küçük gruplar halinde taşıyın; zaman aşımı, kimlik doğrulama, hata eşleme ve gözlemlenebilirlik davranışını koruyun. Etkilenen destek sınıfları [4.2 sürüm notlarında](https://github.com/spring-projects/spring-boot/wiki/Spring-Boot-4.2-Release-Notes) yer alır.

Veritabanı geçişlerini, transaction sınırlarını, serileştirmeyi, güvenlik filtrelerini, zamanlanmış işleri ve mesajlaşmayı çalıştıran testleri yürütün. Her dış entegrasyonda yalnızca uygulama bağlamının başladığını değil, gözlemlenebilir bir sözleşmeyi doğrulayın. Özellikle güvenlik veya MVC test desteği kullandığınız dilimlerde test starter’larının bulunduğunu kontrol edin.

```bash
./mvnw clean verify
./gradlew clean check
rg -n 'RestTemplate|TestRestTemplate' src
```

Yine projenizle eşleşen derleme komutunu seçin. Arama hiç sonuç vermeyebilir veya yalnızca takip işi tanımlanmış, bilinçli olarak bırakılmış adaptörleri gösterebilir. Tam test paketi başarılı olmalı ve 4.2’de kaldırılan API’lerle ilgili yeni kullanımdan kaldırma uyarıları kalmamalıdır.

## ▶️ Adım 6: Üretim Yayınını Prova Edin

Dağıtılacak artifact’i oluşturup başlatın. Hazır olma durumunu, kimlik doğrulamalı bir isteği, veritabanına yazma ve okuma işlemini ve gerçek ingress veya proxy üzerinden geçen bir isteği kontrol edin. Actuator kurulu ve health endpoint’i açıksa yapılandırılmış health URL’sini doğrulayın; sırf bu kontrolü yapabilmek için yönetim endpoint’lerini dışarı açmayın.

Spring Boot buildpacks ile OCI imajı oluşturuyorsanız 4.2 sürüm notlarındaki varsayılan builder ve run image değişikliğini inceleyin. Tekrarlanabilir derleme önemliyse builder ve run image sürümlerini sabitleyin, ardından imajı üretimle aynı çalışma ortamında test edin. Kaydettiğiniz referans değerleriyle kaynak kullanımını ve açılış davranışını karşılaştırın; aşamalı dağıtım ve hazır bir geri dönüş artifact’i planlayın.

---

## 🏁 Sonuç

3.x’ten 4.2’ye güvenilir geçiş, 4.0 modül ve API değişikliklerini sonraki yapılandırma güncellemelerinden ayırır; sonucu üretime benzeyen testlerle ve dağıtım provasıyla doğrular. İlk adım olarak 3.5 tabanını yeşil hale getirin ve hedef sürümü değiştirmeden önce 4.0 geçiş kılavuzundan servisinize özel bir kontrol listesi çıkarın.
