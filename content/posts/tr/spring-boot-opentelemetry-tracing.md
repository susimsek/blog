---
title: 'Spring Boot’ta OpenTelemetry ile Dağıtık Trace'
publishedDate: '2026-09-03'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'İki Spring Boot servisini OpenTelemetry ile izleyin, HTTP çağrısında trace bağlamını aktarın, OTLP ile dışa verin ve span ağacını Jaeger’da doğrulayın.'
thumbnail: '/images/spring-boot-opentelemetry-tracing-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'cyan'
  - id: 'opentelemetry'
    name: 'OpenTelemetry'
    color: 'purple'
---

Servis sınırlarını aşan bir isteği, her servisin yalnızca kendi logları ve süreleri varsa hata ayıklamak zordur. Bu yazıda Spring Boot ile küçük bir checkout-inventory akışı kuracak, tek bir dağıtık trace dışa aktaracak ve iki servisin aynı trace kimliği altında göründüğünü doğrulayacağız.

## 🌟 Genel Bakış

Trace, tek bir işlemin uçtan uca kaydıdır. Span’ler her sınırdaki işi gösterir: `checkout-api` servisine gelen istek, onun yaptığı HTTP çağrısı ve `inventory-api` tarafından alınan istek. Ortak trace bağlamı bu span’leri birbirine bağlar; böylece zaman damgalarından tahmin yürütmeden yavaşlayan veya hata veren bölümü bulabilirsiniz.

```mermaid
flowchart LR
  accTitle: Dağıtık izleme istek akışı
  accDescr: İstemci checkout-api'yi çağırır; checkout-api izleme bağlamıyla inventory-api'yi çağırır. Her iki servis OTLP trace verilerini Jaeger'a gönderir.
  Client[İstemci] --> Checkout[checkout-api]
  Checkout -->|Trace bağlamıyla HTTP| Inventory[inventory-api]
  Checkout -.->|OTLP trace| Jaeger[Jaeger]
  Inventory -.->|OTLP trace| Jaeger
```

Örnek, Spring Boot 4.2.0’ın OpenTelemetry starter’ını ve OTLP/HTTP’yi kullanıyor. Spring gelen HTTP istekleri için gözlemler oluşturuyor ve trace aktarımını otomatik yapılandırılmış `RestClient.Builder` üzerinden sağlıyor; uygulama elle span oluşturmuyor veya `traceparent` başlığını kopyalamıyor. Bu davranış resmi [Spring Boot tracing başvurusunda](https://docs.spring.io/spring-boot/reference/actuator/tracing.html) ve [OpenTelemetry yapılandırma başvurusunda](https://docs.spring.io/spring-boot/reference/actuator/observability.html) açıklanıyor. Buradaki örnek Spring Boot 4.2.0’a göre hazırlandı; başka bir Boot sürümünde starter adlarını ve tracing özelliklerini o sürümün belgelerinden doğrulayın.

## 📋 Gereksinimler

- Java 17 veya üzeri ve Maven 3.6.3 veya üzeri.
- Yerel portları yayımlama izni olan Docker.
- Spring Boot 4.2.0 Maven projesi veya aşağıdaki projeyi oluşturabilme.
- Spring MVC, HTTP ve ortam değişkenleri hakkında temel bilgi.

Demo, tek uygulamanın farklı roller ve servis adlarıyla iki örneğini çalıştırır. Yerel trace arka ucu olarak Jaeger 2.23.0 kullanılır; all-in-one imajı veriyi bellekte tutar, bu nedenle kalıcı üretim depolaması yerine geliştirme ve doğrulama içindir.

## 🛠️ Adım 1: Spring Boot ve OpenTelemetry Bağımlılıklarını Ekleyin

Bağımlılık sürümlerini yönetmesi için Spring Boot parent’ını kullanın. `spring-boot-starter-opentelemetry`, Spring tracing desteğini OpenTelemetry ve OTLP’ye bağlar; `spring-boot-starter-webmvc` servlet tabanlı HTTP uç noktalarını sağlar. Ayrı `spring-boot-starter-restclient` bağımlılığı, checkout’un kullandığı otomatik yapılandırılmış `RestClient.Builder` bileşenini sağlar. Resmi [Spring Boot 4.2.0 sürüm notları](https://spring.io/blog/2026/11/19/spring-boot-4-2-0-available-now) ve [tracing kılavuzu](https://docs.spring.io/spring-boot/reference/actuator/tracing.html) bu kurulumu açıklar.

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.2.0</version>
    <relativePath/>
  </parent>
  <groupId>dev.example</groupId>
  <artifactId>trace-demo</artifactId>
  <version>0.0.1-SNAPSHOT</version>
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
      <artifactId>spring-boot-starter-restclient</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-opentelemetry</artifactId>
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

## 🛠️ Adım 2: İki Servis Rolü Oluşturun

Her iki örnek de aynı çalıştırılabilir dosyayı kullanır. `APP_ROLE` hangi controller’ın kaydedileceğini belirler; checkout rolü inventory adresine çağrı yapar. Böylece örnek küçük kalırken aynı süreçteki iki span’in dağıtık aktarımı kanıtladığı izlenimi verilmez. Dört Java dosyasını `src/main/java/dev/example/tracing/` dizinine, 3. adımdaki yapılandırmayı ise `src/main/resources/application.yaml` konumuna yerleştirin.

```java filename="TraceDemoApplication.java"
package dev.example.tracing;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class TraceDemoApplication {

    public static void main(String[] args) {
        SpringApplication.run(TraceDemoApplication.class, args);
    }
}
```

İstemciyi Spring’in sağladığı builder ile oluşturun. Bu ayrıntı önemli: Spring Boot, trace aktarımı için otomatik yapılandırılmış builder’ı enstrümante eder. `RestClient.create()` ile ayrı bir istemci oluşturmak bu kurulumu atlar. Resmi [tracing kılavuzu](https://docs.spring.io/spring-boot/reference/actuator/tracing.html#actuator.micrometer-tracing.propagating-traces) bu gereksinimi vurgular.

```java filename="CheckoutClientConfiguration.java"
package dev.example.tracing;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.client.RestClient;

@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "app.role", havingValue = "checkout")
class CheckoutClientConfiguration {

    @Bean
    RestClient inventoryClient(
            RestClient.Builder builder,
            @Value("${inventory.base-url}") String inventoryBaseUrl) {
        return builder.baseUrl(inventoryBaseUrl).build();
    }
}
```

Checkout controller tek bir alt servis çağrısı yapar ve yanıtını döndürür. `RestClient` senkron çalıştığı için bu odaklı örnekte üst-alt çağrı sırasını izlemek kolaydır.

```java filename="CheckoutController.java"
package dev.example.tracing;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;

@RestController
@ConditionalOnProperty(name = "app.role", havingValue = "checkout")
class CheckoutController {

    private final RestClient inventoryClient;

    CheckoutController(RestClient inventoryClient) {
        this.inventoryClient = inventoryClient;
    }

    @GetMapping("/checkout/{sku}")
    String checkout(@PathVariable String sku) {
        String stock = inventoryClient.get()
                .uri("/stock/{sku}", sku)
                .retrieve()
                .body(String.class);
        return "checkout=" + sku + ", " + stock;
    }
}
```

Inventory rolü gelen isteği işler. Aktarılan bağlam bu uç noktaya ulaştığında onun server span’i checkout trace’inin bir çocuğu olur.

```java filename="InventoryController.java"
package dev.example.tracing;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

@RestController
@ConditionalOnProperty(name = "app.role", havingValue = "inventory")
class InventoryController {

    @GetMapping("/stock/{sku}")
    String stock(@PathVariable String sku) {
        return "available:" + sku;
    }
}
```

## 🛠️ Adım 3: Servis Adlarını ve OTLP Uç Noktasını Ayarlayın

Her sürece sabit bir `service.name` verin; aksi durumda iki rolün trace’lerini arka uçta ayırt etmek zorlaşır. Örnek, bu kaynak niteliğini Spring Boot üzerinden belirler ve trace’e özel bir OTLP/HTTP uç noktası kullanır. Bu sinyale özel uç noktanın `/v1/traces` yolu adresin parçasıdır.

```yaml filename="application.yaml"
app:
  role: ${APP_ROLE:checkout}
server:
  port: ${SERVER_PORT:8080}
inventory:
  base-url: ${INVENTORY_BASE_URL:http://localhost:8081}
management:
  otlp:
    metrics:
      export:
        enabled: false
  tracing:
    sampling:
      probability: 1.0
  opentelemetry:
    resource-attributes:
      service.name: ${SERVICE_NAME:trace-demo}
    tracing:
      export:
        otlp:
          endpoint: ${OTEL_EXPORTER_OTLP_TRACES_ENDPOINT:http://localhost:4318/v1/traces}
```

`1.0` örnekleme olasılığı, demo doğrulanırken her isteğin görünmesini sağlar; üretim varsayılanı değildir. Bu Jaeger kurulumu yalnızca trace için kullanıldığından demo, ayrı OTLP metrik dışa aktarımını kapatır; trace dışa aktarımı devam eder. Spring Boot tracing kılavuzu örnekleme özelliğini, [OpenTelemetry ortam değişkeni eşlemesi](https://docs.spring.io/spring-boot/reference/actuator/observability.html#actuator.micrometer-observation.opentelemetry) ise OTLP uç noktalarının Boot özelliklerine nasıl bağlandığını açıklar. Aynı servisin kopyalarında trace ve servis adlarını tutarlı, farklı servislerde ise farklı kullanın.

## ▶️ Adım 4: Jaeger’ı ve Uygulamaları Başlatın

Önce bir terminalde Jaeger’ı başlatın. Resmi [2.23 başlangıç kılavuzu](https://www.jaegertracing.io/docs/2.23/getting-started/) burada kullanılan OTLP ve arayüz portlarını listeler.

```bash
docker run --rm --name jaeger \
  -p 16686:16686 \
  -p 4317:4317 \
  -p 4318:4318 \
  cr.jaegertracing.io/jaegertracing/jaeger:2.23.0
```

Çalıştırılabilir JAR’ı derleyin:

```bash
mvn clean package
```

İkinci terminalde inventory örneğini, üçüncü terminalde checkout örneğini başlatın. Açıkça verilen uç noktayı başka bir yerel collector için değiştirebilirsiniz; bu sinyale özel özelliği kullanırken HTTP `/v1/traces` son ekini koruyun.

```bash
APP_ROLE=inventory SERVICE_NAME=inventory-api SERVER_PORT=8081 \
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4318/v1/traces \
java -jar target/trace-demo-0.0.1-SNAPSHOT.jar
```

```bash
APP_ROLE=checkout SERVICE_NAME=checkout-api SERVER_PORT=8080 \
INVENTORY_BASE_URL=http://localhost:8081 \
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://localhost:4318/v1/traces \
java -jar target/trace-demo-0.0.1-SNAPSHOT.jar
```

İstek göndermeden önce iki süreçten de başlangıç mesajlarını bekleyin. Bu aşamadaki bağlantı reddi genellikle inventory sürecinin henüz dinlememesi veya temel URL’nin yanlış porta bakması demektir.

## 🧪 Adım 5: İstek Gönderin ve Trace’i Kontrol Edin

Checkout uç noktasını çağırın:

```bash
curl -i http://localhost:8080/checkout/SKU-42
```

Yanıtın HTTP 200 ve aşağıdaki gövde olması gerekir:

```text
checkout=SKU-42, available:SKU-42
```

[Jaeger yerel arayüzünü](http://localhost:16686) açın, servis olarak `checkout-api` seçin ve son trace’leri arayın. Dışa aktarım asenkron olduğundan ilk arama boşsa birkaç saniye bekleyip yenileyin. `GET /checkout/{sku}` işleminin trace’ini açın. Tam işlem etiketi enstrümantasyon sürümüne göre değişebilir; ancak trace’te checkout server span’i, inventory çağrısı için bir HTTP client span’i ve inventory server span’i bulunmalıdır. Üçü de aynı trace kimliğini paylaşmalı, inventory server span’i client çağrısının altında görünmelidir.

Bu kontrol yalnızca HTTP yanıtlarının başarılı olduğunu değil, arka ucun span’leri aldığını ve ağ üzerinden aktarımın işleri birleştirdiğini de doğrular. [W3C Trace Context belirtimi](https://www.w3.org/TR/trace-context/), `traceparent` gibi başlıklarla taşınan birlikte çalışabilir bağlamı tanımlar; burada bu aktarımı Boot’un yapılandırdığı istemci üstlenir.

## 🛠️ Adım 6: Eksik veya Ayrışmış Trace’leri Tanılayın

Jaeger sonuç göstermiyorsa önce uç noktayı kontrol edin. Uygulama `4318` portuna erişmeli ve trace’e özel URL `/v1/traces` ile bitmelidir. Jaeger’ın sorunsuz başladığını, iki Java sürecinin de dışa aktarıcı bağlantı hatası vermediğini ve isteğin uygulamaya ulaştığını doğrulayın. Uygulama bir container içindeyse `localhost` o container’ı gösterir, Jaeger container’ını değil; bunun yerine collector servisinin DNS adını kullanın.

Checkout ve inventory span’leri farklı trace kimlikleri altındaysa istemci yapılandırmasını inceleyin. Bean, Spring’in `RestClient.Builder` nesnesini almalıdır; elle oluşturulan bir istemci veya enstrümantasyonsuz ayrı süreç, geçerli bağlamı taşımaz. Ayrıca inventory isteğinin sorguladığınız uygulama örneğine ulaştığını doğrulayın.

Trace’ler aralıklı görünüyorsa örneklemeyi kontrol edin. Demo olasılığı `1.0` olarak ayarlar; üretimdeki örnekleme kök isteklerin çoğunu bilerek elemiş olabilir. Üretime geçerken bilinçli bir üst-bağlam tabanlı örnekleme politikası seçin ve alt servislerin örneklenme kararına uyduğunu doğrulayın. Eksik telemetriyi çözmek için her isteği süresiz olarak örneklemeyin.

---

## 🏁 Sonuç

OpenTelemetry starter’ı Spring’in gelen isteklerini kaydeder; otomatik yapılandırılmış `RestClient.Builder` trace bağlamını inventory servisine taşır ve OTLP bağlantılı span’leri Jaeger’a ulaştırır. Üretime geçişte sonraki adım, OTLP’yi yönetilen bir Collector üzerinden yönlendirmek, her zaman açık örneklemeyi iş yüküne uygun bir politikayla değiştirmek ve span niteliklerinde sır, kişisel veri ya da sınırsız sayıda değer üretip üretmediğini incelemektir.
