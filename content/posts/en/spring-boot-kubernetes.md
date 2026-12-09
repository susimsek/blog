---
title: 'Spring Boot Kubernetes Integration'
publishedDate: '2026-06-07'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-06-07'
summary: 'Learn how to deploy Spring Boot applications on Kubernetes for scalable, containerized microservices.'
thumbnail: '/images/spring-boot-kubernetes-thumbnail.webp'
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
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'microservice'
    name: 'Microservice'
    color: 'orange'
  - id: 'containerization'
    name: 'Containerization'
    color: 'orange'
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Spring Boot seamlessly integrates with Kubernetes to provide scalable, containerized applications. This guide explores how to deploy and manage Spring Boot applications in a Kubernetes cluster.

---

## 🌟 Why Use Kubernetes for Spring Boot?

- Scalability: Automatically scale applications based on traffic.
- Self-Healing: Kubernetes restarts failed containers automatically.
- Declarative Configuration: Manage infrastructure with YAML configurations.
- Load Balancing & Service Discovery: Built-in support for routing requests efficiently.
- Efficient Resource Utilization: Optimize CPU and memory usage dynamically.

---

## 📋 Prerequisites

Ensure you have the following:

- ☕ Java Development Kit (JDK) 17+
- 📦 Maven or Gradle installed
- 🛠 Docker installed and running
- 🌐 Kubernetes Cluster (Minikube or a cloud provider like AWS EKS, GKE, or AKS)
- 🛠 kubectl installed for managing Kubernetes

---

## 🛠️ Step 1: Add Dependencies

Add the necessary dependencies for Spring Boot Web and Actuator to expose health endpoints.

Maven:

```xml filename="pom.xml"
<dependencies>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency>
        <groupId>org.springframework.boot</groupId>
        <artifactId>spring-boot-starter-actuator</artifactId>
    </dependency>
</dependencies>
```

Gradle:

```groovy filename="build.gradle"
dependencies {
    implementation 'org.springframework.boot:spring-boot-starter-web'
    implementation 'org.springframework.boot:spring-boot-starter-actuator'
}
```

---

## 🛠️ Step 2: Create a Simple Spring Boot Application

Define a REST endpoint to deploy inside Kubernetes.

<Tabs>

<TabItem value="java" label="Java">

```java filename="KubernetesApplication.java"
package com.example.kubernetes;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@SpringBootApplication
@RestController
public class KubernetesApplication {

    public static void main(String[] args) {
        SpringApplication.run(KubernetesApplication.class, args);
    }

    @GetMapping("/hello")
    public String hello() {
        return "Hello from Spring Boot running in Kubernetes!";
    }
}
```

</TabItem>

<TabItem value="kotlin" label="Kotlin">

```kotlin filename="KubernetesApplication.kt"
package com.example.kubernetes

import org.springframework.boot.autoconfigure.SpringBootApplication
import org.springframework.boot.runApplication
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RestController

@SpringBootApplication
@RestController
class KubernetesApplication {

    @GetMapping("/hello")
    fun hello(): String = "Hello from Spring Boot running in Kubernetes!"
}

fun main(args: Array<String>) {
    runApplication<KubernetesApplication>(*args)
}
```

</TabItem>

</Tabs>

---

## 🛠️ Step 3: Create Kubernetes Deployment and Service

Build the image from this application and load it into a running single-node Minikube cluster:

```bash
./mvnw spring-boot:build-image -Dspring-boot.build-image.imageName=myproject:0.0.1-SNAPSHOT
minikube image load myproject:0.0.1-SNAPSHOT
```

For another cluster, push the image to a registry accessible from every node and replace the image name below. Then create a deployment.yaml file:

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: spring-boot-app
spec:
  replicas: 2
  selector:
    matchLabels:
      app: spring-boot-app
  template:
    metadata:
      labels:
        app: spring-boot-app
    spec:
      containers:
        - name: spring-boot-app
          image: myproject:0.0.1-SNAPSHOT
          imagePullPolicy: IfNotPresent
          ports:
            - containerPort: 8080
```

Create a service.yaml file:

```yaml filename="service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: spring-boot-service
spec:
  type: ClusterIP
  selector:
    app: spring-boot-app
  ports:
    - protocol: TCP
      port: 80
      targetPort: 8080
```

Apply the configurations:

```bash
kubectl apply -f deployment.yaml
kubectl apply -f service.yaml
```

---

## ▶️ Running the Application

Wait for the deployment and forward the service port in a terminal:

```bash
kubectl rollout status deployment/spring-boot-app
kubectl port-forward service/spring-boot-service 8080:80
```

Leave the forwarding command running and test the endpoint in another terminal:

```bash
curl -X GET http://localhost:8080/hello
```

Expected Output:

```plaintext filename="snippet.txt"
Hello from Spring Boot running in Kubernetes!
```

---

## 🏁 Conclusion

The example packages a Spring Boot service for Kubernetes and exposes it with a Deployment and Service. Inspect the deployed resources after applying the manifests.
