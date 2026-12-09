---
title: 'Spring Boot OAuth2 Resource Server: JWT Validation and Authorization'
publishedDate: '2026-08-07'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a stateless Spring API that validates JWT issuer and audience claims, maps scopes to authorities, and rejects unauthorized requests safely.'
thumbnail: '/images/spring-boot-oauth2-resource-server-jwt-authorization-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
  - id: 'jwt'
    name: 'JWT'
    color: 'pink'
---

A signed JWT is useful only when an API checks that it was issued by the expected authority and was meant for that API. This tutorial configures a Spring Boot resource server to validate those claims, turn OAuth scopes into authorities, and distinguish authentication failures from authorization denials.

## 🌟 What You Will Build

The API will trust an external OpenID Connect/OAuth 2.0 issuer, verify bearer-token signatures using its published JWK Set, require a specific `iss` and `aud`, then guard routes by scope. The authorization server remains responsible for issuing tokens and holding private signing keys; the resource server keeps only the issuer and API audience configuration. Spring Security documents this JWT resource-server flow and the default authority mapping in its [JWT resource server reference](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html).

## 📋 Prerequisites

- Java 17 or later and a Spring Boot application using Maven.
- An OAuth 2.0/OIDC issuer with HTTPS metadata and a JWK Set endpoint.
- A registered API audience such as `api://orders`, plus access tokens whose `scope` claim contains values such as `orders.read`.
- The issuer must publish public signing keys; the API must never receive the issuer's private key.

## 🛠️ Step 1: Add the Resource Server Dependencies

Use Spring Boot's dependency management so the Spring Security artifacts stay aligned. Add the following dependencies to `pom.xml`; retain your existing Boot parent or BOM rather than pinning Spring Security independently.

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

The starter supplies JWT bearer support; test dependencies add MockMvc and JWT request helpers.

## 🛠️ Step 2: Declare the Trusted Issuer and API Audience

Configure the issuer URI and keep the audience in application configuration. Replace the example host and audience with values registered by your identity provider; neither is a secret.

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

Spring discovers provider metadata and signing keys from the issuer URI, then verifies the signature, standard time claims, and `iss`. A valid signature alone does not prove that a token targets this API, so the next step adds an audience check. JWT defines `iss` and `aud` as separate claims; see [RFC 7519](https://www.rfc-editor.org/rfc/rfc7519).

## 🛠️ Step 3: Validate the Audience and Configure the Filter Chain

Use the framework's issuer-aware decoder, then compose its default issuer/time checks with an audience validator. The default scope converter maps `orders.read` to `SCOPE_orders.read`.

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

This configuration disables CSRF because the API accepts bearer tokens in the `Authorization` header, not browser cookies. Keep CSRF enabled if cookie authentication is also used. If issuer metadata is unreachable at startup, fix that dependency instead of accepting unverified tokens.

## 🛠️ Step 4: Enforce Scopes at the Route or Method

An access token should carry a scope granted by the issuer, for example `"scope": "orders.read"`, and its `aud` should include `api://orders`. The filter chain returns access only to matching authorities. For a business operation that needs a second guard, method security can express the same requirement:

```java
@PreAuthorize("hasAuthority('SCOPE_orders.read')")
public Order getOrder(String id) {
  return orderService.findById(id);
}
```

`@EnableMethodSecurity` activates `@PreAuthorize`; do not assume that declaring the annotation alone enables it. Keep route rules and method rules intentional: the former protects HTTP entry points, while the latter can protect a service operation called from more than one path. Spring's [method security reference](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html) describes this interception model.

## 🧪 Step 5: Test Allowed and Denied Requests

Use `spring-security-test` to check the authorization contract with MockMvc:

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

The first request reaches the handler; the second is authenticated but lacks the required scope and receives `403`. A request without a bearer token should receive `401`.

:::warning
The `jwt()` test helper creates an authenticated test token and bypasses signature decoding, issuer discovery, and your audience validator. Add decoder-level tests using signed test tokens and a local/mock JWK Set endpoint to prove that wrong issuer, wrong audience, expired token, bad signature, and key rotation are rejected or accepted as expected.
:::

## 🛠️ Step 6: Rotate Keys and Keep Failures Safe

The resource server obtains public keys from the issuer's JWK Set. Providers can publish a new key while retaining the old key during a transition; Spring Security's JWT support can refresh keys as the JWK Set changes. Coordinate rotation so tokens signed by the old key expire before that key is removed, and verify the behavior with an integration test. Keep TLS validation enabled, restrict outbound access to the configured issuer, and never trust a token-selected key URL. The [JWK specification](https://www.rfc-editor.org/rfc/rfc7517) defines the public-key set format.

Keep Spring Security's generic bearer error responses unless there is a clear API contract for custom JSON. Invalid or missing credentials should remain `401`; a valid identity without permission should remain `403`, as described in [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750). Do not return decoder exceptions, issuer metadata, raw tokens, or sensitive claims to clients or logs. Log a request correlation ID and a sanitized failure category instead.

---

## 🏁 Conclusion

This resource server verifies issuer, signature, time claims, and API audience before translating OAuth scopes into route and method authorities. As a production hardening next step, run integration tests against your real identity-provider configuration and rehearse overlapping-key rotation before deploying a signing-key change.
