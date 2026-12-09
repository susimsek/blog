---
title: 'Spring Boot ile Dosya Yükleme ve İndirme'
publishedDate: '2026-11-08'
category:
  id: programming
  name: Programlama
summary: 'Multipart dosyaları yerel olarak saklayan ve sunucunun ürettiği kimliklerle indiren Spring Boot API uygulamasını geliştirin ve test edin.'
thumbnail: '/images/spring-boot-file-upload-download-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Dosya uç noktaları, içerik kadar güvenilmeyen girdileri de ele almalıdır. Bu yazıda multipart yüklemeleri kabul eden ve istemcinin gönderdiği dosya adını yol olarak kullanmadan indiren, yerel depolama kullanan küçük bir API geliştireceksiniz.

## 🌟 Neler Geliştireceksiniz

`POST /files` boş olmayan bir dosyayı kabul eder ve üretilen kimliği döndürür. `GET /files/{id}` saklanan içeriği ek olarak indirir.

:::warning
Örnek özel bir yerel dizin kullanır; ancak kimlik doğrulama veya kalıcı üst veri içermez. Kimliği bilen herkes ilgili dosyayı indirebilir.
:::

## 📋 Gereksinimler

- Java 17 veya üzeri, Maven 3.6.3 veya üzeri ve `curl`.
- Yazılabilir bir çalışma dizini ve Maven Central erişimi.
- Yeni bir projede aşağıdaki yolları kullanın. Komutları proje kökünden çalıştırın.

## 🛠️ Adım 1: Projeyi Oluşturun

`pom.xml` dosyasını oluşturun. Bağımlılıkların ve eklentinin aynı sürümü kullanması için örnek Spring Boot 3.5.16 sürümünü sabitler.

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

`src/main/resources/application.properties` dosyasını oluşturun. İstek sınırı multipart ek yükünü de kapsadığından dosya sınırından büyüktür. Dizin, işlemin çalışma dizinine göre çözümlenir.

```properties filename="application.properties"
spring.servlet.multipart.max-file-size=5MB
spring.servlet.multipart.max-request-size=6MB
app.upload-dir=./uploads
```

`src/main/java/com/example/filedemo/FileDemoApplication.java` dosyasını oluşturun:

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

## 🛠️ Adım 2: Yükleme ve İndirmeyi Gerçekleştirin

`src/main/java/com/example/filedemo/FileController.java` dosyasını oluşturun:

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

Yolun tek bileşeni UUID'dir; özgün dosya adı ve bildirilen medya türü dikkate alınmaz. Hedefi önce oluşturmak mevcut bir dosyanın üzerine yazılmasını önler. Kopyalama başarısız olduğunda kısmi dosya silinmeye çalışılır; işlem çökmesi veya temizleme hatası yine de dosya bırakabilir. UUID bir kimliktir, yetkilendirme mekanizması değildir.

## 🧪 Adım 3: Denetleyici Testi Ekleyin

`src/test/java/com/example/filedemo/FileControllerTest.java` dosyasını oluşturun. Geçici dizin yalıtılmıştır ve JUnit tarafından silinir.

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

`mvn test` komutunu çalıştırın. MockMvc, sunucu başlatmadan denetleyiciyi test eder; servlet kapsayıcısının multipart boyut sınırlarını test etmez. Büyük istekleri ters vekil sınırları dahil gerçek dağıtım ortamında da test edin.

## ▶️ Adım 4: Çalıştırın ve Doğrulayın

Uygulamayı `mvn spring-boot:run` ile başlatın. Başka bir terminalde örnek dosyayı oluşturup yükleyin:

```bash
printf 'hello file\n' > sample.txt
curl -i -F 'file=@sample.txt' http://localhost:8080/files
```

Yanıt `201 Created` durumunu, `Location` başlığını ve `{"id":"..."}` biçiminde JSON içerir. Aşağıda dönen kimliği kullanın:

```bash
curl -f -D download-headers.txt -o downloaded.bin http://localhost:8080/files/REPLACE_WITH_ID
cmp sample.txt downloaded.bin
```

Dosyalar eşleşiyorsa `cmp` çıktı üretmez. Boş dosya `400`, geçersiz veya bulunmayan kimlik `404` döndürür. Yapılandırılan multipart sınırı büyük istekleri denetleyiciye ulaşmadan reddeder; kesin hata yanıtı kapsayıcıya veya vekile bağlı olabilir. Uygulamayı Ctrl+C ile durdurun. Bu geçici projede işiniz bittiğinde `sample.txt`, `downloaded.bin`, `download-headers.txt` dosyalarını ve `uploads` dizinini silin; dizin saklanan tüm dosyaları içerir.

## 🛠️ Adım 5: Gerçek Dağıtımları Planlayın

Bu örnek her türlü içeriği kabul eder ve kimliği bilen herkesin dosyayı indirmesine izin verir. Uygulamaya uygun kimlik doğrulama, dosya bazında yetkilendirme, kota, hız sınırlaması, tür/içerik incelemesi ve zararlı yazılım taraması ekleyin. Dosyayı yalnızca kontroller geçtikten sonra sunun. Depolama dizinini herkese açık/statik yolların dışında ve yalnızca uygulamanın yazabileceği biçimde tutun; güvenilmeyen yerel kullanıcılar sembolik bağlantılar dahil dizini değiştirememelidir. TLS ve vekil sınırlarını yapılandırın, depolama ve temizleme hatalarını izleyin, saklama ve yedekleme politikaları belirleyin. Yerel dosyalar uygulama örnekleri arasında paylaşılmaz ve geçici dağıtımlarda kaybolabilir; gerektiğinde kalıcı paylaşımlı veya nesne depolaması kullanın. Kesilen yüklemeleri ve indirme hatalarını ele alın ve bu kontrolleri gerçek ortamda test edin.

[Spring Boot multipart belgeleri](https://docs.spring.io/spring-boot/3.5/how-to/spring-mvc.html) ve [Spring MVC multipart belgeleri](https://docs.spring.io/spring-framework/reference/web/webmvc/mvc-controller/ann-methods/multipart-forms.html), kullanılan yapılandırmayı ve istek bağlamayı açıklar.

---

## 🏁 Sonuç

Sunucunun ürettiği kimliklerle yerel multipart yükleme ve ek olarak indirme akışı geliştirdiniz ve test ettiniz. Gerçek kullanıcılara sunmadan önce erişim kontrolü ve kalıcı bir depolama yaşam döngüsü ekleyin.
