---
title: 'Refresh Token Rotation with Spring Security'
publishedDate: '2026-11-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Build a Spring Security demo that rotates refresh tokens, detects reuse, revokes token families, and validates short-lived JWT access tokens.'
thumbnail: '/images/spring-security-refresh-token-management-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Short-lived access tokens limit the lifetime of a stolen credential, but a client needs a way to obtain a new one without repeatedly asking for a password. A refresh token provides that continuity and creates another credential to protect. This tutorial builds a local demonstration with rotation, reuse detection, and family revocation.

## 🌟 What You Will Build

The application issues a five-minute signed JWT and a random opaque refresh token. It stores only the SHA-256 hash of each refresh token, marks it used on rotation, and retains the record so a replay can revoke the whole family. Each login creates a separate family with a fixed seven-day expiry. Spring Security validates the access JWT on a protected endpoint.

:::warning
This is a teaching application, not an OAuth authorization server or a production-ready identity system. The example does not implement the OAuth protocol or all of its requirements.
:::

[RFC 9700 section 4.14](https://www.rfc-editor.org/rfc/rfc9700.html#section-4.14) describes sender-constrained refresh tokens and rotation with replay detection for OAuth public clients. The example demonstrates the latter idea.

## 📋 Prerequisites

- Java 17+, Maven 3.6.3+, `curl`, `jq`, and OpenSSL.
- A disposable local environment. The example uses an in-memory H2 database, an intentionally fixed demo password, and HTTP on localhost only.
- Familiarity with HTTP bearer tokens and Spring Boot. Never use the demo credentials or signing-key procedure unchanged in a deployment.

## 🛠️ Step 1: Create the Project

Create a new directory and add `pom.xml` at its root. The example pins Spring Boot 3.5.7 and its managed Spring Security 6.x dependencies.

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

Create `src/main/resources/schema.sql`. All members of a family share its absolute expiry; used rows remain until that deadline to identify reuse. A separate family row is the lock and revocation point for every token in that family.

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

Boot initializes an embedded database from `schema.sql`; see [database initialization](https://docs.spring.io/spring-boot/3.5/how-to/data-initialization.html). H2 data disappears when the process stops.

## 🛠️ Step 2: Configure Security and Rotation

Create `src/main/java/com/example/refresh/RefreshDemoApplication.java`. The example uses a single file to make its boundaries visible. A refresh operation locks the family row, then consumes the token and inserts a successor in one database transaction. Reuse revokes the family; the controller returns `401` only after the transaction commits.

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

The [Spring Security resource-server documentation](https://docs.spring.io/spring-security/reference/6.5/servlet/oauth2/resource-server/jwt.html) explains JWT decoding and symmetric-key configuration. The resource server checks the signature and timestamp claims; this example does not validate an issuer or audience. Add explicit issuer and audience validators when tokens cross service boundaries. HS256 shares signing authority with every verifier holding the key; asymmetric keys and a managed identity provider can reduce that exposure.

## ▶️ Step 3: Run Locally

From the project directory, generate a temporary signing key and start the app. Do not paste real credentials or tokens into a shared terminal.

```bash
export JWT_SECRET_BASE64="$(openssl rand -base64 32)"
mvn spring-boot:run -Dspring-boot.run.arguments=--server.address=127.0.0.1
```

Use a second private terminal for the checks. These commands put demo tokens in shell variables and process arguments for convenience; they are not a client-storage pattern. Avoid shell tracing, shared machines, and saved terminal logs. The app is intentionally bound to ordinary local HTTP for this isolated demo; require TLS end to end in any real environment.

## 🧪 Step 4: Verify Rotation, Replay, and Logout

Log in and call the protected endpoint:

```bash
BASE=http://localhost:8080
LOGIN=$(curl -sS -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d '{"username":"demo","password":"local-demo-only"}')
OLD=$(printf '%s' "$LOGIN" | jq -r .refreshToken)
ACCESS=$(printf '%s' "$LOGIN" | jq -r .accessToken)
curl -sS "$BASE/api/me" -H "Authorization: Bearer $ACCESS"
```

The last response is `{"username":"demo"}`. Exchange the refresh token, then replay the old value. The replay returns `401` and revokes the newly issued refresh token too:

```bash
ROTATED=$(curl -sS -X POST "$BASE/auth/refresh" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$OLD" '{refreshToken:$t}')")
NEW=$(printf '%s' "$ROTATED" | jq -r .refreshToken)
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/refresh" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$OLD" '{refreshToken:$t}')"
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/refresh" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$NEW" '{refreshToken:$t}')"
```

Both status codes should be `401`. For logout, log in again and submit that fresh refresh token to `/auth/logout`; the response is `204` and the token can no longer refresh:

```bash
LOGIN=$(curl -sS -X POST "$BASE/auth/login" -H 'Content-Type: application/json' -d '{"username":"demo","password":"local-demo-only"}')
NEW=$(printf '%s' "$LOGIN" | jq -r .refreshToken)
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/logout" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$NEW" '{refreshToken:$t}')"
curl -sS -o /dev/null -w '%{http_code}\n' -X POST "$BASE/auth/refresh" -H 'Content-Type: application/json' -d "$(jq -nc --arg t "$NEW" '{refreshToken:$t}')"
unset LOGIN OLD NEW ACCESS ROTATED BASE
```

Stop the application with Ctrl+C and run `unset JWT_SECRET_BASE64` in its terminal. H2's in-memory records are discarded on shutdown. Logout and replay revocation do not invalidate already issued JWTs: they remain usable until expiry, including the decoder's configured clock-skew allowance.

## 🛠️ Step 5: Understand the Security Boundaries

- Refresh and logout operations serialize on the family row, including operations on different generations. With two simultaneous refreshes of the same token, the first may succeed; the second sees reuse and revokes the family, including the first response's token. Clients must coordinate refreshes. A lost successful response followed by a retry has the same consequence and requires a new login.
- This H2 example retains used rows until the family expires, then removes expired rows during a later login. Use a scheduled retention job in a real database; account for transaction isolation, deadlocks, concurrency across instances, and test those cases against that database. The fixed seven-day lifetime prevents indefinite renewal.
- The demo accepts refresh tokens in JSON and disables CSRF only because it does not use browser-managed credentials. It is not suitable as-is for a browser. For a browser, prefer a backend-for-frontend that stores tokens server-side and uses a `Secure`, `HttpOnly`, appropriately `SameSite` session cookie with CSRF protection and origin checks. Do not store credentials in `localStorage` or `sessionStorage`; see [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).
- Use TLS on every hop, avoid token and password logs, protect secrets in a secret manager, rotate signing keys, and apply rate limits. The token responses include `Cache-Control: no-store`. Validate users' current status on refresh, implement session management and audit events, and test expiry, reuse, concurrency, and failure rollback. This sample does not implement those remaining controls.
- A thief who presents a stolen token first can receive a fresh token until the legitimate client reuses the old one. Family revocation does not identify which party is legitimate or revoke access JWTs immediately. Consider sender-constrained credentials or a managed authorization server when the threat model requires stronger protection.

---

## 🏁 Conclusion

You built a local Spring Security demonstration that rotates refresh tokens, detects reuse, and revokes a token family while validating short-lived access JWTs. Before deploying any related design, replace the demo identity and storage, add the missing controls, and test concurrency and failure behavior against the actual infrastructure.
