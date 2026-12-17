---
title: 'Spring Boot AI Integration'
publishedDate: '2026-06-14'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-14'
summary: 'Learn how to integrate AI models into Spring Boot applications using Spring AI for modular, portable, and observable AI workflows.'
thumbnail: '/images/spring-boot-ai-thumbnail.webp'
readingTime: '3 min read'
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
  - id: 'spring-ai'
    name: 'Spring AI'
    color: 'orange'
  - id: 'ai'
    name: 'Artificial Intelligence'
    color: 'pink'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring AI is a framework for AI engineering that applies Spring’s portability and modular design principles to AI workloads. It lets you build AI-driven applications using familiar Spring idioms and POJOs.

---

## 🌟 Why Use Spring AI?

- Provider abstraction: Share application code across providers, while adapting dependencies, configuration, models, and provider-specific capabilities.
- POJO-based design: Model AI inputs and outputs as plain Java/Kotlin objects for type safety and easy integration.
- Structured outputs: Automatically map model responses to your domain objects.
- Vector store integration: Seamless support for major vector databases (Chroma, Pinecone, Redis, etc.) via a unified API.
- Tool/function calling: Enable LLMs to invoke custom functions or services for real-time data.
- Observability & evaluation: Metrics and evaluation utilities help assess AI operations; they do not guarantee detection of hallucinations.
- Chat abstractions: Fluent ChatClient API, similar to Spring’s WebClient, for building conversational agents.
- Retrieval-augmented generation (RAG): Simplify document-based QA and memory-backed chat with advisors and memory APIs.

---

## 📋 Prerequisites

Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 🐳 Spring Boot 3.4.x or 3.5.x with Spring AI 1.0.9
- 🔑 OpenAI API Key (set as environment variable `OPENAI_API_KEY`)

---

## 🛠️ Step 1: Add Dependencies

Use a Spring Boot parent and import the Spring AI BOM. These are excerpts for an existing Maven project; see the [Spring AI 1.0 compatibility guide](https://docs.spring.io/spring-ai/reference/1.0/getting-started.html).

<Tabs>

<TabItem value="maven" label="Maven">

```xml filename="pom.xml"
<dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>org.springframework.ai</groupId>
      <artifactId>spring-ai-bom</artifactId>
      <version>1.0.9</version>
      <type>pom</type>
      <scope>import</scope>
    </dependency>
  </dependencies>
</dependencyManagement>
<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.ai</groupId>
    <artifactId>spring-ai-starter-model-openai</artifactId>
  </dependency>
</dependencies>
```

</TabItem>

<TabItem value="gradle" label="Gradle">

```groovy filename="build.gradle"
dependencies {
  implementation platform('org.springframework.ai:spring-ai-bom:1.0.9')
  implementation 'org.springframework.boot:spring-boot-starter-web'
  implementation 'org.springframework.ai:spring-ai-starter-model-openai'
}
```

</TabItem>

</Tabs>

The Gradle excerpt also assumes an existing Spring Boot 3.4.x or 3.5.x project with Spring Boot dependency management enabled.

---

## 🛠️ Step 2: Configuration

In `application.yml`, configure your OpenAI key and set the ChatClient model:

```yaml filename="application.yml"
spring:
  ai:
    openai:
      api-key: ${OPENAI_API_KEY}
      chat:
        options:
          model: gpt-4.1-mini
```

:::warning
The endpoint is a local demonstration: a real deployment needs authentication, rate and spending limits, input validation, and a policy for sensitive prompts. Model access and responses depend on the provider account; do not commit the API key.
:::

---

## 🛠️ Step 3: Implement the Service Layer

Create an `AIService` to wrap your ChatClient. Inject `ChatClient.Builder` and build the client.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="AIService.java"
package com.example.ai.service;

import org.springframework.ai.chat.client.ChatClient;
import org.springframework.stereotype.Service;

@Service
public class AIService {
    private final ChatClient chatClient;

    public AIService(ChatClient.Builder builder) {
        this.chatClient = builder.build();
    }

    public String getJoke(String topic) {
        return chatClient.prompt()
                .user(u -> u.text("Tell me a joke about {topic}").param("topic", topic))
                .call()
                .content();
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="AIService.kt"
package com.example.ai.service

import org.springframework.ai.chat.client.ChatClient
import org.springframework.stereotype.Service

@Service
class AIService(builder: ChatClient.Builder) {
    private val chatClient: ChatClient = builder.build()

    fun getJoke(topic: String): String {
        return chatClient.prompt()
            .user { it.text("Tell me a joke about {topic}").param("topic", topic) }
            .call()
            .content()
    }
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 4: Expose a REST Controller

Create a `ChatController` to expose your AIService over HTTP.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="ChatController.java"
package com.example.ai.controller;

import com.example.ai.service.AIService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ChatController {

    private final AIService aiService;

    public ChatController(AIService aiService) {
        this.aiService = aiService;
    }

    @GetMapping("/joke")
    public String getJoke(@RequestParam(defaultValue = "dogs") String topic) {
        return aiService.getJoke(topic);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="ChatController.kt"
package com.example.ai.controller

import com.example.ai.service.AIService
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController

@RestController
class ChatController(private val aiService: AIService) {

    @GetMapping("/joke")
    fun getJoke(@RequestParam(defaultValue = "dogs") topic: String): String {
        return aiService.getJoke(topic)
    }
}
```

</TabItem>

</Tabs>

---

## ▶️ Running the Application

Start your Spring Boot app:

```bash
./mvnw spring-boot:run
# or
gradle bootRun
```

---

## 🧪 Testing the Integration

Call your service via HTTP:

```bash
curl -X GET "http://localhost:8080/joke?topic=dogs"
# Returns a dog joke generated by the AI model.
```

---

## 🏁 Conclusion

The controller delegates chat requests to a service built around `ChatClient`. Set the API key through the environment before running the example.
