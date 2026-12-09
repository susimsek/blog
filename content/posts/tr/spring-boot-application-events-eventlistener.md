---
title: 'Spring Boot Uygulama Olayları ve EventListener'
publishedDate: '2026-12-04'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Spring Boot ile özel bir uygulama olayı yayınlayıp dinleyin; senkron iletimi ve dinleyici hatalarını gözlemleyin.'
thumbnail: '/images/spring-boot-application-events-eventlistener-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Uygulama olayları, yayıncının her dinleyiciyi doğrudan çağırmasına gerek kalmadan bileşenlerin iletişim kurmasını sağlar. Bu rehberde sipariş olayı yayınlayan bir komut satırı uygulaması oluşturacak ve dinleyici hata verdiğinde ne olduğunu göreceksiniz.

## 🌟 Uygulama Olayları Nasıl Çalışır?

`ApplicationEventPublisher`, bir nesneyi eşleşen Spring yönetimli dinleyicilere yayınlar. `@EventListener` ile işaretlenen metot, parametre türüne göre olayı alır; olay verisi sıradan bir Java record olabilir. Varsayılan olay dağıtıcısında dinleyiciler yayınlayan iş parçacığında senkron çalışır; dolayısıyla yaptıkları iş ve fırlattıkları unchecked hatalar çağıranı etkiler.

:::warning
Bu olaylar uygulama bağlamında kalır: kalıcı bir kuyruk, süreçler arası mesajlaşma veya otomatik yeniden deneme sağlamaz. [Spring Framework olay belgeleri](https://docs.spring.io/spring-framework/reference/core/beans/context-introduction.html#context-functionality-events), programlama modelini ve dinleyici seçeneklerini açıklar.
:::

## 📋 Gereksinimler

- JDK 17 ve Maven 3.6.3 veya üzeri; `java -version` ve `mvn -version` ile kontrol edin.
- Bir terminal ve bağımlılıkların ilk indirilmesi için Maven Central erişimi.
- Boş bir çalışma dizini. Örnekte Spring Boot `3.5.9` sabitlenir; üst POM, Spring ve loglama bağımlılıklarının sürümlerini yönetir. Veritabanı veya ağ portu gerekmez.

## 🛠️ Adım 1: Maven Projesini Oluşturun

Çalışma dizininde `pom.xml` dosyasını oluşturun:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.9</version>
    <relativePath/>
  </parent>
  <groupId>example</groupId>
  <artifactId>application-events</artifactId>
  <version>1.0.0</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter</artifactId>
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

[Spring Boot Maven rehberinde](https://docs.spring.io/spring-boot/3.5/maven-plugin/using.html) üst POM ve eklenti açıklanır.

## 🛠️ Adım 2: Olayı Yayınlayın ve Dinleyin

`src/main/java/example/events/EventsApplication.java` dosyasını oluşturun. Uygulama bir komut satırı seçeneğini doğrular, record yayınlar ve yalnızca dinleyici döndükten sonra log yazar:

```java filename="EventsApplication.java"
package example.events;

import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

@SpringBootApplication
public class EventsApplication {
  public static void main(String[] args) {
    SpringApplication.run(EventsApplication.class, args);
  }
}

record OrderCreated(String orderId) {}

@Component
class OrderRunner implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(OrderRunner.class);
  private final ApplicationEventPublisher publisher;

  OrderRunner(ApplicationEventPublisher publisher) {
    this.publisher = publisher;
  }

  @Override
  public void run(ApplicationArguments args) {
    List<String> values = args.getOptionValues("orderId");
    if (values == null || values.size() != 1 ||
        !values.get(0).matches("[A-Za-z0-9-]{1,32}")) {
      throw new IllegalArgumentException("Provide one --orderId with 1-32 letters, digits or hyphens");
    }
    String id = values.get(0);
    publisher.publishEvent(new OrderCreated(id));
    log.info("Publisher completed for {}", id);
  }
}

@Component
class OrderListener {
  private static final Logger log = LoggerFactory.getLogger(OrderListener.class);

  @EventListener
  public void onOrderCreated(OrderCreated event) {
    if (event.orderId().equals("FAIL")) {
      throw new IllegalStateException("Simulated listener failure");
    }
    log.info("Listener received {}", event.orderId());
  }
}
```

Runner ve dinleyici uygulamayla aynı pakette bulunduğundan bileşen taramasıyla keşfedilir. `OrderCreated`, kaydedilmiş bir siparişi değil, bellekteki bir bildirimi temsil eder.

## ▶️ Adım 3: Çalıştırın ve İletimi İnceleyin

`pom.xml` dosyasının bulunduğu dizinde çalıştırın:

```bash
mvn -q spring-boot:run -Dspring-boot.run.arguments=--orderId=order-123
```

Başlangıç loglarında şu mesajlar bu sırayla görünür (zaman damgaları ve önekler değişebilir):

```text
Listener received order-123
Publisher completed for order-123
```

Dinleyici, `publishEvent` dönmeden önce çalışmasını tamamlar. Bu web dışı uygulama runner bittikten sonra sona erer; durdurulacak bir sunucu yoktur.

## 🧪 Adım 4: Hata Durumlarını Kontrol Edin

Komutları ayrı ayrı çalıştırın:

```bash
mvn -q spring-boot:run
mvn -q spring-boot:run -Dspring-boot.run.arguments=--orderId=FAIL
```

İlk çalışma doğrulama mesajıyla sıfırdan farklı bir kod döndürür. İkincisi `Simulated listener failure` hatasıyla sona erer ve `Publisher completed for FAIL` mesajını yazmaz. Spring Boot, hatayı başlangıç hatası çıktısında gösterir. Varsayılan senkron yapılandırmada dinleyicinin unchecked hatası yayıncıya iletilir ve sonraki dinleyicilerin çalışmasını engelleyebilir; özel bir executor veya hata işleyici bu davranışı değiştirir.

Otomatik kontroller için entegrasyon testlerinde hem olayı hem de hata davranışını doğrulayın. İşin veritabanı commit işleminden sonra çalışması gerekiyorsa `@TransactionalEventListener` kullanmayı değerlendirin; rollback ve transaction sınırlarını test edin. Etkin bir transaction yoksa dinleyici varsayılan olarak çalışmaz. Asenkron iş için executor, hata işleme ve kapanış davranışını açıkça yapılandırıp test edin. Bu seçeneklerin hiçbiri olayları kalıcı yapmaz; süreç hatasına dayanıklı teslimat gerektiğinde transactional outbox ve mesaj aracısı kullanın.

## 🛠️ Adım 5: Güvenlik ve Temizlik

Bu demoda kimlik doğrulama veya yetkilendirme yoktur; loglama için yalnızca kısıtlı, hassas olmayan bir kimlik kabul edilir. Parolaları, token'ları, kişisel verileri veya güvenilmeyen girdileri olaylarda ya da loglarda paylaşmayın. Bu davranışı dışarı açan bir uygulama kimlik doğrulama, yetkilendirme, girdi sınırları ve tehdit değerlendirmesi gerektirir; süreç içi olaylar güvenlik sınırı oluşturmaz.

İşiniz bittiğinde örnek çalışma dizinini silebilirsiniz. Maven, indirilen bağımlılıkları yerel önbelleğinde tutabilir; yalnızca artık ihtiyacınız olmayan girdileri silin. Kalıcı bir sipariş veya servis oluşturulmadı.

---

## 🏁 Sonuç

Sıradan bir Java olayı yayınladınız, `@EventListener` ile dinlediniz ve senkron dinleyici hatasının çağırana ulaştığını gördünüz. Kritik işler için olayları kullanmadan önce açık bir kalıcılık ve teslimat stratejisi seçin.
