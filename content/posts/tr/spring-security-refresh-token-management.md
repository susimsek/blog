---
title: 'Spring Security ile Refresh Token Rotasyonu'
publishedDate: '2026-11-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Refresh token rotasyonu, yeniden kullanım tespiti, token ailesinin iptali ve kısa ömürlü JWT doğrulamasını Spring Security ile uygulayın.'
thumbnail: '/images/spring-security-refresh-token-management-thumbnail.webp'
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

Kısa ömürlü access token, çalınan bir kimlik bilgisinin kullanım süresini sınırlar; ancak istemcinin sürekli parola istemeden yeni token alması gerekir. Refresh token bu sürekliliği sağlar ve korunması gereken başka bir kimlik bilgisi oluşturur. Bu yazıda rotasyon, yeniden kullanım tespiti ve token ailesi iptalini gösteren yerel bir örnek oluşturacağız.

## 🌟 Neler Geliştireceğiz?

Uygulama beş dakikalık imzalı bir JWT ve rastgele, opak bir refresh token üretir. Her refresh token için yalnızca SHA-256 özeti saklanır; rotasyonda token kullanılmış olarak işaretlenir ve yeniden kullanımda ailenin iptal edilebilmesi için kaydı tutulur. Her giriş sabit olarak yedi gün sonra sona eren ayrı bir aile oluşturur. Spring Security, korumalı uç noktada access JWT'yi doğrular.

:::warning
Bu bir eğitim uygulamasıdır; OAuth yetkilendirme sunucusu veya üretime hazır bir kimlik sistemi değildir. Örnek, OAuth protokolünü veya tüm gereksinimlerini uygulamaz.
:::

[RFC 9700 bölüm 4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14), OAuth herkese açık istemcileri için göndericiye bağlı refresh token'ları ve yeniden kullanım tespitli rotasyonu açıklar. Örnek ikinci fikri gösterir.

## 📋 Gereksinimler

- Java 17+, Maven 3.6.3+, `curl`, `jq` ve OpenSSL.
- Geçici bir yerel ortam. Örnek bellek içi H2 veritabanı, bilerek sabit tutulmuş bir demo parolası ve yalnızca localhost üzerinde HTTP kullanır.
- HTTP bearer token'ları ve Spring Boot hakkında temel bilgi. Demo kimlik bilgilerini veya imzalama anahtarı oluşturma yöntemini dağıtımda olduğu gibi kullanmayın.

## 🛠️ Adım 1: Projeyi Oluşturun

Yeni bir dizin oluşturun ve köküne `pom.xml` ekleyin. Örnek Spring Boot 3.5.7 ve onun yönettiği Spring Security 6.x bağımlılıklarını sabitler.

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
  <artifactId>refresh-demo</artifactId>
  <version>0.0.1-SNAPSHOT</version>
  <properties><java.version>17</java.version></properties>
  <dependencies>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-security</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-oauth2-resource-server</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-jdbc</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-validation</artifactId></dependency>
    <dependency><groupId>com.h2database</groupId><artifactId>h2</artifactId><scope>runtime</scope></dependency>
  </dependencies>
  <build><plugins><plugin><groupId>org.springframework.boot</groupId><artifactId>spring-boot-maven-plugin</artifactId></plugin></plugins></build>
</project>
```

`src/main/resources/schema.sql` dosyasını oluşturun. Bir ailenin tüm üyeleri aynı kesin bitiş zamanını paylaşır; yeniden kullanımı belirlemek için kullanılmış satırlar bu zamana kadar saklanır. Ayrı aile satırı, o ailenin tüm token'ları için kilit ve iptal noktasıdır.

```sql filename="schema.sql"
CREATE TABLE token_family (
  family_id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(100) NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE refresh_token (
  token_hash CHAR(64) PRIMARY KEY,
  family_id VARCHAR(36) NOT NULL REFERENCES token_family(family_id),
  used BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX refresh_token_family_idx ON refresh_token(family_id);
```

Boot gömülü veritabanını `schema.sql` ile başlatır; bkz. [veritabanı başlatma](https://docs.spring.io/spring-boot/3.5/how-to/data-initialization.html). H2 verileri süreç durduğunda kaybolur.

## 🛠️ Adım 2: Güvenliği ve Rotasyonu Yapılandırın

`src/main/java/com/example/refresh/RefreshDemoApplication.java` dosyasını oluşturun. Sınırları görünür kılmak için örnek tek dosya kullanır. Refresh işlemi aile satırını kilitler, ardından aynı veritabanı işlemi içinde token'ı tüketip yenisini ekler. Yeniden kullanım aileyi iptal eder; controller `401` yanıtını ancak işlem tamamlandıktan sonra döndürür.

```java filename="RefreshDemoApplication.java"
package com.example.refresh;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

import com.nimbusds.jose.jwk.source.ImmutableSecret;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@SpringBootApplication
public class RefreshDemoApplication {
  public static void main(String[] args) { SpringApplication.run(RefreshDemoApplication.class, args); }

  @Bean PasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(); }

  @Bean UserDetailsService users(PasswordEncoder encoder) {
    return new InMemoryUserDetailsManager(User.withUsername("demo")
        .password(encoder.encode("local-demo-only")) .roles("USER").build());
  }

  @Bean AuthenticationManager authenticationManager(UserDetailsService users, PasswordEncoder encoder) {
    DaoAuthenticationProvider provider = new DaoAuthenticationProvider();
    provider.setUserDetailsService(users);
    provider.setPasswordEncoder(encoder);
    return new ProviderManager(provider);
  }

  @Bean SecretKey jwtKey() {
    String value = System.getenv("JWT_SECRET_BASE64");
    if (value == null) throw new IllegalStateException("JWT_SECRET_BASE64 is required");
    byte[] bytes = Base64.getDecoder().decode(value);
    if (bytes.length < 32) throw new IllegalStateException("Use at least 32 random key bytes");
    return new SecretKeySpec(bytes, "HmacSHA256");
  }

  @Bean JwtEncoder jwtEncoder(SecretKey key) { return new NimbusJwtEncoder(new ImmutableSecret<>(key)); }
  @Bean JwtDecoder jwtDecoder(SecretKey key) { return NimbusJwtDecoder.withSecretKey(key).build(); }

  @Bean SecurityFilterChain security(HttpSecurity http) throws Exception {
    return http.csrf(csrf -> csrf.disable())
        .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
        .authorizeHttpRequests(a -> a.requestMatchers("/auth/**").permitAll().anyRequest().authenticated())
        .oauth2ResourceServer(o -> o.jwt(jwt -> {})).build();
  }

  record Login(@NotBlank @Size(max = 100) String username,
               @NotBlank @Size(max = 200) String password) {}
  record Refresh(@NotBlank @Size(max = 200) String refreshToken) {}
  record Tokens(String accessToken, String refreshToken) {}
  record Family(String username, Instant expires, boolean revoked) {}

  @Service
  static class TokensService {
    private final JdbcTemplate db;
    private final JwtEncoder encoder;
    private final SecureRandom random = new SecureRandom();
    TokensService(JdbcTemplate db, JwtEncoder encoder) { this.db = db; this.encoder = encoder; }

    @Transactional
    public Tokens login(String username) {
      Instant now = Instant.now();
      db.update("DELETE FROM refresh_token WHERE family_id IN (SELECT family_id FROM token_family WHERE expires_at <= ?)", Timestamp.from(now));
      db.update("DELETE FROM token_family WHERE expires_at <= ?", Timestamp.from(now));
      String family = UUID.randomUUID().toString();
      db.update("INSERT INTO token_family(family_id, username, expires_at) VALUES (?, ?, ?)",
          family, username, Timestamp.from(now.plus(7, ChronoUnit.DAYS)));
      return issue(username, family);
    }

    @Transactional
    public Optional<Tokens> rotate(String raw) {
      String tokenHash = hash(raw);
      List<String> ids = db.query("SELECT family_id FROM refresh_token WHERE token_hash = ?",
          (rs, n) -> rs.getString(1), tokenHash);
      if (ids.isEmpty()) return Optional.empty();
      String id = ids.get(0);
      List<Family> families = db.query("SELECT * FROM token_family WHERE family_id = ? FOR UPDATE",
          (rs, n) -> new Family(rs.getString("username"), rs.getTimestamp("expires_at").toInstant(),
              rs.getBoolean("revoked")), id);
      if (families.isEmpty()) return Optional.empty();
      Family family = families.get(0);
      if (family.revoked() || !family.expires().isAfter(Instant.now())) return Optional.empty();
      List<Boolean> states = db.query("SELECT used FROM refresh_token WHERE token_hash = ?",
          (rs, n) -> rs.getBoolean(1), tokenHash);
      if (states.isEmpty()) return Optional.empty();
      if (states.get(0)) {
        db.update("UPDATE token_family SET revoked = TRUE WHERE family_id = ?", id);
        return Optional.empty();
      }
      db.update("UPDATE refresh_token SET used = TRUE WHERE token_hash = ?", tokenHash);
      return Optional.of(issue(family.username(), id));
    }

    @Transactional
    public void logout(String raw) {
      List<String> families = db.query("SELECT family_id FROM refresh_token WHERE token_hash = ?",
          (rs, n) -> rs.getString(1), hash(raw));
      if (!families.isEmpty()) db.update("UPDATE token_family SET revoked = TRUE WHERE family_id = ?", families.get(0));
    }

    private Tokens issue(String username, String family) {
      byte[] bytes = new byte[32];
      random.nextBytes(bytes);
      String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
      db.update("INSERT INTO refresh_token(token_hash, family_id) VALUES (?, ?)", hash(raw), family);
      Instant now = Instant.now();
      JwtClaimsSet claims = JwtClaimsSet.builder().subject(username).issuedAt(now)
          .expiresAt(now.plus(5, ChronoUnit.MINUTES)).build();
      String access = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
      return new Tokens(access, raw);
    }

    private static String hash(String raw) {
      try {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
      } catch (NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
    }
  }

  @RestController
  static class Api {
    private final AuthenticationManager authentication;
    private final TokensService tokens;
    Api(AuthenticationManager authentication, TokensService tokens) { this.authentication = authentication; this.tokens = tokens; }

    @PostMapping("/auth/login") ResponseEntity<Tokens> login(@Valid @RequestBody Login request) {
      try {
        var auth = authentication.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(request.username(), request.password()));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(tokens.login(auth.getName()));
      } catch (AuthenticationException ex) { throw new ResponseStatusException(HttpStatus.UNAUTHORIZED); }
    }

    @PostMapping("/auth/refresh") ResponseEntity<Tokens> refresh(@Valid @RequestBody Refresh request) {
      Tokens result = tokens.rotate(request.refreshToken()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
      return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result);
    }

    @PostMapping("/auth/logout") @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(@Valid @RequestBody Refresh request) { tokens.logout(request.refreshToken()); }

    @GetMapping("/api/me") Map<String, String> me(@AuthenticationPrincipal Jwt jwt) {
      return Map.of("username", jwt.getSubject());
    }
  }
}
```

[Spring Security resource server dokümantasyonu](https://docs.spring.io/spring-security/reference/6.5/servlet/oauth2/resource-server/jwt.html) JWT çözümlemesini ve simetrik anahtar yapılandırmasını açıklar. Resource server imzayı ve zaman bilgilerini denetler; bu örnek issuer veya audience doğrulamaz. Token'lar servisler arasında kullanıldığında açık issuer ve audience doğrulayıcıları ekleyin. HS256 anahtarına sahip her doğrulayıcı imzalama yetkisine de sahiptir; asimetrik anahtarlar ve yönetilen bir kimlik sağlayıcı bu maruziyeti azaltabilir.

## ▶️ Adım 3: Yerelde Çalıştırın

Proje dizininde geçici bir imzalama anahtarı oluşturup uygulamayı başlatın. Gerçek kimlik bilgilerini veya token'ları paylaşılan bir terminale yapıştırmayın.

```bash
export JWT_SECRET_BASE64="$(openssl rand -base64 32)"
mvn spring-boot:run -Dspring-boot.run.arguments=--server.address=127.0.0.1
```

Kontroller için ikinci, size özel bir terminal kullanın. Bu komutlar kolaylık için demo token'larını kabuk değişkenlerine ve süreç argümanlarına koyar; bu bir istemci saklama yöntemi değildir. Kabuk izlemeyi, paylaşılan makineleri ve kaydedilen terminal günlüklerini kullanmayın. Uygulama bu izole demo için yerel HTTP kullanır; gerçek ortamlarda her bağlantıda TLS zorunlu olsun.

## 🧪 Adım 4: Rotasyonu, Yeniden Kullanımı ve Çıkışı Doğrulayın

Giriş yapın ve korumalı uç noktayı çağırın:

```bash
BASE=http://localhost:8080
LOGIN=$(curl -sS -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d '{"username":"demo","password":"local-demo-only"}')
OLD=$(printf '%s' "$LOGIN" | jq -r .refreshToken)
ACCESS=$(printf '%s' "$LOGIN" | jq -r .accessToken)
curl -sS "$BASE/api/me" -H "Authorization: Bearer $ACCESS"
```

Son yanıt `{"username":"demo"}` olur. Refresh token'ı değiştirin, ardından eski değeri yeniden kullanın. Yeniden kullanım `401` döndürür ve yeni verilmiş refresh token'ı da iptal eder:

```bash
ROTATED=$(curl -sS -X POST "$BASE/auth/refresh" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$OLD" '{refreshToken:$t}')")
NEW=$(printf '%s' "$ROTATED" | jq -r .refreshToken)
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/refresh" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$OLD" '{refreshToken:$t}')"
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/refresh" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$NEW" '{refreshToken:$t}')"
```

İki durum kodu da `401` olmalıdır. Çıkışı denemek için yeniden giriş yapın ve yeni refresh token'ı `/auth/logout` adresine gönderin; yanıt `204` olur ve token artık yenileme yapamaz:

```bash
LOGIN=$(curl -sS -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d '{"username":"demo","password":"local-demo-only"}')
NEW=$(printf '%s' "$LOGIN" | jq -r .refreshToken)
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/logout" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$NEW" '{refreshToken:$t}')"
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/refresh" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$NEW" '{refreshToken:$t}')"
unset LOGIN OLD NEW ACCESS ROTATED BASE
```

Uygulamayı Ctrl+C ile durdurun ve uygulamanın terminalinde `unset JWT_SECRET_BASE64` çalıştırın. Bellek içi H2 kayıtları kapanışta silinir. Çıkış ve yeniden kullanım nedeniyle iptal, önceden verilmiş JWT'leri geçersiz kılmaz: JWT'ler doğrulayıcının yapılandırılmış saat kayması toleransı dahil, süreleri dolana kadar kullanılabilir.

## 🛠️ Adım 5: Güvenlik Sınırlarını Anlayın

- Farklı nesillerdeki işlemler dahil, refresh ve çıkış işlemleri aile satırında sıralanır. Aynı token ile eş zamanlı iki refresh isteğinde ilk istek başarılı olabilir; ikincisi yeniden kullanımı görür ve ilk yanıttaki token dahil aileyi iptal eder. İstemciler refresh işlemlerini koordine etmelidir. Başarılı yanıt kaybolduğunda yapılan tekrar denemesi de aynı sonucu doğurur ve yeniden giriş gerektirir.
- Bu H2 örneği kullanılmış satırları aile süresi dolana kadar tutar ve süresi dolan satırları sonraki bir girişte siler. Gerçek veritabanında zamanlanmış bir saklama/temizlik işi kullanın; işlem izolasyonunu, kilitlenmeleri ve örnekler arası eş zamanlılığı dikkate alıp bunları o veritabanında test edin. Sabit yedi günlük süre sınırsız yenilemeyi önler.
- Demo refresh token'ları JSON içinde alır ve CSRF korumasını yalnızca tarayıcının otomatik gönderdiği kimlik bilgilerini kullanmadığı için kapatır. Bu haliyle tarayıcıya uygun değildir. Tarayıcı için token'ları sunucuda saklayan ve CSRF koruması ile origin kontrolleri olan `Secure`, `HttpOnly`, uygun `SameSite` oturum çerezi kullanan bir backend-for-frontend tercih edin. Kimlik bilgilerini `localStorage` veya `sessionStorage` içinde saklamayın; bkz. [OWASP oturum rehberi](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
- Her bağlantıda TLS kullanın, token ve parolaları günlüklemeyin, gizli bilgileri bir secret manager ile koruyun, imzalama anahtarlarını döndürün ve hız sınırları uygulayın. Token yanıtlarında `Cache-Control: no-store` bulunur. Refresh sırasında kullanıcının güncel durumunu doğrulayın, oturum yönetimi ve denetim olaylarını uygulayın; süre sonunu, yeniden kullanımı, eş zamanlılığı ve hata halinde geri almayı test edin. Bu örnek kalan bu kontrolleri uygulamaz.
- Çalınan token'ı ilk kullanan saldırgan, gerçek istemci eski token'ı tekrar kullanana kadar yeni bir token alabilir. Aile iptali hangi tarafın gerçek olduğunu belirlemez veya access JWT'leri hemen iptal etmez. Tehdit modeli daha güçlü koruma gerektiriyorsa göndericiye bağlı kimlik bilgilerini veya yönetilen bir yetkilendirme sunucusunu değerlendirin.

---

## 🏁 Sonuç

Refresh token'ları döndüren, yeniden kullanımı tespit edip aileyi iptal eden ve kısa ömürlü access JWT'leri doğrulayan yerel bir Spring Security örneği geliştirdiniz. İlgili bir tasarımı dağıtmadan önce demo kimlik ve depolama katmanlarını değiştirin, eksik kontrolleri ekleyin ve eş zamanlılık ile hata davranışlarını gerçek altyapıda test edin.
