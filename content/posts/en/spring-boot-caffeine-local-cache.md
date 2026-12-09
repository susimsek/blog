---
title: 'Local Caching with Caffeine in Spring Boot'
publishedDate: '2026-10-03'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Add a bounded Caffeine cache to Spring Boot, set access-based expiration, cache service reads, and evict entries after updates.'
thumbnail: '/images/spring-boot-caffeine-local-cache-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'caching'
    name: 'Caching'
    color: 'brown'
---

Repeated reads of the same reference data can add avoidable database load and latency. A local Caffeine cache can reuse recent results inside one Spring Boot process. This tutorial bounds its size, expires inactive entries, and removes a cached product after an update.

## 🌟 What You Will Build

Spring Boot's cache abstraction lets service methods declare what to cache, while Caffeine supplies the in-memory implementation. The example uses `@Cacheable` for reads and `@CacheEvict` after a successful update. This cache is local to one process and does not synchronize entries between replicas. See the [Spring Boot caching reference](https://docs.spring.io/spring-boot/reference/io/caching.html).

## 📋 Prerequisites

- Java 17 or later and a Spring Boot application with a service and product repository.
- A Maven project using Spring Boot dependency management.
- A product lookup that tolerates stale data, including potentially long-lived entries under access-based expiration.

## 🛠️ Step 1: Add the Cache Dependencies

Add Spring's cache starter and Caffeine to the project. Let the Spring Boot parent or BOM manage compatible versions instead of assigning independent versions.

```xml filename="pom.xml"
<dependencies>
  <dependency>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-cache</artifactId>
  </dependency>
  <dependency>
    <groupId>com.github.ben-manes.caffeine</groupId>
    <artifactId>caffeine</artifactId>
  </dependency>
</dependencies>
```

The cache starter provides Spring's cache integration. With Caffeine on the classpath, Boot can configure a Caffeine-backed cache manager.

## 🛠️ Step 2: Enable Caching

Enable cache annotations once in the application context. Keep the annotation on a configuration or application class rather than toggling caching inside individual methods.

```java filename="CacheConfiguration.java"
import org.springframework.cache.annotation.EnableCaching;
import org.springframework.context.annotation.Configuration;

@Configuration
@EnableCaching
public class CacheConfiguration {
}
```

Spring applies these annotations through a proxy, so a call from outside the bean must reach the annotated method through that proxy.

## 🛠️ Step 3: Set a Name, Size Bound, and Expiration

Declare the cache at startup and use a Caffeine spec to prevent unbounded growth. `expireAfterAccess=600s` removes an entry after ten minutes without a read; each successful read starts that inactivity interval again.

```properties filename="application.properties"
spring.cache.cache-names=products
spring.cache.caffeine.spec=maximumSize=500,expireAfterAccess=600s
```

The size limit and expiration solve different problems: one caps how many entries the cache retains, while the other limits how long an idle entry remains eligible for reuse. Access-based expiration does not bound the age of a frequently read entry. If entry age must be bounded, consider `expireAfterWrite` as well and test the resulting freshness policy; neither expiration nor local eviction guarantees immediate consistency with external writes.

## 🛠️ Step 4: Cache Reads and Evict Updated Products

Use one stable cache name for reads and writes. This example assumes `ProductRepository` already loads and saves products and `Product` is a record with `id` and `name` fields; an update evicts the corresponding key only after the method succeeds.

```java filename="ProductService.java"
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

@Service
public class ProductService {
  private final ProductRepository repository;

  public ProductService(ProductRepository repository) {
    this.repository = repository;
  }

  @Cacheable(cacheNames = "products", key = "#p0")
  public Product findById(long id) {
    return repository.findById(id)
        .orElseThrow(() -> new ProductNotFoundException(id));
  }

  @CacheEvict(cacheNames = "products", key = "#p0")
  public Product update(long id, UpdateProductRequest request) {
    Product current = repository.findById(id)
        .orElseThrow(() -> new ProductNotFoundException(id));
    return repository.save(new Product(current.id(), request.name()));
  }
}
```

:::warning
The first call for an ID loads the repository; a later call can reuse the cached value. With no concurrent requests, the first read after a successful update loads the new value. A concurrent read can load an old value before the update and put it into the cache after eviction, so this example alone does not guarantee consistency under races. If saving fails, the default eviction timing leaves the previous entry in place; choose a concurrency and invalidation policy that matches the application's consistency requirements.
:::

## 🧪 Step 5: Verify the Cache Behavior

Call the same product endpoint twice and inspect repository query logs or a test spy. The first call should perform a lookup; the second should not. Update the product, call the read endpoint again, and confirm that the new name appears after another repository lookup.

For deterministic tests, use a fresh application context or clear the cache between cases. Do not rely on timing alone to prove expiration: set a short test duration in a test profile and verify that an idle entry is loaded again after the configured interval.

---

## 🏁 Conclusion

Spring Cache and Caffeine reduce repeated local reads with a bounded, expiring cache and explicit invalidation after updates. Before production, measure hit rate and memory use, define an acceptable stale-data window, and use a shared cache or invalidation strategy if multiple application instances must stay consistent.
