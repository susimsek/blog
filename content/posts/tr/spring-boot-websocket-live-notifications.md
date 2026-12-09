---
title: 'Spring Boot’ta WebSocket ile Gerçek Zamanlı Bildirimler'
publishedDate: '2026-12-05'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'Spring Boot, WebSocket üzerinden STOMP ve doğrulanan bir HTTP isteğiyle yerel bir gerçek zamanlı bildirim örneği oluşturun.'
thumbnail: '/images/spring-boot-websocket-live-notifications-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

WebSocket, sunucunun tarayıcı sorgulaması olmadan bildirim gönderebilmesi için bağlantıyı açık tutar. Bu yazıda HTTP isteğiyle yayın yapan ve bildirimi WebSocket üzerinden STOMP ile bağlı tüm tarayıcılara ulaştıran küçük bir yerel örnek geliştireceğiz.

## 🌟 Genel Bakış

Tarayıcı `/ws` adresine bağlanır, `/topic/notifications` hedefine abone olur ve `POST /api/notifications` ile gönderilen bildirimleri gösterir. Yayını Spring'in bellek içi basit aracısı yönlendirir. Bu aracı kalıcı bir kuyruk veya kümelenmiş bir mesaj aracısı değildir; bağlantısı kesilen aboneler mesajları kaçırır. Ayrıntılar için [STOMP rehberine](https://docs.spring.io/spring-framework/reference/6.2/web/websocket/stomp/enable.html) ve [basit aracının sınırlarına](https://docs.spring.io/spring-framework/reference/6.2/web/websocket/stomp/handle-broker-relay.html) bakın.

## 📋 Gereksinimler

- Java 17 veya üzeri ve Maven 3.6.3 veya üzeri. Örnek Spring Boot `3.5.16` sürümünü sabitler; parent POM başlangıç bağımlılıklarının sürümlerini yönetir. Bkz. [sistem gereksinimleri](https://docs.spring.io/spring-boot/3.5/system-requirements.html).
- Güncel bir tarayıcı, `curl` ve Maven Central erişimi. `8080` portu boş olmalıdır.
- `notification-demo` adlı boş bir dizin. Aşağıdaki komutları bu dizinde çalıştırın.

:::warning
Örnek yalnızca yerel arayüze bağlanır ve kimlik doğrulaması içermez; sadece güvenilir bir geliştirme makinesinde kullanın. Herhangi bir yerel süreç yayın yapabilir veya abone olabilir.
:::

## 🛠️ Adım 1: Uygulamayı Oluşturun

Proje kökünde `pom.xml` dosyasını oluşturun:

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
  <groupId>example</groupId>
  <artifactId>notification-demo</artifactId>
  <version>1.0.0</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-websocket</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
  </dependencies>
  <build><plugins><plugin>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-maven-plugin</artifactId>
  </plugin></plugins></build>
</project>
```

`src/main/java/example/NotificationApplication.java` dosyasını oluşturun:

```java filename="NotificationApplication.java"
package example;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class NotificationApplication {
    public static void main(String[] args) {
        SpringApplication.run(NotificationApplication.class, args);
    }
}
```

`src/main/java/example/WebSocketConfig.java` dosyasını oluşturun:

```java filename="WebSocketConfig.java"
package example;

import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {
    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws");
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic");
        registry.setApplicationDestinationPrefixes("/app");
    }
}
```

Uç nokta varsayılan olarak aynı origin'den gelen tarayıcı bağlantı isteklerini kabul eder. `/topic` aracıya yönlendirilir; `/app` uygulama mesaj işleyicileri için ayrılmıştır, ancak bu örnekte böyle bir işleyici yoktur. Origin kontrolü kimlik doğrulaması değildir: tarayıcı dışı istemciler origin başlığını taklit edebilir. Bkz. [izin verilen origin'ler](https://docs.spring.io/spring-framework/reference/6.2/web/websocket/server.html#websocket-server-allowed-origins).

`src/main/java/example/NotificationController.java` dosyasını oluşturun:

```java filename="NotificationController.java"
package example;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/notifications")
public class NotificationController {
    private final SimpMessagingTemplate messaging;

    public NotificationController(SimpMessagingTemplate messaging) {
        this.messaging = messaging;
    }

    record Notification(String message) {}

    @PostMapping
    public ResponseEntity<Void> publish(@RequestBody Notification input) {
        if (input.message() == null || input.message().isBlank()
                || input.message().length() > 200) {
            return ResponseEntity.badRequest().build();
        }
        messaging.convertAndSend("/topic/notifications", input);
        return ResponseEntity.status(HttpStatus.ACCEPTED).build();
    }
}
```

`202 Accepted`, uygulamanın yayını ilettiği anlamına gelir; herhangi bir abonenin mesajı aldığını garanti etmez. Boş veya 200 UTF-16 kod biriminden uzun mesajlar `400` döndürür; hatalı JSON da `400` döndürür.

Sunucuyu yerel arayüze bağlamak için `src/main/resources/application.properties` dosyasını oluşturun:

```properties filename="application.properties"
server.address=127.0.0.1
server.port=8080
```

## 🛠️ Adım 2: Tarayıcı Abonesini Ekleyin

`src/main/resources/static/index.html` dosyasını oluşturun. Bu küçük STOMP 1.2 istemcisi yalnızca örneğin ürettiği metin çerçevelerini işler; genel amaçlı bir STOMP uygulaması değildir.

```html filename="index.html"
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Notifications</title>
  </head>
  <body>
    <h1>Notifications</h1>
    <p id="status">Connecting...</p>
    <ul id="messages"></ul>
    <script>
      const status = document.querySelector('#status');
      const list = document.querySelector('#messages');
      const socket = new WebSocket(`ws://${location.host}/ws`);
      let buffer = '';

      socket.addEventListener('open', () => {
        socket.send('CONNECT\naccept-version:1.2\nhost:localhost\nheart-beat:0,0\n\n\0');
      });
      socket.addEventListener('message', event => {
        buffer += event.data;
        let end;
        while ((end = buffer.indexOf('\0')) !== -1) {
          const frame = buffer.slice(0, end).replace(/^\n+/, '');
          buffer = buffer.slice(end + 1);
          const separator = frame.indexOf('\n\n');
          if (separator < 0) continue;
          const command = frame.slice(0, separator).split('\n')[0];
          if (command === 'CONNECTED') {
            socket.send('SUBSCRIBE\nid:notifications\ndestination:/topic/notifications\n\n\0');
            status.textContent = 'Connected';
          } else if (command === 'MESSAGE') {
            try {
              const item = document.createElement('li');
              item.textContent = JSON.parse(frame.slice(separator + 2)).message;
              list.appendChild(item);
            } catch {
              status.textContent = 'Invalid message';
            }
          } else if (command === 'ERROR') {
            status.textContent = 'STOMP error';
            socket.close();
          }
        }
      });
      socket.addEventListener('error', () => {
        status.textContent = 'Connection error';
      });
      socket.addEventListener('close', () => {
        status.textContent = 'Disconnected';
      });
      window.addEventListener('pagehide', () => socket.close());
    </script>
  </body>
</html>
```

STOMP bağlantısı kurulup abonelik çerçevesi gönderildiğinde durum `Connected` olur; bu bir aracı onayı değildir. Sayfa `textContent` kullandığından bildirim metni HTML olarak yorumlanmaz. İstemci yeniden bağlanmaz; heartbeat, ikili çerçeve, gömülü NUL veya tüm STOMP özelliklerini işlemez. Gerçek bir uygulamada bakımı yapılan bir STOMP istemcisi kullanın.

## ▶️ Adım 3: Çalıştırın ve Yayınlayın

Sunucuyu `notification-demo` dizininden başlatın:

```bash
mvn spring-boot:run
```

`http://localhost:8080/` adresini iki sekmede açın ve her ikisinde de `Connected` görünmesini bekleyin. Başka bir terminalden bildirim gönderin:

```bash
curl -i -X POST http://localhost:8080/api/notifications \
  -H 'Content-Type: application/json' \
  -d '{"message":"Build complete"}'
```

Yanıt boş gövdeli `HTTP/1.1 202` olur; iki sekmede de `Build complete` görünür. Bu basit istemci abonelik onayı istemediği için bağlantıdan sonra yayınlamadan önce kısa bir süre bekleyin. Sonradan açılan sekme önceki mesajları almaz.

## 🧪 Adım 4: Hataları Kontrol Edin ve Temizleyin

Geçersiz girdileri deneyin:

```bash
curl -i -X POST http://localhost:8080/api/notifications \
  -H 'Content-Type: application/json' -d '{"message":""}'
curl -i -X POST http://localhost:8080/api/notifications \
  -H 'Content-Type: application/json' -d '{'
```

Her iki istek de `400` döndürür. Sayfa bağlı görünmüyorsa sunucu günlüğünü ve portu kontrol edin; dosyayı doğrudan açmak yerine tam olarak `http://localhost:8080/` adresini kullanın ve tarayıcı konsoluna bakın. Sekmeyi kapatmak soketi kapatır; sunucuyu Ctrl+C ile durdurun. Temizlenecek bir veritabanı veya konteyner yoktur.

### Güvenlik ve Üretim Sınırları

Herhangi bir yerel süreç yayın yapabilir veya abone olabilir; STOMP istemcileri aracı hedeflerine mesaj gönderebilir. Kimlik ve hedef yetkilendirmesi, CSRF koruması, hız sınırı, tekrar oynatma, kalıcılık, teslim onayı veya yatay ölçekleme yoktur. Bu örneği olduğu gibi dış erişime açmayın. Üretimde HTTP bağlantı isteğini doğrulayın; STOMP `SUBSCRIBE` ve `SEND` hedeflerini ve HTTP yayıncısını yetkilendirin; uygun yerlerde CSRF koruması uygulayın; origin ve yükü doğrulayın; HTTPS/WSS kullanın. Aracı geçişini, kalıcı depolamayı ve kurtarmayı değerlendirin. Seçtiğiniz kimlik doğrulama modeli için [Spring Security WebSocket rehberini](https://docs.spring.io/spring-security/reference/servlet/integrations/websocket.html) inceleyin.

---

## 🏁 Sonuç

HTTP isteğinden WebSocket abonelerine yerel yayın yapan bir örnek kurduk; mesaj teslimini ve geçersiz girdileri gözlemledik. Kimlik doğrulama, mesaj kalıcılığı, yeniden bağlantı ve çoklu örnek desteği üretim için ayrıca ele alınmalıdır.
