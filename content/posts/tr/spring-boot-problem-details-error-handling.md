---
title: 'Spring Boot’ta Problem Details ile Hata Yönetimi'
publishedDate: '2026-10-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Spring Boot REST API’sinde RFC 9457 Problem Details ile tutarlı hatalar döndürün, alan hatalarını güvenli HTTP yanıtlarına eşleyin ve curl ile doğrulayın.'
thumbnail: '/images/spring-boot-problem-details-error-handling-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

Bir API, stack trace veya veritabanı ayrıntılarını açığa çıkarmadan hataları öngörülebilir biçimde açıklamalıdır. Bu rehberde Spring Boot MVC API’sine RFC 9457 Problem Details ekleyip bulunamayan bir ürünü güvenli ve kararlı bir `404` yanıtına eşleyeceğiz.

## 🌟 Ne Oluşturacaksınız?

Tamamlandığında, kaynağın bulunamadığını hangi controller’ın saptadığı fark etmeksizin API aynı problem biçimini döndürür. Yanıt `application/problem+json` kullanır; kararlı bir problem türü ve istemci için yararlı, iç bilgileri sızdırmayan kısa bir mesaj içerir. Ayrıntılar için [Spring Boot hata yönetimi belgesine](https://docs.spring.io/spring-boot/reference/web/servlet.html) bakın.

## 📋 Gereksinimler

- Spring MVC kullanan Spring Boot uygulaması ve Java 17 veya üzeri.
- Spring Boot bağımlılık yönetimini kullanan Maven ya da Gradle projesi.
- `ProductNotFoundException` fırlatabilen bir controller veya servis.
- 4. Adım'daki HTTP kontrolü için `curl`.

## 🛠️ Adım 1: MVC Problem Details Desteğini Etkinleştirin

Spring MVC’nin yerleşik RFC 9457 hata işlemesini açın. Bu ayar MVC’nin ürettiği hataları kapsar; sonraki adımda uygulamaya özgü hataları da aynı biçime dönüştüreceğiz.

```properties filename="application.properties"
spring.mvc.problemdetails.enabled=true
```

Değişiklikten sonra uygulamayı yeniden başlatın. Bu ayarı, iş hatalarını açıkça ele almanın yerine kullanmayın.

## 🛠️ Adım 2: Alan Hatasını Tanımlayın

Genel bir `RuntimeException` fırlatmak yerine hataya alanınıza özgü bir ad verin. İstisna loglar için iç bağlam taşıyabilir; dışarı dönen yanıt ise bilinçli olarak seçilmiş bir mesaj kullanacaktır.

```java filename="ProductNotFoundException.java"
public class ProductNotFoundException extends RuntimeException {
  public ProductNotFoundException(long productId) {
    super("Product " + productId + " was not found");
  }
}
```

Örneğin repository boş sonuç döndürdüğünde servis bu istisnayı fırlatabilir. İstisna mesajına kimlik bilgisi, SQL veya başka hassas bilgiler koymayın.

## 🛠️ Adım 3: İstisnayı Problem Yanıtına Eşleyin

Bu hata için HTTP sınırında tek bir `@RestControllerAdvice` kullanın. `type` URI’si problem türünün kararlı tanımlayıcısıdır; `detail` ve ek `code` alanı istemciye açık sözleşmenin parçasıdır.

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

İstisna parametresi sunucu tarafında loglama için kullanılabilir; ancak bu handler mesajı dışarı döndürmez. Metin değişse bile `type` URI’sini kararlı tutun; istemciler nasıl tepki vereceklerine karar vermek için `detail` metnini ayrıştırmamalıdır.

## 🧪 Adım 4: HTTP Sözleşmesini Kontrol Edin

`ProductNotFoundException` oluşturan bir endpoint'i çağırın; örneğin `GET /api/products/42`. Yalnızca JSON gövdesi değil, durum kodu ve medya türü de sözleşmenin parçasıdır.

```bash
curl -i http://localhost:8080/api/products/42
```

Beklenen yanıt `404 Not Found`, `Content-Type: application/problem+json` ve aşağıdakine benzer bir gövdedir:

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

Yanıt genel bir `500` ise isteğin MVC uygulamasına ulaştığını ve advice sınıfının component scan kapsamında olduğunu doğrulayın. Framework doğrulama hatalarını ayrıca sınayın; alan ayrıntıları için özel bir yanıt gerekebilir.

## 🛠️ Adım 5: Beklenmeyen Hataları Gizli Tutun

Bilinen alan hatalarını açıkça ele alın, beklenmeyen hataları sunucu hatası olarak bırakın. İstisnayı istek veya trace kimliğiyle loglayın; ancak stack trace'i ya da ham veritabanı hatasını problem gövdesine koymayın.

---

## 🏁 Sonuç

Problem Details, alan anlamını iç istisnalardan ayrı tutarken istemcilere öngörülebilir bir yanıt biçimi sunar. Üretime çıkmadan önce problem türü URI’lerini belgeleyin, her dış hata için sözleşme testi ekleyin ve hassas yanıt verilerini açığa çıkarmadan logların korelasyon kimliği taşıdığını doğrulayın.
