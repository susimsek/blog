---
title: 'Spring Boot ve SMTP ile E-posta Gönderimi'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Spring Boot ve SMTP ile düz metin e-posta gönderin, iletiyi Mailpit ile yerelde test edin ve güvenli bir SMTP sağlayıcısı yapılandırın.'
thumbnail: '/images/spring-boot-email-sending-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

E-posta bildirimler için kullanışlıdır, ancak geliştirme uygulaması test iletilerini gerçek gelen kutularına göndermemelidir. Bu yazıda yerel bir SMTP yakalama servisine düz metin ileti gönderecek ve gerçek sağlayıcıya geçerken nelerin değişmesi gerektiğini göreceksiniz.

## 🌟 Neler Yapacaksınız?

`JavaMailSender` kullanan küçük bir komut satırı uygulaması oluşturacak, iletiyi birim testiyle doğrulayacak ve sonucu Mailpit'te inceleyeceksiniz. Uygulama başlangıçta bir kez gönderim yapıp kapanır; HTTP uç noktası veya teslimat kuyruğu içermez.

## 📋 Gereksinimler

- JDK 17 veya üzeri, Maven 3.6.3 veya üzeri ve arka plan servisi çalışan Docker.
- SMTP için boş `1025`, Mailpit arayüzü için boş `8025` yerel bağlantı noktası.
- Yerel örnek için gerçek SMTP hesabı gerekmez.

Aşağıdaki komutları yeni ve boş bir `spring-mail-demo` dizininde çalıştırın. Gösterilen dosya yollarını bu dizine göre oluşturun.

## 🛠️ Adım 1: Bağımlılıkları Ekleyin

Proje kökünde `pom.xml` oluşturun. Spring Boot parent bağımlılık sürümlerini yönetir; mail starter göndericiyi, test starter ise JUnit ve Mockito'yu sağlar.

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>4.0.0</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>spring-mail-demo</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties>
    <java.version>17</java.version>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-mail</artifactId>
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

## 🛠️ Adım 2: Yerel SMTP Yapılandırmasını Ekleyin

`src/main/resources/application.properties` dosyasını oluşturun. Kimlik doğrulaması ve şifreleme kullanmayan bu ayarlar yalnızca yerel yakalama servisi içindir. Mail starter ve `spring.mail.host` bulunduğunda Spring Boot bir `JavaMailSender` oluşturur. Milisaniye cinsinden zaman aşımları, ağ işlemlerinin süresiz beklemesini önler.

```properties filename="application.properties"
spring.mail.host=localhost
spring.mail.port=1025
spring.mail.properties[mail.smtp.connectiontimeout]=5000
spring.mail.properties[mail.smtp.timeout]=3000
spring.mail.properties[mail.smtp.writetimeout]=5000
spring.mail.properties[mail.smtp.auth]=${SMTP_AUTH:false}
spring.mail.properties[mail.smtp.starttls.enable]=${SMTP_STARTTLS_ENABLE:false}
spring.mail.properties[mail.smtp.starttls.required]=${SMTP_STARTTLS_REQUIRED:false}
spring.mail.properties[mail.smtp.ssl.checkserveridentity]=${SMTP_CHECK_SERVER_IDENTITY:false}
demo.mail.from=sender@example.test
demo.mail.to=recipient@example.test
```

## 🛠️ Adım 3: İletiyi Gönderin

`src/main/java/com/example/maildemo/MailService.java` dosyasını oluşturun:

```java filename="MailService.java"
package com.example.maildemo;

import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;

@Service
public class MailService {
    private final JavaMailSender sender;

    public MailService(JavaMailSender sender) {
        this.sender = sender;
    }

    public void send(String from, String to, String subject, String body) {
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(to);
        message.setSubject(subject);
        message.setText(body);
        sender.send(message);
    }
}
```

`src/main/java/com/example/maildemo/MailDemoApplication.java` dosyasını oluşturun:

```java filename="MailDemoApplication.java"
package com.example.maildemo;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
public class MailDemoApplication {
    public static void main(String[] args) {
        SpringApplication.run(MailDemoApplication.class, args);
    }

    @Bean
    CommandLineRunner sendExample(MailService service,
            @Value("${demo.mail.from}") String from,
            @Value("${demo.mail.to}") String to) {
        return args -> {
            service.send(from, to, "Spring Boot SMTP test", "Hello from Spring Boot!");
            System.out.println("SMTP server accepted the message.");
        };
    }
}
```

SMTP hatası başarı mesajı yazılmadan çağırana iletilir. Kabul edilmesi, SMTP sunucusunun iletiyi aldığını gösterir; alıcıya teslim edildiğini göstermez.

## 🧪 Adım 4: İletiyi Test Edin

`src/test/java/com/example/maildemo/MailServiceTest.java` dosyasını oluşturun. Bu test, SMTP sunucusuna bağlanmadan göndericiye verilen iletiyi kontrol eder.

```java filename="MailServiceTest.java"
package com.example.maildemo;

import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class MailServiceTest {
    @Test
    void sendsTheRequestedMessage() {
        JavaMailSender sender = mock(JavaMailSender.class);
        MailService service = new MailService(sender);

        service.send("sender@example.test", "recipient@example.test", "Subject", "Body");

        ArgumentCaptor<SimpleMailMessage> message = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(sender).send(message.capture());
        assertEquals("sender@example.test", message.getValue().getFrom());
        assertArrayEquals(new String[]{"recipient@example.test"}, message.getValue().getTo());
        assertEquals("Subject", message.getValue().getSubject());
        assertEquals("Body", message.getValue().getText());
    }
}
```

Proje kökünde testi çalıştırın:

```bash
mvn test
```

Bir testin başarılı olmasını bekleyin. Bu test SMTP bağlantısını veya teslimatı değil, iletinin oluşturulmasını doğrular.

## ▶️ Adım 5: E-postayı Yakalayın ve İnceleyin

Mailpit'i yalnızca loopback arayüzüne bağlı olarak başlatın; SMTP dinleyicisi iletileri dışarı göndermek yerine yakalar:

```bash
docker run -d --name spring-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27.4
```

Uygulamayı proje kökünde çalıştırın:

```bash
mvn spring-boot:run
```

İşlem `SMTP server accepted the message.` yazdırıp kapanır. [http://localhost:8025](http://localhost:8025) adresini açarak göndereni, alıcıyı, konuyu ve içeriği inceleyin. Bağlantı hatası alırsanız konteynerin çalıştığını ve `1025` bağlantı noktasının boş olduğunu kontrol edin. Gerçek sağlayıcıdaki kimlik doğrulama veya TLS hatalarında sağlayıcının ayarlarını kontrol edin.

İşiniz bittiğinde konteyneri ve yakalanan iletileri silin:

```bash
docker rm -f spring-mailpit
```

## 🛠️ Adım 6: Gerçek SMTP Sağlayıcısını Yapılandırın

Yerel yapılandırma uzak sunucu için güvenli değildir. Kimlik doğrulamalı SMTP ve STARTTLS kullanan bir sağlayıcı için uygulamayı çalıştırmadan önce aynı terminalde şu ortam değişkenlerini ayarlayın. Sunucu adını, adresleri ve parolayı sağlayıcınızın verdiği değerlerle değiştirin; `587` örnektir, bağlantı noktasını ve kimlik doğrulama yöntemini doğrulayın. Kimlik bilgilerini asla commit etmeyin veya herkese açık bir test posta kutusunda gerçek adresler kullanmayın.

```bash
export SPRING_MAIL_HOST='smtp.example.com'
export SPRING_MAIL_PORT='587'
export SPRING_MAIL_USERNAME='your-smtp-username'
export SPRING_MAIL_PASSWORD='your-smtp-password'
export SMTP_AUTH='true'
export SMTP_STARTTLS_ENABLE='true'
export SMTP_STARTTLS_REQUIRED='true'
export SMTP_CHECK_SERVER_IDENTITY='true'
export DEMO_MAIL_FROM='verified-sender@example.com'
export DEMO_MAIL_TO='recipient@example.com'
mvn spring-boot:run
```

Gizli bilgileri yapılandırmaya veya terminal geçmişine yazmak yerine dağıtım platformunuzun gizli bilgi deposunu kullanın. Sağlayıcı uygulama parolası, doğrulanmış gönderen veya başka bir kimlik doğrulama yöntemi gerektirebilir. Bu örnek örtük TLS için değil, STARTTLS içindir; aktarım modu için sağlayıcının yönergelerini izleyin. Testten sonra değişkenleri kaldırın:

```bash
unset SPRING_MAIL_HOST SPRING_MAIL_PORT SPRING_MAIL_USERNAME SPRING_MAIL_PASSWORD
unset SMTP_AUTH SMTP_STARTTLS_ENABLE SMTP_STARTTLS_REQUIRED SMTP_CHECK_SERVER_IDENTITY
unset DEMO_MAIL_FROM DEMO_MAIL_TO
```

Gerçek uygulamada kimlerin ileti gönderebildiğini sınırlayın, alıcı ve içerik girdilerini doğrulayın, gizli bilgileri veya ileti gövdelerini günlüğe yazmayın ve sağlayıcı limitlerini hesaba katın. Sonucu belirsiz hatalardan sonra yeniden denemek yinelenen iletiler üretebilir; gerektiğinde kalıcı kuyruk ve açık bir tekilleştirme stratejisi kullanın. HTML veya ekler için MIME iletileri kullanın, güvenilmeyen içeriği uygun biçimde kaçırın ve ek türleriyle boyutlarını doğrulayın.

[Spring Boot e-posta başvurusu](https://docs.spring.io/spring-boot/reference/io/email.html) gönderici yapılandırmasını ve zaman aşımlarını, [Mailpit Docker kılavuzu](https://mailpit.axllent.org/docs/install/docker/) ise yakalama servisini açıklar.

---

## 🏁 Sonuç

Tek seferlik bir SMTP göndericisi oluşturdunuz, ileti oluşturma işlemini test ettiniz ve yerelde yakalanan e-postayı incelediniz. Gerçek bildirimler göndermeden önce uygulamanıza uygun yetkilendirme, hata yönetimi ve teslimat izleme ekleyin.
