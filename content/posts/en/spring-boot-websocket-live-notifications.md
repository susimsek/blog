---
title: 'Real-Time Notifications with WebSocket in Spring Boot'
publishedDate: '2026-12-05'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Build a local Spring Boot notification demo with STOMP over WebSocket, a browser subscriber, and a validated HTTP publisher.'
thumbnail: '/images/spring-boot-websocket-live-notifications-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

WebSocket keeps a connection open so a server can push notifications without browser polling. This tutorial builds a small local broadcast demo: an HTTP request publishes a message, and every connected browser receives it over STOMP on WebSocket.

## 🌟 Overview

The browser connects to `/ws`, subscribes to `/topic/notifications`, and displays messages sent by `POST /api/notifications`. Spring's in-memory simple broker routes the broadcast. It is neither a persistent queue nor a clustered broker; disconnected subscribers miss messages. See Spring's [STOMP guide](https://docs.spring.io/spring-framework/reference/6.2/web/websocket/stomp/enable.html) and [simple broker limitations](https://docs.spring.io/spring-framework/reference/6.2/web/websocket/stomp/handle-broker-relay.html).

## 📋 Prerequisites

- Java 17 or later and Maven 3.6.3 or later; the example pins Spring Boot `3.5.16`, whose parent manages the starter versions. See the [system requirements](https://docs.spring.io/spring-boot/3.5/system-requirements.html).
- A modern browser, `curl`, and access to Maven Central. Port `8080` must be free.
- An empty directory named `notification-demo`. Run the commands below inside it.

:::warning
This demo binds to loopback and has no authentication; use it only on a trusted development machine. Any local process can publish or subscribe.
:::

## 🛠️ Step 1: Create the Application

Create `pom.xml` in the project root:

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

Create `src/main/java/example/NotificationApplication.java`:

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

Create `src/main/java/example/WebSocketConfig.java`:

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

The endpoint accepts same-origin browser handshakes by default. `/topic` routes to the broker; `/app` is reserved for application message handlers, although this example defines none. Origin checks are not authentication: non-browser clients can forge an origin header. See [allowed origins](https://docs.spring.io/spring-framework/reference/6.2/web/websocket/server.html#websocket-server-allowed-origins).

Create `src/main/java/example/NotificationController.java`:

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

`202 Accepted` means the application submitted the broadcast, not that any subscriber received it. Blank messages and messages longer than 200 UTF-16 code units return `400`; malformed JSON also returns `400`.

Bind the server to the local interface in `src/main/resources/application.properties`:

```properties filename="application.properties"
server.address=127.0.0.1
server.port=8080
```

## 🛠️ Step 2: Add a Browser Subscriber

Create `src/main/resources/static/index.html`. This deliberately small STOMP 1.2 client handles the text frames produced by this demo; it is not a general-purpose STOMP implementation.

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

The status changes to `Connected` after STOMP connects and the subscription frame is sent; it is not a broker receipt. The page uses `textContent`, so notification text is not interpreted as HTML. It does not reconnect, negotiate heartbeats, handle binary frames, embedded NULs, or implement every STOMP frame feature. Use a maintained STOMP client for a real application.

## ▶️ Step 3: Run and Publish

Start the server from `notification-demo`:

```bash
mvn spring-boot:run
```

Open `http://localhost:8080/` in two tabs and wait for `Connected` in both. In another terminal, send a notification:

```bash
curl -i -X POST http://localhost:8080/api/notifications \
  -H 'Content-Type: application/json' \
  -d '{"message":"Build complete"}'
```

The response is `HTTP/1.1 202` with an empty body; both tabs show `Build complete`. Wait briefly after connecting before publishing because this minimal client does not request a subscription receipt. A tab opened later will not receive earlier messages.

## 🧪 Step 4: Check Failures and Clean Up

Try invalid input:

```bash
curl -i -X POST http://localhost:8080/api/notifications \
  -H 'Content-Type: application/json' -d '{"message":""}'
curl -i -X POST http://localhost:8080/api/notifications \
  -H 'Content-Type: application/json' -d '{'
```

Both requests return `400`. If the page remains disconnected, check the server log and port, use the exact `http://localhost:8080/` URL rather than opening the file directly, and inspect the browser console. Closing a tab closes its socket; stop the server with Ctrl+C. No database or container needs cleanup.

### Security and Production Limits

Any local process can publish or subscribe, and STOMP clients can send to broker destinations; there is no identity, destination authorization, CSRF protection, rate limit, replay, persistence, delivery acknowledgement, or horizontal scaling. Never expose this demo as-is. For production, authenticate the HTTP handshake, authorize both STOMP `SUBSCRIBE` and `SEND` destinations and the HTTP publisher, enforce CSRF protections where applicable, validate origins and payloads, use HTTPS/WSS, and consider a broker relay plus durable storage and recovery. Review [Spring Security's WebSocket guidance](https://docs.spring.io/spring-security/reference/servlet/integrations/websocket.html) for the chosen authentication model.

---

## 🏁 Conclusion

You built a local HTTP-to-WebSocket broadcast and observed both delivery and invalid-input handling. Authentication, message durability, reconnects, and multi-instance operation remain separate production work.
