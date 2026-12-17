---
title: 'Spring Boot Actuator'
publishedDate: '2026-05-28'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-05-28'
summary: 'Learn how to use Spring Boot Actuator to monitor and manage your applications with ease. Includes endpoints, customization, and security examples.'
thumbnail: '/images/spring-boot-actuator-thumbnail.webp'
readingTime: '2 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'actuator'
    name: 'Actuator'
    color: 'orange'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'cyan'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot Actuator provides production-ready features to monitor and manage your applications. This guide explores Actuator's capabilities, how to enable it, and secure its endpoints.

---

## 🌟 Why Use Spring Boot Actuator?

Spring Boot Actuator allows developers to:

- Monitor application health
- Gather metrics and information
- Expose management endpoints for operational tasks

---

## 📋 Prerequisites

📋 Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 💼 Maven or Gradle installed
- 🄄 A Java IDE (e.g., IntelliJ IDEA, Eclipse)

---

## 🛠️ Step 1: Add Dependencies

To enable Actuator, add the following dependency to your Spring Boot project:

- Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-actuator</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-web</artifactId>
</dependency>
<dependency>
  <groupId>org.springframework.boot</groupId>
  <artifactId>spring-boot-starter-security</artifactId>
</dependency>
```

- Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.boot:spring-boot-starter-actuator'
implementation 'org.springframework.boot:spring-boot-starter-web'
implementation 'org.springframework.boot:spring-boot-starter-security'
```

---

## 🛠️ Step 2: Enable Actuator Endpoints

Expose the selected endpoints over HTTP in `application.properties`.

:::warning
Exposure alone does not secure them; the security configuration below requires an administrator.
:::

### Configuration Example:

Use this configuration as a baseline and adjust values for your local or production environment.

```properties filename="application.properties"
management.endpoints.web.exposure.include=health,info,metrics
management.endpoint.health.show-details=when-authorized
```

---

## 🛠️ Step 3: Using Actuator Endpoints

Here are some commonly used Actuator endpoints:

- `/actuator/health`: Provides application health status.
- `/actuator/info`: Displays application metadata.
- `/actuator/metrics`: Offers application performance metrics.

Configure the administrator account described in Step 5 before calling these endpoints.

Example:

```bash
curl -u "$SPRING_SECURITY_USER_NAME:$SPRING_SECURITY_USER_PASSWORD" http://localhost:8080/actuator/health
```

---

## 🛠️ Step 4: Customize Actuator Endpoints

You can customize Actuator endpoints to suit your needs. For example, you can define additional metadata in the `application.properties` file for the `/actuator/info` endpoint:

```properties filename="application.properties"
management.info.env.enabled=true
info.app.name=My Application
info.app.version=1.0.0
info.app.description=Spring Boot Actuator Example
```

---

## 🛠️ Step 5: Secure Actuator Endpoints

For this local example, set `SPRING_SECURITY_USER_NAME`, `SPRING_SECURITY_USER_PASSWORD`, and `SPRING_SECURITY_USER_ROLES=ADMIN` in the environment before starting the application. Choose a strong password and do not commit it. The following filter chain requires the `ADMIN` role for Actuator and authentication for other requests. Configure appropriate identity management and HTTPS for production.

For Kotlin, use a Spring Initializr project with the `kotlin-spring` compiler plugin so the configuration class can be proxied.

<Tabs>

<TabItem value="java" label="Java">

Example Security Configuration

```java filename="SecurityConfig.java"
package com.example.demo.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Bean;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class SecurityConfig {

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http.authorizeHttpRequests(requests -> requests
                .requestMatchers("/actuator/**").hasRole("ADMIN")
                .anyRequest().authenticated())
            .httpBasic(Customizer.withDefaults());
        return http.build();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

Example Security Configuration

```kotlin filename="SecurityConfig.kt"
package com.example.demo.config

import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.security.config.Customizer
import org.springframework.security.config.annotation.web.builders.HttpSecurity
import org.springframework.security.web.SecurityFilterChain

@Configuration
class SecurityConfig {

    @Bean
    fun securityFilterChain(http: HttpSecurity): SecurityFilterChain {
        http.authorizeHttpRequests { requests ->
            requests.requestMatchers("/actuator/**").hasRole("ADMIN")
                .anyRequest().authenticated()
        }.httpBasic(Customizer.withDefaults())
        return http.build()
    }
}
```

</TabItem>

</Tabs>

---

## ▶️ Running the Application

Run the application using the following command:

```bash
./mvnw spring-boot:run
```

Access the Actuator endpoints at:

```text
http://localhost:8080/actuator/health
```

---

## 🧪 Test the API

You can test the Actuator endpoints using cURL or browser:

- Health Endpoint:

```bash
curl -u "$SPRING_SECURITY_USER_NAME:$SPRING_SECURITY_USER_PASSWORD" http://localhost:8080/actuator/health
```

- Info Endpoint:

```bash
curl -u "$SPRING_SECURITY_USER_NAME:$SPRING_SECURITY_USER_PASSWORD" http://localhost:8080/actuator/info
```

---

## 🏁 Conclusion

Actuator exposes health, information, and metrics endpoints; the configuration also shows how to restrict access. Review which endpoints you need before exposing them.
