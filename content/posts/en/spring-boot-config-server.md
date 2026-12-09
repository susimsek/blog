---
title: 'Spring Boot Config Server'
publishedDate: '2026-06-09'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-09'
summary: 'Learn how to use Spring Boot Config Server to centralize and manage application configurations efficiently.'
thumbnail: '/images/spring-boot-config-server-thumbnail.webp'
readingTime: '4 min read'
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
  - id: 'spring-cloud'
    name: 'Spring Cloud'
    color: 'pink'
  - id: 'config-server'
    name: 'Config Server'
    color: 'blue'
  - id: 'microservice'
    name: 'Microservice'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot Config Server enables centralized configuration management for distributed applications. This guide sets up a server and a client that reads configuration when it starts.

---

## 🌟 Why Use Config Server?

- Centralized Configuration: Manage application settings in a single place.
- Configuration Refresh: With additional client configuration and a refresh trigger, eligible beans can pick up changes without restarting the service.
- Environment Profiles: Support different configurations for dev, test, and production environments.
- Security & Access Control: Apply authentication, TLS, and secret management appropriate to your deployment.
- Integration with Git: Keep configuration versions managed and trackable.

:::warning
The example in this article does not configure authentication or TLS. Do not expose it publicly or store real secrets in its Git repository.
:::

---

## 📋 Prerequisites

Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 📁 Git Repository (for storing configurations)
- Two separate Spring Boot projects with a compatible Spring Cloud BOM imported in each. For example, Spring Boot 3.5.x uses Spring Cloud 2025.0.x; check the [compatibility table](https://spring.io/projects/spring-cloud/). Add Spring Web to both projects and the Kotlin Spring plugin when using Kotlin.

---

## 🛠️ Step 1: Add Dependencies

Add the necessary dependencies for Spring Cloud Config Server.

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-config-server</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.cloud:spring-cloud-config-server'
```

---

## 🛠️ Step 2: Create the Config Server Application

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ConfigServerApplication.java"
package com.example.configserver;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.cloud.config.server.EnableConfigServer;

@SpringBootApplication
@EnableConfigServer
public class ConfigServerApplication {
    public static void main(String[] args) {
        SpringApplication.run(ConfigServerApplication.class, args);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ConfigServerApplication.kt"
package com.example.configserver

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.cloud.config.server.EnableConfigServer

@SpringBootApplication
@EnableConfigServer
class ConfigServerApplication

fun main(args: Array<String>) {
    runApplication<ConfigServerApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 3: Configure the Config Server

Create an `application.yml` file to specify the Git repository for storing configurations.

```yaml filename="application.yml"
server:
  port: 8888
spring:
  cloud:
    config:
      server:
        git:
          uri: https://github.com/example/config-repo
          default-label: main
```

> Note: Replace `https://github.com/example/config-repo` with your actual Git repository.

---

## 🛠️ Step 4: Create a Configuration Repository

In your Git repository (e.g., `config-repo`), create an `application.yml` file with the following content:

```yaml filename="application.yml"
config.key: 'Hello from Config Server!'
```

Commit and push the file to the repository:

```bash
git add application.yml
git commit -m "Add config properties"
git push origin main
```

---

## ▶️ Running the Config Server

Start the Config Server application:

```bash
./mvnw spring-boot:run
```

or using Gradle:

```bash
gradle bootRun
```

Verify it is running by accessing:

```bash
curl -X GET http://localhost:8888/application/default
```

Expected Output:

```json filename="config.json"
{
  "name": "application",
  "profiles": ["default"],
  "propertySources": [
    {
      "name": "https://github.com/example/config-repo/application.yml",
      "source": {
        "config.key": "Hello from Config Server!"
      }
    }
  ]
}
```

---

## 🛠️ Step 5: Configure a Client Application

### Add Dependencies

First, include the Config Client starter so this service can pull centralized configuration during bootstrap.

Maven:

```xml filename="pom.xml"
<dependency>
    <groupId>org.springframework.cloud</groupId>
    <artifactId>spring-cloud-starter-config</artifactId>
</dependency>
```

Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.cloud:spring-cloud-starter-config'
```

### Client Application Configuration

In the client's `application.yml`, add the following. The client requires the server to be available at startup:

```yaml filename="application.yml"
spring:
  application:
    name: config-client
  config:
    import: 'configserver:http://localhost:8888'
```

### Client Application Code

The sample below provides a minimal client implementation so you can validate the server integration end to end.

This client reads the value at startup and does not automatically poll for or apply later changes. To refresh eligible beans without restarting, configure refresh behavior such as `@RefreshScope` and a refresh trigger; if exposing an Actuator refresh endpoint, secure it. These steps are outside this example. See the [Spring Cloud refresh documentation](https://docs.spring.io/spring-cloud-commons/reference/4.3/spring-cloud-commons/application-context-services.html#refresh-scope) for details.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ConfigClientApplication.java"
package com.example.configclient;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.beans.factory.annotation.Value;

@SpringBootApplication
@RestController
@RequestMapping("/config")
public class ConfigClientApplication {

  @Value("${config.key:not found}")
  private String configValue;

  @GetMapping
  public String getConfigValue() {
    return "Config Value: " + configValue;
  }

  public static void main(String[] args) {
    SpringApplication.run(ConfigClientApplication.class, args);
  }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ConfigClientApplication.kt"
package com.example.configclient

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import org.springframework.beans.factory.annotation.Value

@SpringBootApplication
@RestController
@RequestMapping("/config")
class ConfigClientApplication {

    @Value("\${config.key:not found}")
    private lateinit var configValue: String

    @GetMapping
    fun getConfigValue(): String {
        return "Config Value: $configValue"
    }
}

fun main(args: Array<String>) {
    runApplication<ConfigClientApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## ▶️ Running the Client Application

Run the Config Client application:

```bash
./mvnw spring-boot:run
```

or using Gradle:

```bash
gradle bootRun
```

Retrieve the configuration from Config Server:

```bash
curl -X GET http://localhost:8080/config
```

Expected Output:

```plaintext filename="snippet.txt"
Config Value: Hello from Config Server!
```

---

## 🏁 Conclusion

The Config Server reads settings from a configuration repository, and the client retrieves them through Spring Cloud Config. Start the server before the client when trying the example.
