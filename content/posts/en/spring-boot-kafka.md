---
title: 'Spring Boot Kafka Integration'
publishedDate: '2026-06-02'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-02'
summary: 'Learn how to integrate Apache Kafka with Spring Boot to send and consume JSON messages through Kafka topics.'
thumbnail: '/images/spring-boot-kafka-thumbnail.webp'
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
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
  - id: 'messaging'
    name: 'Messaging'
    color: 'brown'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Apache Kafka is a distributed event streaming platform that facilitates real-time data processing. This guide demonstrates how to send and consume JSON messages in a Spring Boot application using Kafka.

---

## 🌟 Why Use Kafka?

- Scalable Messaging: Handle large volumes of data seamlessly.
- Fault Tolerance: Ensure data durability and high availability.
- Real-Time Processing: Process and analyze data in real time.
- Integration: Easily integrate Kafka with Spring Boot for efficient development.

---

## 📋 Prerequisites

🕊 Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 🔠 A Java IDE (e.g., IntelliJ IDEA, Eclipse)
- 🔠 Apache Kafka installed and running
- A Kafka topic named `my-topic` on the broker at `localhost:9092`; create it first or use an existing topic with that name.
- A Spring Boot 3.4.x project with Spring Web and, for the Java example, Lombok with annotation processing enabled. You can select these in Spring Initializr; use its matching Maven or Gradle project and wrapper.

Select Java or Kotlin when generating the project and use only that language's tab throughout. The generated main application class must be in `com.example.kafka` or a parent package so component scanning finds the examples.

---

## 🛠️ Step 1: Add Dependencies

To integrate Kafka into your Spring Boot project, add the following dependencies:

- Maven:

```xml filename="pom.xml"
<dependency>
  <groupId>org.springframework.kafka</groupId>
  <artifactId>spring-kafka</artifactId>
</dependency>
```

- Gradle:

```groovy filename="build.gradle"
implementation 'org.springframework.kafka:spring-kafka'
```

---

## 🛠️ Step 2: Configure Kafka

Set up Kafka connection in your `application.properties` or `application.yml` file:

```properties filename="application.properties"
spring.kafka.bootstrap-servers=localhost:9092
spring.kafka.consumer.group-id=my-group
spring.kafka.consumer.auto-offset-reset=earliest
spring.kafka.producer.key-serializer=org.apache.kafka.common.serialization.StringSerializer
spring.kafka.producer.value-serializer=org.springframework.kafka.support.serializer.JsonSerializer
spring.kafka.consumer.value-deserializer=org.springframework.kafka.support.serializer.JsonDeserializer
spring.kafka.consumer.properties.spring.json.trusted.packages=*
```

---

## 🛠️ Step 3: Create a Model for JSON Messages

### Model Class

This model defines the message contract shared across producer, consumer, and controller layers.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="Message.java"
package com.example.kafka.model;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class Message {
    private String id;
    private String content;
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="Message.kt"
package com.example.kafka.model

data class Message(
    val id: String,
    val content: String
)
```

</TabItem>

</Tabs>

---

## 🛠️ Step 4: Implement Kafka Producer and Consumer

### Producer Example

This producer example shows how to publish messages consistently to the target topic.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="KafkaProducer.java"
package com.example.kafka.producer;

import com.example.kafka.model.Message;
import lombok.RequiredArgsConstructor;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class KafkaProducer {

    private final KafkaTemplate<String, Message> kafkaTemplate;

    public void sendMessage(String topic, Message message) {
        kafkaTemplate.send(topic, message);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="KafkaProducer.kt"
package com.example.kafka.producer

import com.example.kafka.model.Message
import org.springframework.kafka.core.KafkaTemplate
import org.springframework.stereotype.Service

@Service
class KafkaProducer(private val kafkaTemplate: KafkaTemplate<String, Message>) {

    fun sendMessage(topic: String, message: Message) {
        kafkaTemplate.send(topic, message)
    }
}
```

</TabItem>

</Tabs>

### Consumer Example

This consumer example demonstrates how incoming messages are read and processed.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="KafkaConsumer.java"
package com.example.kafka.consumer;

import com.example.kafka.model.Message;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Service;

@Service
public class KafkaConsumer {

    @KafkaListener(topics = "my-topic", groupId = "my-group")
    public void consumeMessage(Message message) {
        System.out.println("Received message: " + message);
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="KafkaConsumer.kt"
package com.example.kafka.consumer

import com.example.kafka.model.Message
import org.springframework.kafka.annotation.KafkaListener
import org.springframework.stereotype.Service

@Service
class KafkaConsumer {

    @KafkaListener(topics = ["my-topic"], groupId = "my-group")
    fun consumeMessage(message: Message) {
        println("Received message: $message")
    }
}
```

</TabItem>

</Tabs>

---

### Controller Example

This controller exposes a simple endpoint so you can trigger and verify messaging behavior.

<Tabs groupId="language">

<TabItem value="java" label="Java">

```java filename="KafkaController.java"
package com.example.kafka.controller;

import com.example.kafka.model.Message;
import com.example.kafka.producer.KafkaProducer;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/kafka")
@RequiredArgsConstructor
public class KafkaController {

    private final KafkaProducer kafkaProducer;

    @PostMapping("/publish")
    public String publishMessage(@RequestParam("topic") String topic, @RequestBody Message message) {
        kafkaProducer.sendMessage(topic, message);
        return "Message sent to topic: " + topic;
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="KafkaController.kt"
package com.example.kafka.controller

import com.example.kafka.model.Message
import com.example.kafka.producer.KafkaProducer
import org.springframework.web.bind.annotation.*

@RestController
@RequestMapping("/kafka")
class KafkaController(private val kafkaProducer: KafkaProducer) {

    @PostMapping("/publish")
    fun publishMessage(@RequestParam("topic") topic: String, @RequestBody message: Message): String {
        kafkaProducer.sendMessage(topic, message)
        return "Message sent to topic: $topic"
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

For a Gradle project, use `./gradlew bootRun` instead.

---

## 🧪 Testing the API

You can test the Kafka Producer endpoint using cURL or Postman:

```bash
curl -X POST "http://localhost:8080/kafka/publish?topic=my-topic" \
-H "Content-Type: application/json" \
-d '{"id": "123", "content": "Hello Kafka!"}'
```

The endpoint should respond with `Message sent to topic: my-topic`, and the consumer should log the message.

:::warning
The producer sends asynchronously, so the HTTP response alone does not confirm that Kafka persisted it; check the consumer output and broker connectivity.
:::

---

## 🏁 Conclusion

The producer publishes JSON messages to Kafka, and the consumer reads them from the configured topic. Send a request to the controller and inspect the consumer output.
