---
title: 'Spring Boot Error Handling with Problem Details'
publishedDate: '2026-10-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Return consistent RFC 9457 Problem Details from a Spring Boot REST API, map domain failures to safe HTTP responses, and verify the contract with curl.'
thumbnail: '/images/spring-boot-problem-details-error-handling-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

An API should explain a failure predictably without exposing stack traces or database details. This tutorial adds RFC 9457 Problem Details to a Spring Boot MVC API and maps a missing product to a stable, safe `404` response.

## 🌟 What You Will Build

The API will return the same problem shape for a missing resource regardless of which controller found it. The response uses `application/problem+json`, a stable problem type, and a concise message that is useful to clients but does not leak internals. See the [Spring Boot error handling reference](https://docs.spring.io/spring-boot/reference/web/servlet.html).

## 📋 Prerequisites

- Java 17 or later and a Spring Boot application with Spring MVC.
- Maven or Gradle using Spring Boot dependency management.
- A controller or service that can throw `ProductNotFoundException`.
- `curl` for the HTTP check in Step 4.

## 🛠️ Step 1: Enable MVC Problem Details

Enable Spring MVC's built-in RFC 9457 handling. This covers framework-generated MVC errors; the next step adds the same response format for an application-specific failure.

```properties filename="application.properties"
spring.mvc.problemdetails.enabled=true
```

Restart the application after changing the property. Do not treat this switch as a replacement for handling business errors explicitly.

## 🛠️ Step 2: Define a Domain Exception

Give the failure a domain name instead of throwing a generic `RuntimeException`. The exception can carry internal context for logs, while the public response will use a deliberate message.

```java filename="ProductNotFoundException.java"
public class ProductNotFoundException extends RuntimeException {
  public ProductNotFoundException(long productId) {
    super("Product " + productId + " was not found");
  }
}
```

For example, a service can throw this exception when its repository returns an empty result. Never put credentials, SQL, or other sensitive data in the exception message.

## 🛠️ Step 3: Map the Exception to a Problem

Use one `@RestControllerAdvice` as the HTTP boundary for this error. The `type` URI is a stable identifier for the problem kind; `detail` and the extension code form the client-facing contract.

```java filename="ApiExceptionHandler.java"
import java.net.URI;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class ApiExceptionHandler {
  @ExceptionHandler(ProductNotFoundException.class)
  ProblemDetail handleProductNotFound(
      ProductNotFoundException exception, HttpServletRequest request) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(
        HttpStatus.NOT_FOUND, "The requested product does not exist.");
    problem.setType(URI.create(
        "https://api.example.com/problems/product-not-found"));
    problem.setTitle("Product not found");
    problem.setInstance(URI.create(request.getRequestURI()));
    problem.setProperty("code", "PRODUCT_NOT_FOUND");
    return problem;
  }
}
```

The exception parameter is available for server-side logging, but this handler intentionally does not return its message. Keep the type URI stable when wording changes; clients should not parse `detail` to decide how to react.

## 🧪 Step 4: Check the HTTP Contract

Call an endpoint that raises `ProductNotFoundException`, for example `GET /api/products/42`. The status and media type are part of the contract, not just the JSON body.

```bash
curl -i http://localhost:8080/api/products/42
```

Expect `404 Not Found`, `Content-Type: application/problem+json`, and a body similar to:

```json
{
  "type": "https://api.example.com/problems/product-not-found",
  "title": "Product not found",
  "status": 404,
  "detail": "The requested product does not exist.",
  "instance": "/api/products/42",
  "code": "PRODUCT_NOT_FOUND"
}
```

If the response is a generic `500`, confirm the request reaches the MVC application and the advice is component-scanned. Test framework validation errors separately because their field details may need a dedicated response.

## 🛠️ Step 5: Keep Unexpected Failures Private

Handle known domain failures explicitly and let unexpected failures remain server errors. Log exceptions with a request or trace identifier, but return a generic public message. Never serialize a stack trace or raw database exception into the problem body.

---

## 🏁 Conclusion

Problem Details gives clients one predictable format while keeping domain meaning separate from internal exceptions. Before production, document the problem type URIs, add contract tests for each public error, and ensure logs carry a correlation ID without exposing sensitive response data.
