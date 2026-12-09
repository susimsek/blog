---
title: 'Upload and Download Files with Spring Boot'
publishedDate: '2026-11-08'
category:
  id: programming
  name: Programming
summary: 'Build and test a Spring Boot API that stores multipart uploads locally and downloads them using server-generated identifiers.'
thumbnail: '/images/spring-boot-file-upload-download-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

File endpoints must handle untrusted input as well as bytes. This tutorial builds a small local-storage API that accepts a multipart upload and returns it as a download without using the client-provided filename as a path.

## 🌟 What You Will Build

`POST /files` accepts one nonempty file and returns a generated ID. `GET /files/{id}` returns the stored bytes as an attachment.

:::warning
The example uses a private local directory but does not include authentication or persistent metadata. Anyone who knows an ID can download that file.
:::

## 📋 Prerequisites

- Java 17 or later, Maven 3.6.3 or later, and `curl`.
- A writable working directory and access to Maven Central.
- Use the paths shown below in a new project. Run commands from its root.

## 🛠️ Step 1: Create the Project

Create `pom.xml`. The example pins Spring Boot 3.5.16 so that its dependencies and plugin use the same release.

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
  <groupId>com.example</groupId>
  <artifactId>file-demo</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-web</artifactId>
    </dependency>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-test</artifactId>
      <scope>test</scope>
    </dependency>
  </dependencies>
  <build><plugins><plugin>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-maven-plugin</artifactId>
  </plugin></plugins></build>
</project>
```

Create `src/main/resources/application.properties`. The request limit includes multipart overhead, so it is larger than the file limit. The directory is relative to the process working directory.

```properties filename="application.properties"
spring.servlet.multipart.max-file-size=5MB
spring.servlet.multipart.max-request-size=6MB
app.upload-dir=./uploads
```

Create `src/main/java/com/example/filedemo/FileDemoApplication.java`:

```java filename="FileDemoApplication.java"
package com.example.filedemo;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class FileDemoApplication {
    public static void main(String[] args) {
        SpringApplication.run(FileDemoApplication.class, args);
    }
}
```

## 🛠️ Step 2: Implement Upload and Download

Create `src/main/java/com/example/filedemo/FileController.java`:

```java filename="FileController.java"
package com.example.filedemo;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/files")
public class FileController {
    private final Path root;

    public FileController(@Value("${app.upload-dir}") String directory) throws IOException {
        root = Path.of(directory).toAbsolutePath().normalize();
        Files.createDirectories(root);
    }

    record UploadResponse(String id) {}

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<UploadResponse> upload(@RequestParam("file") MultipartFile file)
            throws IOException {
        if (file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File must not be empty");
        }
        String id = UUID.randomUUID().toString();
        Path target = root.resolve(id);
        Files.createFile(target);
        try (InputStream input = file.getInputStream();
             OutputStream output = Files.newOutputStream(target, StandardOpenOption.WRITE)) {
            input.transferTo(output);
        } catch (IOException | RuntimeException ex) {
            try {
                Files.deleteIfExists(target);
            } catch (IOException cleanupFailure) {
                ex.addSuppressed(cleanupFailure);
            }
            throw ex;
        }
        return ResponseEntity.created(URI.create("/files/" + id)).body(new UploadResponse(id));
    }

    @GetMapping("/{id}")
    public ResponseEntity<Resource> download(@PathVariable("id") String id) {
        try {
            if (!UUID.fromString(id).toString().equals(id)) {
                throw new IllegalArgumentException();
            }
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        Path target = root.resolve(id);
        if (!Files.isRegularFile(target, LinkOption.NOFOLLOW_LINKS)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        String disposition = ContentDisposition.attachment().filename(id).build().toString();
        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition)
                .body(new FileSystemResource(target));
    }
}
```

The UUID is the only path component; the original filename and declared media type are ignored. Creating the target first prevents overwriting an existing file. A failed copy attempts to remove its partial file; a process crash or failed cleanup can still leave one behind. The UUID is an identifier, not an authorization mechanism.

## 🧪 Step 3: Add a Controller Test

Create `src/test/java/com/example/filedemo/FileControllerTest.java`. The temporary directory is isolated and removed by JUnit.

```java filename="FileControllerTest.java"
package com.example.filedemo;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class FileControllerTest {
    @TempDir Path directory;

    @Test
    void uploadsAndDownloadsAndRejectsInvalidInput() throws Exception {
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new FileController(directory.toString())).build();
        byte[] bytes = "hello file\n".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile file = new MockMultipartFile("file", "../../name.txt", "text/plain", bytes);
        String json = mvc.perform(multipart("/files").file(file))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = new ObjectMapper().readTree(json).get("id").asText();
        mvc.perform(get("/files/{id}", id))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + id + "\""))
                .andExpect(content().bytes(bytes));
        mvc.perform(multipart("/files").file("file", new byte[0]))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/files/not-a-uuid")).andExpect(status().isNotFound());
        mvc.perform(get("/files/00000000-0000-0000-0000-000000000000"))
                .andExpect(status().isNotFound());
    }
}
```

Run `mvn test`. MockMvc exercises the controller without a running server; it does not exercise the servlet container's multipart size limits. Test oversized requests against the actual deployment as well, including any reverse proxy limits.

## ▶️ Step 4: Run and Verify

Start the application with `mvn spring-boot:run`. In another terminal, create and upload a sample:

```bash
printf 'hello file\n' > sample.txt
curl -i -F 'file=@sample.txt' http://localhost:8080/files
```

The response is `201 Created`, with a `Location` header and JSON such as `{"id":"..."}`. Substitute the returned ID below:

```bash
curl -f -D download-headers.txt -o downloaded.bin http://localhost:8080/files/REPLACE_WITH_ID
cmp sample.txt downloaded.bin
```

`cmp` produces no output when the files match. An empty file returns `400`; an invalid or missing ID returns `404`. The configured multipart limit rejects oversized requests before the controller; the precise error response can depend on the container or proxy. Stop the application with Ctrl+C. In this disposable project, remove `sample.txt`, `downloaded.bin`, `download-headers.txt`, and the `uploads` directory when finished; the directory contains all stored files.

## 🛠️ Step 5: Plan for Real Deployments

This example accepts arbitrary bytes and allows anyone who knows an ID to download them. Add authentication and per-file authorization, quotas, rate limits, type/content inspection and malware scanning appropriate to the application. Serve only after checks pass. Keep the storage directory outside public/static paths and writable only by the application; untrusted local users must not be able to modify it, including through symlinks. Configure TLS and proxy limits, monitor storage and cleanup failures, and define retention and backup policies. Local files are not shared across instances and may disappear on ephemeral deployments; use durable shared or object storage when needed. Handle interrupted uploads and download failures, and test these controls in the actual environment.

The [Spring Boot multipart documentation](https://docs.spring.io/spring-boot/3.5/how-to/spring-mvc.html) and [Spring MVC multipart documentation](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/multipart-forms.html) cover the underlying configuration and request binding.

---

## 🏁 Conclusion

You built and tested a local multipart upload and attachment download flow using server-generated IDs. Add access control and a durable storage lifecycle before adapting it to real users.
