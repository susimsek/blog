---
title: 'Send Email with Spring Boot and SMTP'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Send a plain-text email with Spring Boot and SMTP, test the message locally with Mailpit, and configure a secure SMTP provider.'
thumbnail: '/images/spring-boot-email-sending-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Email is useful for notifications, but a development application should not send test messages to real inboxes. This tutorial sends one plain-text message to a local SMTP capture service and shows what must change for a real provider.

## 🌟 What You Will Build

You will create a small command-line application using `JavaMailSender`, verify its message with a unit test, and inspect the result in Mailpit. It sends once at startup and exits; it does not expose an HTTP endpoint or implement a delivery queue.

## 📋 Prerequisites

- JDK 17 or later, Maven 3.6.3 or later, and Docker with its daemon running.
- An available local port `1025` for SMTP and `8025` for the Mailpit interface.
- No real SMTP account is needed for the local example.

Run the following commands in a new, empty `spring-mail-demo` directory. Create the paths shown below relative to that directory.

## 🛠️ Step 1: Add the Dependencies

Create `pom.xml` at the project root. The Spring Boot parent manages dependency versions; the mail starter supplies the mail sender and the test starter supplies JUnit and Mockito.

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

## 🛠️ Step 2: Configure Local SMTP

Create `src/main/resources/application.properties`. These unauthenticated, unencrypted settings are only for the local capture service. Spring Boot creates a `JavaMailSender` when the mail starter and `spring.mail.host` are present. The timeouts are milliseconds and prevent indefinitely blocked network operations.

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

## 🛠️ Step 3: Send a Message

Create `src/main/java/com/example/maildemo/MailService.java`:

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

Create `src/main/java/com/example/maildemo/MailDemoApplication.java`:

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

An SMTP failure propagates instead of printing success. Acceptance means the SMTP server accepted the message, not that a recipient received it.

## 🧪 Step 4: Test the Message

Create `src/test/java/com/example/maildemo/MailServiceTest.java`. This checks the message passed to the sender without contacting an SMTP server.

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

Run the test from the project root:

```bash
mvn test
```

Expect one passing test. This verifies message construction, not SMTP connectivity or delivery.

## ▶️ Step 5: Capture and Inspect the Email

Start Mailpit bound to loopback only; its SMTP listener captures messages instead of delivering them externally:

```bash
docker run -d --name spring-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27.4
```

Run the application in the project root:

```bash
mvn spring-boot:run
```

The process prints `SMTP server accepted the message.` and exits. Open [http://localhost:8025](http://localhost:8025) and inspect the sender, recipient, subject, and body. If the application reports a connection error, check that the container is running and that port `1025` is free. An authentication or TLS error against a real provider requires checking that provider's settings.

When finished, remove the container and its captured messages:

```bash
docker rm -f spring-mailpit
```

## 🛠️ Step 6: Configure a Real SMTP Provider

The local configuration is not secure for a remote server. For a provider that uses authenticated SMTP with STARTTLS, set the following environment variables in the same shell before running the application. Replace the host, addresses, and secret with values supplied by the provider; `587` is an example, so confirm the port and authentication method. Never commit credentials or use real addresses with a publicly exposed test mailbox.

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

Use your deployment platform's secret store instead of embedding secrets in configuration or shell history. The provider may require an app password, a verified sender, or another authentication mechanism. This example is for STARTTLS, not implicit TLS; follow the provider's instructions for its transport mode. Unset the variables after testing:

```bash
unset SPRING_MAIL_HOST SPRING_MAIL_PORT SPRING_MAIL_USERNAME SPRING_MAIL_PASSWORD
unset SMTP_AUTH SMTP_STARTTLS_ENABLE SMTP_STARTTLS_REQUIRED SMTP_CHECK_SERVER_IDENTITY
unset DEMO_MAIL_FROM DEMO_MAIL_TO
```

For a real application, restrict who can trigger messages, validate recipient and content inputs, avoid logging secrets or message bodies, and account for provider limits. Retries can create duplicates after ambiguous failures; use a durable queue and an explicit deduplication strategy when needed. For HTML or attachments, use MIME messages, escape untrusted content, and validate attachment types and sizes.

The [Spring Boot email reference](https://docs.spring.io/spring-boot/reference/io/email.html) documents sender configuration and timeouts; [Mailpit's Docker guide](https://mailpit.axllent.org/docs/install/docker/) documents the capture service.

---

## 🏁 Conclusion

You built a one-shot SMTP sender, tested its message construction, and inspected a locally captured email. Before sending real notifications, add application-specific authorization, failure handling, and delivery monitoring.
