---
title: 'Spring Boot OAuth2 Resource Server: JWT Doğrulama ve Yetkilendirme'
publishedDate: '2026-08-07'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'JWT issuer ve audience alanlarını doğrulayan, scope değerlerini yetkilere dönüştüren ve izinsiz istekleri güvenli biçimde reddeden stateless bir Spring API kurun.'
thumbnail: '/images/spring-boot-oauth2-resource-server-jwt-authorization-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
  - id: 'jwt'
    name: 'JWT'
    color: 'pink'
---

İmzalı bir JWT, API beklenen yetkilendirme sunucusundan geldiğini ve bu API için üretildiğini denetlemediği sürece tek başına güvenli değildir. Bu rehberde Spring Boot resource server yapılandırıp bearer token imzasını, issuer ve audience alanlarını doğrulayacak; OAuth scope değerlerini yetkilere dönüştürecek ve kimlik doğrulama hatalarıyla yetki reddini birbirinden ayıracağız.

## 🌟 Bu Rehberde Ne Kuracağız?

API, harici bir OpenID Connect/OAuth 2.0 issuer’a güvenecek, yayımlanan JWK Set üzerinden bearer token imzasını doğrulayacak, beklenen `iss` ve `aud` değerlerini arayacak ve rotaları scope’a göre koruyacak. Token üretmek ve özel imzalama anahtarlarını saklamak yetkilendirme sunucusunun sorumluluğunda kalır; resource server yalnızca issuer ve API audience yapılandırmasını tutar. Spring Security’nin [JWT resource server dokümantasyonu](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html) bu akışı ve varsayılan yetki eşlemesini açıklar.

## 📋 Gereksinimler

- Java 17 veya üzeri ve Maven kullanan bir Spring Boot uygulaması.
- HTTPS üzerinden metadata ve JWK Set uç noktası sunan bir OAuth 2.0/OIDC issuer.
- `api://orders` gibi kayıtlı bir API audience değeri ve `scope` alanında `orders.read` gibi değerler taşıyan erişim token’ları.
- Issuer’ın açık imzalama anahtarlarını yayımlaması gerekir; issuer’ın özel anahtarı API’ye verilmemelidir.

## 🛠️ Adım 1: Resource Server Bağımlılıklarını Ekleyin

Spring Security bağımlılıklarının birbiriyle uyumlu kalması için Spring Boot’un dependency management özelliğini kullanın. Mevcut Boot parent veya BOM tanımınızı koruyarak aşağıdaki bağımlılıkları `pom.xml` dosyasına ekleyin; Spring Security sürümünü bağımsız biçimde sabitlemeyin.

```xml filename="pom.xml"
<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-web</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-oauth2-resource-server</artifactId>
  </dependency>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-test</artifactId>
    <scope>test</scope>
  </dependency>
  <dependency>
    <groupId>org.springframework.security</groupId>
    <artifactId>spring-security-test</artifactId>
    <scope>test</scope>
  </dependency>
</dependencies>
```

Resource-server starter’ı bearer token desteğini ve JWT decoder’ı sağlar. Test bağımlılıkları MockMvc ile Spring Security’nin JWT istek yardımcısını sunar.

## 🛠️ Adım 2: Güvenilen Issuer ve API Audience Değerini Tanımlayın

Issuer URI’sini ve audience değerini uygulama yapılandırmasında belirtin. Örnek adresi ve audience değerini kimlik sağlayıcınızda kayıtlı olanlarla değiştirin; ikisi de gizli bilgi değildir.

```yaml filename="application.yml"
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          issuer-uri: https://id.example.com/realms/platform

app:
  security:
    audience: api://orders
```

Issuer URI’si Spring’in sağlayıcı metadata’sını ve imzalama anahtarlarını keşfetmesine imkân verir. Spring Security token imzasını ve standart zaman alanlarını doğrular; issuer validator’ı `iss` değerini denetler. Geçerli imza, token’ın bu API’yi hedeflediğini tek başına kanıtlamaz; bu nedenle sonraki adımda audience denetimi ekleyeceğiz. JWT standardı `iss` ve `aud` alanlarını ayrı claim’ler olarak tanımlar; ayrıntı için [RFC 7519](https://www.rfc-editor.org/rfc/rfc7519) belgesine bakın.

## 🛠️ Adım 3: Audience Doğrulayıp Güvenlik Zincirini Yapılandırın

Framework’ün issuer bilgili decoder’ını kullanın, ardından varsayılan issuer/zaman kontrollerini bir audience validator ile birleştirin. Varsayılan scope dönüştürücüsü `orders.read` değerini `SCOPE_orders.read` yetkisine eşler.

```java filename="SecurityConfig.java"
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2Error;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidatorResult;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtDecoders;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
@EnableMethodSecurity
class SecurityConfig {
  @Bean
  SecurityFilterChain api(HttpSecurity http) throws Exception {
    return http
        .csrf(csrf -> csrf.disable())
        .sessionManagement(session -> session
            .sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(auth -> auth
            .requestMatchers("/actuator/health").permitAll()
            .requestMatchers("/api/admin/**").hasAuthority("SCOPE_admin")
            .requestMatchers("/api/orders/**").hasAuthority("SCOPE_orders.read")
            .anyRequest().authenticated())
        .oauth2ResourceServer(resourceServer -> resourceServer.jwt(
            Customizer.withDefaults()))
        .build();
  }

  @Bean
  JwtDecoder jwtDecoder(
      @Value("${spring.security.oauth2.resourceserver.jwt.issuer-uri}") String issuer,
      @Value("${app.security.audience}") String audience) {
    NimbusJwtDecoder decoder = JwtDecoders.fromIssuerLocation(issuer);
    OAuth2TokenValidator<Jwt> issuerAndTime =
        JwtValidators.createDefaultWithIssuer(issuer);
    OAuth2TokenValidator<Jwt> audienceValidator = jwt ->
        jwt.getAudience().contains(audience)
            ? OAuth2TokenValidatorResult.success()
            : OAuth2TokenValidatorResult.failure(new OAuth2Error(
                "invalid_token", "Required audience is missing", null));
    decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(
        issuerAndTime, audienceValidator));
    return decoder;
  }
}
```

Bu yapılandırmada CSRF yalnızca API bearer token’ı `Authorization` başlığından kabul ettiği ve tarayıcı çereziyle kimlik doğrulamadığı için kapatılmıştır. Çerez tabanlı kimlik doğrulama da varsa CSRF korumasını sürdürün. Uygulama başlangıcında issuer metadata uç noktasına erişilemiyorsa keşif başarısız olabilir; doğrulanmamış token’ları sessizce kabul etmek yerine bu bağımlılığı giderin.

## 🛠️ Adım 4: Scope Değerlerini Rota veya Metot Üzerinde Uygulayın

Erişim token’ı issuer tarafından verilmiş bir scope, örneğin `"scope": "orders.read"`, taşımalı ve `aud` alanında `api://orders` bulunmalıdır. Filtre zinciri yalnızca eşleşen yetkilere erişim verir. Bir iş operasyonunun ikinci bir denetime ihtiyacı varsa metot güvenliği aynı gereksinimi ifade edebilir:

```java
@PreAuthorize("hasAuthority('SCOPE_orders.read')")
public Order getOrder(String id) {
  return orderService.findById(id);
}
```

`@EnableMethodSecurity`, `@PreAuthorize` denetimini etkinleştirir; anotasyonu eklemenin tek başına yeterli olduğunu varsaymayın. Rota ve metot kurallarını bilinçli kullanın: ilki HTTP giriş noktalarını, ikincisi birden fazla yoldan çağrılabilen servis operasyonunu koruyabilir. Spring’in [metot güvenliği başvurusu](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html) bu araya girme modelini açıklar.

## 🧪 Adım 5: İzin Verilen ve Reddedilen İstekleri Test Edin

MockMvc ile yetkilendirme sözleşmesini `spring-security-test` üzerinden doğrulayın:

```java filename="OrderControllerTest.java"
mockMvc.perform(get("/api/orders")
        .with(jwt().authorities(
            new SimpleGrantedAuthority("SCOPE_orders.read"))))
    .andExpect(status().isOk());

mockMvc.perform(get("/api/orders")
        .with(jwt().authorities(
            new SimpleGrantedAuthority("SCOPE_profile"))))
    .andExpect(status().isForbidden());
```

İlk istek handler’a ulaşır; ikincisi kimliği doğrulanmış olsa da gerekli scope’a sahip olmadığı için `403` alır. Bearer token içermeyen istek `401` almalıdır.

:::warning
`jwt()` test yardımcısı doğrulanmış bir test token’ı oluşturur; imza çözümlemesini, issuer keşfini ve audience validator’ınızı devre dışı bırakır. Yanlış issuer, yanlış audience, süresi dolmuş token, geçersiz imza ve anahtar rotasyonunun beklenen sonucu verdiğini kanıtlamak için imzalı test token’ları ve yerel/sahte bir JWK Set uç noktasıyla decoder entegrasyon testleri ekleyin.
:::

## 🛠️ Adım 6: Anahtarları Döndürün ve Hataları Güvenli Tutun

Resource server açık anahtarları issuer’ın JWK Set’inden alır. Sağlayıcı geçiş sırasında eski anahtarı tutarken yeni anahtarı yayımlayabilir; Spring Security JWT desteği JWK Set değiştikçe anahtarları yenileyebilir. Eski anahtarı kaldırmadan önce onunla imzalanmış token’ların süresinin dolmasını sağlayın ve davranışı entegrasyon testiyle doğrulayın. TLS doğrulamasını açık tutun, dış ağ erişimini yapılandırılmış issuer ile sınırlayın ve token’ın seçtiği bir anahtar URL’sine güvenmeyin. [JWK standardı](https://www.rfc-editor.org/rfc/rfc7517) açık anahtar kümesinin biçimini tanımlar.

Özel JSON API sözleşmeniz için açık bir gereksinim olmadıkça Spring Security’nin genel bearer hata yanıtlarını koruyun. Eksik veya geçersiz kimlik bilgileri `401`, geçerli kimliği olup izni olmayan kullanıcı `403` almalıdır; bu ayrım [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750) içinde tanımlanır. Decoder hatalarını, issuer metadata’sını, ham token’ları veya hassas claim’leri istemciye ya da loglara dökmeyin. Bunun yerine istek korelasyon kimliğini ve hassas olmayan hata kategorisini kaydedin.

---

## 🏁 Sonuç

Bu resource server, OAuth scope değerlerini rota ve metot yetkilerine dönüştürmeden önce issuer, imza, zaman alanları ve API audience bilgisini doğrular. Üretim için sonraki sağlamlaştırma adımı olarak gerçek kimlik sağlayıcı yapılandırmanızla entegrasyon testleri çalıştırın ve imzalama anahtarını dağıtıma almadan önce örtüşmeli anahtar rotasyonunu prova edin.
