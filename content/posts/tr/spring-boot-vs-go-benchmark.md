---
title: 'Spring Boot ve Go Performans Karşılaştırması'
publishedDate: '2026-12-16'
updatedDate: '2026-12-16'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Spring Boot JVM, Native Image ve Go Fiber uygulamalarını PostgreSQL destekli Todo API, k6 yolculukları ve OpenTelemetry metrikleriyle karşılaştırın.'
thumbnail: '/images/spring-boot-vs-go-benchmark-thumbnail.webp'
topics:
  - id: spring-boot
    name: Spring Boot
    color: green
  - id: go
    name: Go
    color: brown
  - id: performance
    name: Performans
    color: purple
---

Spring Boot JVM, Spring Boot Native Image ve Go Fiber aynı uygulama yükünde nasıl davranıyor? Bu benchmark, kimlik doğrulama, önbellek işlemleri ve gözlemlenebilirlik içeren PostgreSQL destekli üç Todo API uygulamasını karşılaştırıyor. Sonuçlar bu belirli iş yükünü anlamak için yararlı; her ortam için genel bir kazanan belirlemiyor.

## 🌟 Bu benchmark neyi karşılaştırıyor?

Her aday, aynı PostgreSQL şeması ve başlangıç verileriyle ayrı olarak çalıştırılıyor. İki Spring adayı aynı Java kaynak kodunu paylaşıyor; biri JVM üzerinde, diğeri GraalVM Native Image ile derlenmiş olarak çalışıyor. Üçüncü aday Go Fiber kullanıyor. Yükü k6 oluştururken uygulamalar telemetriyi Grafana OTel LGTM'ye gönderiyor.

![k6, üç uygulama adayı, PostgreSQL ve Grafana OTel LGTM içeren benchmark mimarisi](/images/posts/spring-boot-vs-go-benchmark/overview.webp)

[Benchmark deposu](https://github.com/susimsek/spring-vs-go-benchmark) uygulamaları, çalıştırıcıyı, yük senaryolarını ve raporu içeriyor. Depo yazının hazırlandığı sırada özeldir; bağlantıyı ve yeniden çalıştırma komutlarını kullanmak için erişim gerekir.

## 📋 Gereksinimler

- Depoya erişim ve macOS üzerinde ayrılmış bir PostgreSQL 19 benchmark veritabanı.
- Java 25 ile GraalVM Community 25.6.5.1, Maven, Go 1.27.5, k6 2.4.0, Python 3 ve `curl`.
- Depodaki `scripts/README.md` açıklamalarına göre yapılandırılmış yerel Grafana OTel LGTM servisi.
- HTTP gecikme yüzdelikleri, uygulama kaynak ölçümleri ve sentetik yük testleri hakkında temel bilgi.

:::warning
Çalıştırıcı, her adaydan önce yapılandırılmış benchmark veritabanını sıfırlar ve başlangıç verileriyle doldurur. Saklamanız gereken veri içermeyen, yalıtılmış bir veritabanı kullanın; paylaşılan veya üretim veritabanını seçmeyin.
:::

## 🛠️ Adım 1: Ortak iş yükünü anlayın

Adaylar, JWT ile kimlik doğrulama, rol tabanlı yetkilendirme, maliyeti 10 olan BCrypt parola doğrulaması ve aynı PostgreSQL şeması ve başlangıç verileriyle aynı Todo API'yi uyguluyor. Spring; Spring Data JPA, HikariCP, virtual thread ve Caffeine kullanıyor. Go tarafında GORM, `database/sql`, goroutine ve Ristretto bulunuyor. Havuz sınırları minimum 4, maksimum 32 olarak ayarlanmış olsa da havuzların boş bağlantı davranışları birebir aynı değil.

Başarılı her yolculuk 12 HTTP isteği gönderiyor: giriş, token yenileme, oluşturma, listeleme, iki okuma, PATCH, doğrulama okuması, PUT, bir doğrulama okuması daha, silme ve çıkış. Tekrarlanan okuma önbellek isabeti için fırsat sağlar; tek başına isabet gerçekleştiğini kanıtlamaz. Senaryo girişten hemen sonra token yeniler ve kullanıcı bekleme süresi içermez; bu nedenle kimlik doğrulama ağırlıklı sentetik bir yüktür.

## 🧪 Adım 2: Ölçüm ortamını inceleyin

Raporlanan ölçüm Apple M2 Pro, 12 mantıksal CPU, 32 GiB RAM, macOS 26.3, PostgreSQL 19.0 ve k6 2.4.0 ile yapıldı. Uygulamalar, veritabanı, k6 ve gözlemlenebilirlik sistemi aynı makineyi paylaştı. Her aday, container kaynak sınırları olmadan ayrı bir yerel süreç olarak çalıştırıldı.

Raporda 20 ve 40 yolculuk/s seviyelerinde aşamalı ön ısıtma ve 60 yolculuk/s seviyesinde 30 saniyelik ısıtma sonrasında 60 yolculuk/s ölçüldü. Her aday üç kez 180 saniye ölçüldü ve adayların sırası turlar arasında değiştirildi. Tamamlanan yolculuk başına 12 istekle hedef yaklaşık 720 HTTP istek/s değerine karşılık gelir. Dokuz ölçümün tamamında başarısız istek, başarısız kontrol ve düşen iterasyon sayısı sıfır olarak raporlandı.

Gecikme tablosundaki her değer, üç çalışmanın ilgili istatistiğinin medyanıdır. Örneğin p95, birleştirilmiş tüm isteklerden hesaplanan bir yüzdelik değil, üç çalışmanın p95 değerlerinin medyanıdır. CPU ve yerleşik bellek, uygulama süreçlerinden örneklenmiştir; PostgreSQL, k6 ve telemetri sisteminin kaynak kullanımı bu uygulama değerlerine dahil değildir.

### Saniyede 60 yolculuk sonuçları

| Metrik                                     | Spring Boot JVM | Spring Boot Native | Go Fiber |
| ------------------------------------------ | --------------: | -----------------: | -------: |
| HTTP işlem hacmi (istek/s)                 |          719.66 |             719.66 |   719.79 |
| HTTP ortalaması (ms)                       |            9.24 |               8.69 |     5.97 |
| HTTP p50 (ms)                              |            1.88 |               1.02 |     0.62 |
| HTTP p95 (ms)                              |           87.79 |              89.87 |    62.24 |
| HTTP p99 (ms)                              |           93.32 |              92.96 |    62.93 |
| HTTP hataları (%)                          |            0.00 |               0.00 |     0.00 |
| Ortalama uygulama CPU kullanımı (çekirdek) |            5.91 |               5.64 |     3.89 |
| Ortalama uygulama belleği (MiB)            |           590.2 |              270.8 |     62.4 |
| Başlangıç süresi (ms)                      |           3,279 |                283 |       23 |
| Sıkıştırılmış imaj indirme boyutu (MiB)    |           135.0 |               77.0 |     13.8 |

Kaynak: depodaki 12 Aralık 2026 tarihli `docs/benchmark-results.md` raporu. İmaj boyutları Linux/amd64 Docker Hub etiketleri için 14 Aralık 2026'da kontrol edildi. Yerel yük testinde bu imajlar kullanılmadı; indirme boyutu, açılmış disk kullanımıyla aynı değildir. Başlangıç süresi yük testinden ayrı ölçüldü ve Spring ile Go farklı yaşam döngüsü sınırlarını kullanıyor; bu satırı birebir eşdeğer bir karşılaştırma olarak değerlendirmeyin.

### Sonuçları yorumlayın

Seçilen hızda üç aday da istenen işlem hacmine yaklaşık olarak ulaştı. Bu çalışmada Go Fiber en düşük toplam p95, uygulama CPU ve yerleşik bellek değerlerini gösterdi; Native Image ise JVM adayından daha az uygulama belleği kullandı. Değerler yalnızca dil veya framework farkını ayırmaz: web sunucusu, ORM, bağlantı havuzu ve önbellek uygulamaları da farklıdır.

Giriş işlemi toplam gecikmenin önemli bir bölümünü oluşturuyor. Raporlanan giriş p95 değerleri JVM için 95.74 ms, Native için 112.53 ms ve Go için 63.24 ms. Daha uzun oturumlar ve daha seyrek girişler içeren bir iş yükünün gecikme dağılımı farklı olabilir. Farkı tek bir bileşene bağlamadan önce işlem bazlı metrikleri ve gerçek önbellek isabet oranlarını inceleyin.

:::note
Aynı makine yük üreticisini, veritabanını ve telemetri sistemini de çalıştırdı. Burada yalnızca seçilen yük raporlanıyor; sonuçlar maksimum işlem hacmini veya başka bir ortamda elde edilecek gecikmeyi kanıtlamaz. Ham `results/` dizini depoda bulunmuyor.
:::

## ▶️ Adım 3: Varsayılan testi çalıştırın

Depoya erişiminiz ve gereksinimleriniz hazırsa proje kök dizininde çalıştırın:

```bash
source "$HOME/.sdkman/bin/sdkman-init.sh"
sdk env
test -f .env || cp .env.example .env
./scripts/run-benchmarks.sh
```

Başlamadan önce `.env` dosyasını yalıtılmış benchmark veritabanı ve yerel telemetri servisi için yapılandırın. Çalıştırıcı mevcut Homebrew PostgreSQL 19 kurulumunu ve veritabanını kontrol eder, yerel çalıştırılabilir dosyaları derler, adaylar arasında başlangıç verilerini sıfırlar ve hazır olma kontrolünü bekler. Varsayılan test 20, 40 ve 60 yolculuk/s seviyelerini, 30 saniye ısıtmayı ve her seviyede üç adet 60 saniyelik ölçümü kullanır. Bu varsayılanlar yukarıdaki raporun 180 saniyelik ölçümlerinden farklıdır; aynı koşulları tekrarlamadan önce `scripts/README.md` dosyasını inceleyin.

`results/<timestamp>/runs.tsv`, her çalışmanın `summary.json` ve `run-metadata.json` dosyalarını, günlükleri ve CPU/RSS örneklerini inceleyin. Gecikmeleri karşılaştırmadan önce istek ve kontrollerin başarılı olduğunu, `dropped_iterations` değerinin sıfır olduğunu doğrulayın. Çalıştırıcı PostgreSQL'i açık bırakır; veritabanında benchmark başlangıç verileri kalır.

---

## 🏁 Sonuç

Bu karşılaştırma, sabit bir geliş hızında PostgreSQL destekli ve kimlik doğrulama ağırlıklı bir iş yükünün dağıtım modeli ve uygulama tercihlerinden nasıl etkilendiğini gösteriyor. Bunu tekrarlanabilir bir başlangıç olarak kullanın: iş yükünü değiştirin, mümkünse yük üreticisi ve veritabanını ayırın, teknoloji seçmeden önce kendi gecikme, kaynak kullanımı ve doğruluk ölçümlerinizi yapın.
