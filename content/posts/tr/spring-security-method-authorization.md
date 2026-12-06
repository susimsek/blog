---
title: 'Spring Security ile Metot Düzeyinde Yetkilendirme'
publishedDate: '2026-12-06'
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

## 🛠️ Adım 1: Metot Güvenliğini Etkinleştirin

Yapılandırma sınıfına metot güvenliğini ekleyin. Starter filter chain’i sağlar; anotasyon ise `@PreAuthorize` gibi metot interceptor’larını etkinleştirir.

```java filename="MethodSecurityConfig.java"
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

## 🧪 Adım 4: İzin Verilen ve Reddedilen Çağrıları Test Edin

Test kullanıcıları oluşturmak için Spring Security’nin MockMvc istek yardımcılarını kullanın. Bu kontroller HTTP filter chain’i ve metot interceptor’ını birlikte çalıştırır; gerçek bir kimlik sağlayıcısı gerektirmez.

```java filename="ReportControllerTest.java"
mockMvc.perform(get("/api/reports/internal")
        .with(user("alice").roles("ADMIN")))
    .andExpect(status().isOk());

mockMvc.perform(get("/api/reports/internal")
        .with(user("bob").roles("USER")))
    .andExpect(status().isForbidden());
```

Yönetici isteği handler’a ulaşmalı; `ROLE_ADMIN` yetkisi olmayan oturum açmış kullanıcı `403` almalıdır. Kimliği doğrulanmamış istek `401` alır. `MockMvc` enjekte edin, `@AutoConfigureMockMvc` kullanın ve test bağımlılığı olarak `spring-security-test` ekleyin.

## 🛠️ Adım 5: Proxy Atlamalarını Önleyin

Spring, metot yetkilendirmesini proxy üzerinden uygular. Aynı nesnedeki bir metottan diğerine (`this.protectedOperation()`) yapılan çağrı proxy’den geçmez ve interceptor’ı atlayabilir. Ayrı korunan işlemleri farklı Spring bean’lerine koyun veya korunan bean’i enjekte edilen arayüzü üzerinden çağırın. Yalnızca controller URL’sini değil, servis sınırını da test edin.

---

## 🏁 Sonuç

Filter chain isteklerin kimliğini doğrular; `@PreAuthorize` ise Spring üzerinden çağrılan iş işlemlerini korur. Üretime çıkmadan önce rol-yetki politikasını tanımlayın, izin verilen ve reddedilen yolları test edin, self-invocation ve asenkron giriş noktalarını proxy atlamalarına karşı gözden geçirin.
