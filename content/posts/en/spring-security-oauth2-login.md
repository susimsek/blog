---
title: 'GitHub Login with Spring Security OAuth2'
publishedDate: '2026-11-29'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Build a Spring Boot application that signs users in with GitHub OAuth2, protects a profile endpoint, and tests session and CSRF behavior.'
thumbnail: '/images/spring-security-oauth2-login-thumbnail.webp'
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

An application can let GitHub handle account sign-in without collecting a password itself. This tutorial builds a small Spring Boot servlet application that uses GitHub's OAuth authorization-code flow and protects a profile endpoint with a local session.

## 🌟 What You Will Build

The browser starts authorization at GitHub, which returns a short-lived code to the application's callback. Spring Security exchanges the code server-side, obtains the GitHub user profile, and establishes an authenticated application session. OAuth 2.0 delegates authorization; GitHub login here uses its user API as an identity source, not OpenID Connect or an ID token. Authentication alone does not grant application-specific roles.

See the [Spring Security OAuth2 login reference](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/core.html) and [GitHub's OAuth app documentation](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app).

## 📋 Prerequisites

- Java 17 or later, Maven 3.6.3 or later, and a free local port 8080.
- A GitHub account able to register an OAuth app and a browser with network access to GitHub.
- The example pins Spring Boot 3.5.7; its parent manages Spring Security and other dependency versions. Use a supported, patched release for a real deployment.

Create an empty `oauth2-login` directory and run the following commands from it. The directory layout is `pom.xml`, `src/main/java/com/example/login/`, `src/main/resources/`, and `src/test/java/com/example/login/`.

## 🛠️ Step 1: Register a GitHub OAuth App

In GitHub settings, open Developer settings → OAuth Apps → New OAuth App. Set the homepage URL to `http://localhost:8080` and the authorization callback URL to exactly `http://localhost:8080/login/oauth2/code/github`. Register the app, generate a client secret, and keep both credentials private. Use the same hostname and port in the browser; a different registration ID or base URL changes the callback.

In the shell that will start the application, set these variables to the real values without committing them to a repository or sharing terminal history:

```bash
export GITHUB_CLIENT_ID='<client-id>'
export GITHUB_CLIENT_SECRET='<client-secret>'
```

Use your shell's secure secret-input or secret-manager mechanism instead of typing a real secret into recorded history. Environment variables can still be exposed to processes or diagnostics; use an appropriate secret manager and restricted access in deployment.

## 🛠️ Step 2: Create the Project

Create `pom.xml` in the project root:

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

Create `src/main/resources/application.properties`. Spring Boot supplies the GitHub provider endpoints for the `github` registration; `read:user` requests profile access.

```properties filename="application.properties"
spring.security.oauth2.client.registration.github.client-id=${GITHUB_CLIENT_ID}
spring.security.oauth2.client.registration.github.client-secret=${GITHUB_CLIENT_SECRET}
spring.security.oauth2.client.registration.github.scope=read:user
```

## 🛠️ Step 3: Protect the Profile Endpoint

Create `src/main/java/com/example/login/LoginApplication.java`:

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

Only GitHub's numeric account ID and login are returned, never the access token. The sample assumes GitHub supplies both fields; handle missing or unexpected provider attributes before supporting other providers. Use the provider and stable account ID, not a mutable login or email, when mapping an existing local account. Establish a separate authorization policy before protecting sensitive data.

## 🧪 Step 4: Test Without GitHub Credentials

Create `src/test/java/com/example/login/LoginApplicationTest.java`. The test registration uses dummy values and the request post-processor supplies a mock principal; neither contacts GitHub nor validates a real OAuth exchange.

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

Run `mvn test`. The expected result is three passing tests; the dummy registration is confined to the test context.

## ▶️ Step 5: Run and Check the Login

With the real environment variables set, run `mvn spring-boot:run` and open `http://localhost:8080/me`. An unauthenticated browser is redirected to GitHub; approve the app and the callback returns to `/me`. A successful response resembles `{"id":123456,"login":"your-login"}`. The actual ID and login belong to the GitHub account. Visit `http://localhost:8080/logout` and confirm the form to end the local session; this does not sign you out of GitHub or revoke the app's authorization.

If GitHub rejects the callback, compare the registered URL, hostname, port, and registration ID. If token exchange fails, check the client ID and secret without printing them. If consent is denied, Spring returns to its login error page; restart the flow after addressing the cause. Missing credentials prevent a usable client registration. Avoid sharing callback URLs, authorization codes, tokens, or diagnostic logs containing secrets.

## 🛠️ Step 6: Secure and Clean Up

HTTP is for this localhost demonstration only. For deployment use HTTPS, an exact registered HTTPS callback, trusted proxy configuration, and session cookies with `Secure`, `HttpOnly`, and an appropriate `SameSite` policy. Spring Security's state validation and CSRF protection serve different purposes: leave CSRF protection enabled for session-based state-changing requests, including logout. Review session lifetime, fixation protection, account linking, access control, and server-side token storage and retention. Do not log credentials, codes, session IDs, or access tokens; a local logout alone is not provider token revocation.

Stop the process with Ctrl+C, run `unset GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET`, delete the example directory when no longer needed, and revoke the app authorization or delete the test OAuth app in GitHub settings if it is no longer needed. Environment variables already inherited by other processes are not cleared by `unset`.

---

## 🏁 Conclusion

You built a GitHub-backed login with a protected profile and tested its local authentication and CSRF boundaries. A real provider round trip and deployment security still require validation in your own environment.
