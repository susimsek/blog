---
title: 'Method-Level Authorization with Spring Security'
publishedDate: '2026-10-04'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Protect Spring service operations with @PreAuthorize, understand role authorities and proxy behavior, and test both permitted and denied calls.'
thumbnail: '/images/spring-security-method-authorization-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

URL rules protect HTTP entry points, but the same business operation can later be called from a scheduler, message listener, or another service. Spring Security method authorization adds a second boundary around those operations. This tutorial enables `@PreAuthorize`, applies role rules to a service, and verifies denied calls do not run.

## 🌟 What You Will Build

The example keeps request authentication in the security filter chain and places business authorization on Spring-managed service methods. This helps protect an operation even when more than one controller can reach it. Method authorization is not enabled just by adding the security starter; activate it with `@EnableMethodSecurity`. See the [Spring Security method security reference](https://docs.spring.io/spring-security/reference/servlet/authorization/method-security.html).

## 📋 Prerequisites

- A Spring Boot servlet application with Spring Security and Java 17 or later.
- Familiarity with authenticated users and roles.
- Maven or Gradle dependency management from Spring Boot.
- `spring-security-test` and MockMvc for the authorization check.

For the test below, use a Spring Boot 4.x application with `spring-boot-starter-webmvc`, `spring-boot-starter-security`, and the test-scoped `spring-boot-starter-webmvc-test` and `spring-security-test` dependencies. Place the application, configuration, service, and controller in the same package or a package scanned by the application; place the test in the corresponding test package. Boot 3 uses a different `AutoConfigureMockMvc` package.

## 🛠️ Step 1: Enable Method Security

Add method security to a configuration class. The starter still handles the filter chain; the annotation activates method interceptors such as `@PreAuthorize`.

```java filename="MethodSecurityConfig.java" {5}
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;

@Configuration
@EnableMethodSecurity
public class MethodSecurityConfig {
}
```

Without this annotation, the code may compile while the method expressions are not enforced. Keep the configuration in the same application context as the service beans.

## 🛠️ Step 2: Require an Authenticated Request

The HTTP filter chain handles authentication before a controller invokes a service. This example uses HTTP Basic to keep the tutorial focused; use your existing authentication mechanism in a real application.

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

This example leaves CSRF enabled. If you later expose state-changing operations to browser sessions, retain an appropriate CSRF policy rather than copying a stateless API configuration blindly.

## 🛠️ Step 3: Put Role Rules on the Service

Annotate the public operation where the business decision belongs. `hasRole('ADMIN')` checks for the `ROLE_ADMIN` authority by default; use `hasAuthority` when your application uses an exact authority name.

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

Keep authorization expressions close to the operation they guard, but avoid putting complex policy into long SpEL strings. Extract complicated checks into a dedicated authorization bean or a focused policy service.

Expose the protected operation through a controller. The request rule requires an authenticated user; the service supplies the stricter role check.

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

## 🧪 Step 4: Test Allowed and Denied Calls

Use Spring Security's MockMvc request post-processors to supply test users. These checks exercise the HTTP filter chain and method interceptor together; they do not require a real identity provider.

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

Run `./mvnw test` or `./gradlew test` with your project's wrapper. All three tests should pass: the admin receives the report, the authenticated user without `ROLE_ADMIN` receives `403`, and an anonymous request receives `401`. The mock users exercise authorization without testing a real identity provider or password authentication.

## 🛠️ Step 5: Avoid Proxy Bypasses

:::warning
Spring applies method authorization through a proxy. A call from one method to another method on the same object (`this.protectedOperation()`) does not cross that proxy, so it can bypass the interceptor.
:::

Put separately protected operations on separate Spring beans or call the protected bean through its injected interface. Test the service boundary, not only the controller URL.

---

## 🏁 Conclusion

The filter chain authenticates requests, while `@PreAuthorize` protects business operations wherever Spring invokes them. Before production, define a role-to-authority policy, test allowed and denied paths, and review self-invocation and asynchronous entry points for proxy bypasses.
