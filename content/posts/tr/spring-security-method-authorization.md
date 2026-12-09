---
title: 'Spring Security ile Metot Düzeyinde Yetkilendirme'
publishedDate: '2026-10-04'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: '@PreAuthorize ile Spring servis işlemlerini koruyun, rol yetkilerini ve proxy davranışını anlayın, izin verilen ve reddedilen çağrıları test edin.'
thumbnail: '/images/spring-security-method-authorization-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

URL kuralları HTTP giriş noktalarını korur; ancak aynı iş işlemi daha sonra zamanlanmış bir görev, mesaj dinleyicisi veya başka bir servis tarafından da çağrılabilir. Spring Security metot yetkilendirmesi bu işlemlerin çevresine ikinci bir sınır ekler. Bu rehberde `@PreAuthorize` özelliğini etkinleştirip servise rol kuralları uygulayacak ve reddedilen çağrıların çalışmadığını doğrulayacağız.

## 🌟 Ne Oluşturacaksınız?

Örnekte istek kimlik doğrulaması security filter chain’de, iş yetkilendirmesi ise Spring tarafından yönetilen servis metotlarında tutulur. Böylece birden fazla controller aynı işleme ulaşsa bile işlem korunabilir. Security starter’ı eklemek tek başına metot yetkilendirmesini etkinleştirmez; `@EnableMethodSecurity` ile açılması gerekir. Ayrıntılar için [Spring Security metot güvenliği belgesine](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html) bakın.

## 📋 Gereksinimler

- Spring Security kullanan servlet tabanlı Spring Boot uygulaması ve Java 17 veya üzeri.
- Kimliği doğrulanmış kullanıcılar ve roller hakkında temel bilgi.
- Spring Boot bağımlılık yönetimini kullanan Maven veya Gradle projesi.
- Yetkilendirme kontrolü için `spring-security-test` ve MockMvc.

Aşağıdaki test için `spring-boot-starter-webmvc`, `spring-boot-starter-security` ve test kapsamındaki `spring-boot-starter-webmvc-test` ile `spring-security-test` bağımlılıklarını içeren bir Spring Boot 4.x uygulaması kullanın. Uygulama, yapılandırma, servis ve controller sınıflarını aynı pakete veya uygulamanın taradığı bir pakete; testi karşılık gelen test paketine yerleştirin. Boot 3’te `AutoConfigureMockMvc` paketi farklıdır.

## 🛠️ Adım 1: Metot Güvenliğini Etkinleştirin

Yapılandırma sınıfına metot güvenliğini ekleyin. Starter filter chain’i sağlar; anotasyon ise `@PreAuthorize` gibi metot interceptor’larını etkinleştirir.

```java filename="MethodSecurityConfig.java" {5}
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;

@Configuration
@EnableMethodSecurity
public class MethodSecurityConfig {
}
```

Bu anotasyon olmadan kod derlenebilir, ancak metot ifadeleri uygulanmayabilir. Yapılandırmayı servis bean’leriyle aynı uygulama bağlamında tutun.

## 🛠️ Adım 2: Kimliği Doğrulanmış İstekleri Zorunlu Kılın

Controller bir servisi çağırmadan önce HTTP filter chain kimlik doğrulamasını yapar. Bu örnekte konuyu sade tutmak için HTTP Basic kullanılıyor; gerçek uygulamada mevcut kimlik doğrulama mekanizmanızı kullanın.

```java filename="SecurityConfig.java"
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
public class SecurityConfig {
  @Bean
  SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
    return http
        .authorizeHttpRequests(authorize -> authorize
            .requestMatchers("/actuator/health").permitAll()
            .anyRequest().authenticated())
        .httpBasic(Customizer.withDefaults())
        .build();
  }
}
```

Bu örnek CSRF’yi devre dışı bırakmaz. Durum değiştiren işlemleri daha sonra tarayıcı oturumlarına açarsanız, stateless API yapılandırmasını düşünmeden kopyalamak yerine uygun CSRF politikasını koruyun.

## 🛠️ Adım 3: Rol Kurallarını Servise Ekleyin

Anotasyonu, iş kararının verildiği public işlem üzerine koyun. `hasRole('ADMIN')` varsayılan olarak `ROLE_ADMIN` yetkisini kontrol eder; uygulamanız tam yetki adı kullanıyorsa `hasAuthority` tercih edin.

```java filename="ReportService.java"
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;

@Service
public class ReportService {
  @PreAuthorize("hasRole('ADMIN')")
  public String generateInternalReport() {
    return "Internal report";
  }

  @PreAuthorize("hasAnyRole('ADMIN', 'AUDITOR')")
  public String readAuditSummary() {
    return "Audit summary";
  }
}
```

Yetkilendirme ifadelerini korudukları işleme yakın tutun; ancak karmaşık politikaları uzun SpEL ifadelerine doldurmayın. Zor kontrolleri özel bir yetkilendirme bean’ine veya odaklı bir politika servisine taşıyın.

Korunan işlemi bir controller üzerinden sunun. İstek kuralı kimlik doğrulaması ister; servis daha sıkı rol kontrolünü uygular.

```java filename="ReportController.java"
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/reports")
public class ReportController {
  private final ReportService reports;

  public ReportController(ReportService reports) {
    this.reports = reports;
  }

  @GetMapping("/internal")
  public String internal() {
    return reports.generateInternalReport();
  }
}
```

## 🧪 Adım 4: İzin Verilen ve Reddedilen Çağrıları Test Edin

Test kullanıcıları oluşturmak için Spring Security’nin MockMvc istek yardımcılarını kullanın. Bu kontroller HTTP filter chain’i ve metot interceptor’ını birlikte çalıştırır; gerçek bir kimlik sağlayıcısı gerektirmez.

```java filename="ReportControllerTest.java"
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
class ReportControllerTest {
  @Autowired
  MockMvc mockMvc;

  @Test
  void adminCanReadReport() throws Exception {
    mockMvc.perform(get("/api/reports/internal")
            .with(user("alice").roles("ADMIN")))
        .andExpect(status().isOk())
        .andExpect(content().string("Internal report"));
  }

  @Test
  void userWithoutAdminRoleIsDenied() throws Exception {
    mockMvc.perform(get("/api/reports/internal")
            .with(user("bob").roles("USER")))
        .andExpect(status().isForbidden());
  }

  @Test
  void anonymousRequestIsRejected() throws Exception {
    mockMvc.perform(get("/api/reports/internal"))
        .andExpect(status().isUnauthorized());
  }
}
```

Projenizin wrapper’ı ile `./mvnw test` veya `./gradlew test` çalıştırın. Üç test de geçmelidir: yönetici raporu alır, `ROLE_ADMIN` yetkisi olmayan oturum açmış kullanıcı `403`, kimliği doğrulanmamış istek ise `401` alır. Test kullanıcıları gerçek kimlik sağlayıcısını veya parola doğrulamasını değil, yetkilendirmeyi sınar.

## 🛠️ Adım 5: Proxy Atlamalarını Önleyin

:::warning
Spring, metot yetkilendirmesini proxy üzerinden uygular. Aynı nesnedeki bir metottan diğerine (`this.protectedOperation()`) yapılan çağrı proxy’den geçmez ve interceptor’ı atlayabilir.
:::

Ayrı korunan işlemleri farklı Spring bean’lerine koyun veya korunan bean’i enjekte edilen arayüzü üzerinden çağırın. Yalnızca controller URL’sini değil, servis sınırını da test edin.

---

## 🏁 Sonuç

Filter chain isteklerin kimliğini doğrular; `@PreAuthorize` ise Spring üzerinden çağrılan iş işlemlerini korur. Üretime çıkmadan önce rol-yetki politikasını tanımlayın, izin verilen ve reddedilen yolları test edin, self-invocation ve asenkron giriş noktalarını proxy atlamalarına karşı gözden geçirin.
