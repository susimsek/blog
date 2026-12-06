---
title: 'Spring Security OAuth2 ile GitHub Girişi'
publishedDate: '2026-11-29'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'GitHub OAuth2 ile giriş yapan, profil uç noktasını koruyan ve oturum ile CSRF davranışını test eden bir Spring Boot uygulaması geliştirin.'
thumbnail: '/images/spring-security-oauth2-login-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Uygulamanız parola toplamadan kullanıcıların GitHub hesaplarıyla giriş yapmasını sağlayabilir. Bu yazıda GitHub OAuth yetkilendirme kodu akışını kullanan ve profil uç noktasını yerel oturumla koruyan küçük bir Spring Boot servlet uygulaması geliştireceğiz.

## 🌟 Ne Geliştireceğiz?

Tarayıcı GitHub üzerinde yetkilendirmeyi başlatır; GitHub kısa ömürlü bir kodu uygulamanın geri çağırma adresine gönderir. Spring Security kodu sunucu tarafında kullanır, GitHub kullanıcı profilini alır ve uygulamada kimliği doğrulanmış bir oturum oluşturur. OAuth 2.0 yetkilendirme devri sağlar; buradaki GitHub girişi kimlik kaynağı olarak kullanıcı API'sini kullanır, OpenID Connect veya ID token kullanmaz. Kimlik doğrulama tek başına uygulamaya özgü roller vermez.

Bkz. [Spring Security OAuth2 giriş dokümanı](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/core.html) ve [GitHub OAuth uygulaması dokümanı](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).

## 📋 Gereksinimler

- Java 17 veya üzeri, Maven 3.6.3 veya üzeri ve boş bir yerel 8080 portu.
- OAuth uygulaması kaydedebilen bir GitHub hesabı ve GitHub'a erişebilen bir tarayıcı.
- Örnek Spring Boot 3.5.7 kullanır; üst POM, Spring Security ve diğer bağımlılık sürümlerini yönetir. Gerçek dağıtımda desteklenen ve güncel yamaları içeren bir sürüm kullanın.

Boş bir `oauth2-login` dizini oluşturun ve komutları bu dizinden çalıştırın. Yapı `pom.xml`, `src/main/java/com/example/login/`, `src/main/resources/` ve `src/test/java/com/example/login/` yollarından oluşur.

## 🛠️ Adım 1: GitHub OAuth Uygulamasını Kaydedin

GitHub ayarlarında Developer settings → OAuth Apps → New OAuth App yolunu açın. Ana sayfa URL'sini `http://localhost:8080`, authorization callback URL'sini tam olarak `http://localhost:8080/login/oauth2/code/github` olarak girin. Uygulamayı kaydedip bir istemci sırrı oluşturun; iki bilgiyi de gizli tutun. Tarayıcıda aynı ana bilgisayar adını ve portu kullanın; farklı kayıt kimliği veya temel URL geri çağırma adresini değiştirir.

Uygulamayı başlatacağınız kabukta bu değişkenleri gerçek değerlerle ayarlayın; bunları depoya işlemeyin veya terminal geçmişinde paylaşmayın:

```bash
export GITHUB_CLIENT_ID='<client-id>'
export GITHUB_CLIENT_SECRET='<client-secret>'
```

Gerçek sırrı kaydedilen komut geçmişine yazmak yerine kabuğun güvenli gizli girdi yöntemini veya bir sır yöneticisini kullanın. Ortam değişkenleri de süreçlere veya tanılama araçlarına görünebilir; dağıtımda uygun bir sır yöneticisi ve kısıtlı erişim kullanın.

## 🛠️ Adım 2: Projeyi Oluşturun

Proje kökünde `pom.xml` dosyasını oluşturun:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.5.7</version>
    <relativePath/>
  </parent>
  <groupId>com.example</groupId>
  <artifactId>oauth2-login</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-oauth2-client</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-test</artifactId><scope>test</scope></dependency>
    <dependency><groupId>org.springframework.security</groupId><artifactId>spring-security-test</artifactId><scope>test</scope></dependency>
  </dependencies>
  <build><plugins><plugin><groupId>org.springframework.boot</groupId><artifactId>spring-boot-maven-plugin</artifactId></plugin></plugins></build>
</project>
```

`src/main/resources/application.properties` dosyasını oluşturun. Spring Boot, `github` kaydı için GitHub sağlayıcı uç noktalarını sağlar; `read:user` profil erişimi ister.

```properties filename="application.properties"
spring.security.oauth2.client.registration.github.client-id=${GITHUB_CLIENT_ID}
spring.security.oauth2.client.registration.github.client-secret=${GITHUB_CLIENT_SECRET}
spring.security.oauth2.client.registration.github.scope=read:user
```

## 🛠️ Adım 3: Profil Uç Noktasını Koruyun

`src/main/java/com/example/login/LoginApplication.java` dosyasını oluşturun:

```java filename="LoginApplication.java"
package com.example.login;

import java.util.Map;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@SpringBootApplication
@RestController
public class LoginApplication {
  public static void main(String[] args) {
    SpringApplication.run(LoginApplication.class, args);
  }

  @Bean
  SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
        .oauth2Login(login -> login.defaultSuccessUrl("/me", true))
        .build();
  }

  @GetMapping("/me")
  Map<String, Object> me(@AuthenticationPrincipal OAuth2User user) {
    return Map.of("id", user.getAttribute("id"), "login", user.getAttribute("login"));
  }
}
```

Yalnızca GitHub'ın sayısal hesap kimliği ve kullanıcı adı döner; erişim token'ı dönmez. Örnek GitHub'ın iki alanı da sağladığını varsayar; başka sağlayıcıları desteklemeden önce eksik veya beklenmeyen alanları ele alın. Mevcut bir yerel hesapla eşleştirme yaparken değişebilen kullanıcı adı veya e-posta yerine sağlayıcıyı ve sabit hesap kimliğini kullanın. Hassas verileri korumadan önce ayrıca bir yetkilendirme politikası belirleyin.

## 🧪 Adım 4: GitHub Bilgileri Olmadan Test Edin

`src/test/java/com/example/login/LoginApplicationTest.java` dosyasını oluşturun. Test kaydı sahte değerler kullanır ve istek işlemcisi sahte bir kullanıcı sağlar; GitHub'a bağlanmaz veya gerçek OAuth akışını doğrulamaz.

```java filename="LoginApplicationTest.java"
package com.example.login;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oauth2Login;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {
    "spring.security.oauth2.client.registration.github.client-id=test-client",
    "spring.security.oauth2.client.registration.github.client-secret=test-secret"
})
@AutoConfigureMockMvc
class LoginApplicationTest {
  @Autowired MockMvc mvc;

  @Test
  void profileRequiresLogin() throws Exception {
    mvc.perform(get("/me")).andExpect(status().is3xxRedirection());
  }

  @Test
  void profileReturnsOnlySelectedAttributes() throws Exception {
    mvc.perform(get("/me").with(oauth2Login().attributes(a -> {
      a.put("id", 123);
      a.put("login", "octocat");
    }))).andExpect(status().isOk())
        .andExpect(jsonPath("$.id").value(123))
        .andExpect(jsonPath("$.login").value("octocat"));
  }

  @Test
  void logoutRequiresCsrf() throws Exception {
    mvc.perform(post("/logout").with(oauth2Login()))
        .andExpect(status().isForbidden());
    mvc.perform(post("/logout").with(oauth2Login()).with(csrf()))
        .andExpect(status().is3xxRedirection());
  }
}
```

`mvn test` komutunu çalıştırın. Beklenen sonuç üç başarılı testtir; sahte kayıt yalnızca test bağlamında kullanılır.

## ▶️ Adım 5: Çalıştırın ve Girişi Kontrol Edin

Gerçek ortam değişkenleri ayarlıyken `mvn spring-boot:run` komutunu çalıştırın ve `http://localhost:8080/me` adresini açın. Kimliği doğrulanmamış tarayıcı GitHub'a yönlendirilir; uygulamaya izin verdikten sonra geri çağırma sizi `/me` adresine döndürür. Başarılı yanıt `{"id":123456,"login":"your-login"}` biçimindedir. Gerçek kimlik ve kullanıcı adı GitHub hesabına aittir. Yerel oturumu bitirmek için `http://localhost:8080/logout` adresini açıp formu onaylayın; bu işlem GitHub oturumunu kapatmaz veya uygulamanın yetkisini geri almaz.

GitHub geri çağırmayı reddederse kayıtlı URL'yi, ana bilgisayar adını, portu ve kayıt kimliğini karşılaştırın. Token alışverişi başarısızsa istemci kimliğini ve sırrını ekrana yazdırmadan kontrol edin. İzin reddedilirse Spring giriş hata sayfasına döner; nedeni giderdikten sonra akışı yeniden başlatın. Eksik bilgiler kullanılabilir bir istemci kaydını engeller. Geri çağırma URL'lerini, yetkilendirme kodlarını, token'ları veya sır içeren tanılama günlüklerini paylaşmayın.

## 🛠️ Adım 6: Güvenliği ve Temizliği Tamamlayın

HTTP yalnızca bu localhost gösterimi içindir. Dağıtımda HTTPS, tam olarak kaydedilmiş bir HTTPS geri çağırma adresi, güvenilir proxy yapılandırması ve `Secure`, `HttpOnly` ile uygun `SameSite` politikasına sahip oturum çerezleri kullanın. Spring Security'nin state doğrulaması ve CSRF koruması farklı amaçlara hizmet eder: çıkış dahil oturuma bağlı durum değiştiren isteklerde CSRF korumasını açık bırakın. Oturum süresini, oturum sabitleme korumasını, hesap eşleştirmeyi, erişim denetimini ve sunucu tarafındaki token saklama politikasını gözden geçirin. Kimlik bilgilerini, kodları, oturum kimliklerini veya erişim token'larını günlüğe yazmayın; yerel çıkış sağlayıcıdaki token'ı geri almaz.

Ctrl+C ile süreci durdurun, `unset GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET` komutunu çalıştırın, gerekmediğinde örnek dizini silin ve GitHub ayarlarından uygulama yetkisini geri alın veya test OAuth uygulamasını silin. `unset`, değişkenleri daha önce devralmış diğer süreçlerden kaldırmaz.

---

## 🏁 Sonuç

GitHub destekli giriş ve korumalı bir profil geliştirdiniz; yerel kimlik doğrulama ve CSRF sınırlarını test ettiniz. Gerçek sağlayıcı akışını ve dağıtım güvenliğini kendi ortamınızda ayrıca doğrulamanız gerekir.
