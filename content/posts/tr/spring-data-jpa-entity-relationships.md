---
title: 'Spring Data JPA ile İlişki Eşleme'
publishedDate: '2026-10-06'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'JPA ile sipariş ve kalemlerini eşleyin, çift yönlü ilişkinin iki tarafını senkron tutun; cascade ve orphan removal kararlarını güvenle verin.'
thumbnail: '/images/spring-data-jpa-entity-relationships-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'jpa'
    name: 'JPA'
    color: 'blue'
---

JPA ilişkileri hem nesnelerin birbirine erişimini hem de veritabanındaki foreign key’leri tanımlar. Sahip tarafı, cascade kurallarını ve veri çekme davranışını bilinçli seçmek; eksik bağlantıları, yanlışlıkla silmeleri ve yavaş sorgu örüntülerini önler. Spring Data JPA ile sipariş, ona ait satırlar ve paylaşılan ürünleri eşleyeceğiz.

## 🌟 Önce Sahipliği ve Yaşam Döngüsünü Belirleyin

Çift yönlü one-to-many ilişkide foreign key’in sahibi genellikle `ManyToOne` tarafıdır. `OneToMany` tarafı `mappedBy` ile ona işaret eder. Java’da yalnızca collection’ı güncellemek sahip tarafı değiştirmez; yardımcı metotlar iki referansı da senkron tutmalıdır.

Cascade, nesne grafiğindeki her şeyi kaydetmek için bir kestirme değil, yaşam döngüsü kararıdır. Sipariş kalemi tek bir siparişe aittir ve onun üzerinden cascade edilebilir; ürün ise paylaşılan katalog verisidir, sipariş silinince silinmemelidir.

## 📋 Gereksinimler

- Spring Data JPA ve ilişkisel veritabanı yapılandırılmış bir Spring Boot projesi.
- Java sınıfları, constructor’lar ve repository arayüzleri hakkında temel bilgi.
- `purchase_orders`, `order_lines` ve `products` şemalarını yöneten migration veya şema yönetimi.

## 🛠️ Adım 1: Aggregate ve Ona Ait Alt Nesneleri Eşleyin

Sipariş, collection’ının yaşam döngüsünü yönetir. `mappedBy = "order"`, `OrderLine` içindeki foreign key sahibi alanı adlandırır. `orphanRemoval`, siparişten çıkarılan kalemi siler; paylaşılan `Product` entity’si için geçerli değildir.

```java filename="PurchaseOrder.java"
package com.example.orders;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Objects;

@Entity
@Table(name = "purchase_orders")
public class PurchaseOrder {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @OneToMany(mappedBy = "order", fetch = FetchType.LAZY,
            cascade = CascadeType.ALL, orphanRemoval = true)
    private List<OrderLine> lines = new ArrayList<>();

    protected PurchaseOrder() {}

    public void addLine(OrderLine line) {
        Objects.requireNonNull(line, "line");
        line.attachTo(this);
        lines.add(line);
    }

    public void removeLine(OrderLine line) {
        if (lines.remove(line)) {
            line.detachFromOrder();
        }
    }

    public Long getId() {
        return id;
    }

    public List<OrderLine> getLines() {
        return Collections.unmodifiableList(lines);
    }
}
```

Değiştirilemeyen bir görünüm döndürmek, çağıranların senkronizasyon metotlarını kullanmadan collection’ı değiştirmesini önler. `attachTo`, collection değişmeden önce zaten bağlı olan kalemi reddederek yinelenen girişleri ve çelişen sahipliği önler. `orphanRemoval` kullanırken çıkarılan kayıtlı kalemi başka bir siparişe atamak yerine silinmiş kabul edin. Çift yönlü ilişkiyi dolaşan otomatik `toString`, `equals` veya `hashCode` metotlarından kaçının; bunlar özyinelemeye ya da lazy veritabanı erişimine neden olabilir.

## 🛠️ Adım 2: Foreign Key’i Many Tarafına Koyun

`OrderLine.order`, `order_id` sütununun sahibidir. Ürün ilişkisi paylaşılan katalog verisine gider, bu nedenle bilerek cascade ayarı içermez. To-one ilişkide açıkça lazy yükleme istiyoruz; ancak JPA sağlayıcıları to-one lazy isteğini bir ipucu olarak değerlendirebilir.

```java filename="OrderLine.java"
package com.example.orders;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

@Entity
@Table(name = "order_lines")
public class OrderLine {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "order_id", nullable = false)
    private PurchaseOrder order;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "product_id", nullable = false)
    private Product product;

    @Column(nullable = false)
    private int quantity;

    protected OrderLine() {}

    public OrderLine(Product product, int quantity) {
        if (product == null || quantity < 1) {
            throw new IllegalArgumentException("product and positive quantity are required");
        }
        this.product = product;
        this.quantity = quantity;
    }

    void attachTo(PurchaseOrder order) {
        if (this.order != null) {
            throw new IllegalStateException("line already belongs to an order");
        }
        this.order = order;
    }

    void detachFromOrder() {
        this.order = null;
    }
}
```

İlişkisel şemada `order_lines.order_id` ve `order_lines.product_id` foreign key’leri bulunur. `PurchaseOrder` collection’ı ters görünümü sağlar; veritabanı ilişkisi `OrderLine.order` üzerinden yazılır.

## 🛠️ Adım 3: Paylaşılan Ürünleri Bağımsız Tutun

Ürünlere birçok sipariş referans verebilir. Sipariş kaydedilirken yan etki olarak oluşturulmamalı, birleştirilmemeli veya silinmemelidir. Küçük bir ürün entity’si ve repository’ler bu yaşam döngüsü sınırını açıkça gösterir.

```java filename="Product.java"
package com.example.orders;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "products")
public class Product {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String sku;

    protected Product() {}

    public Long getId() {
        return id;
    }
}
```

```java filename="PurchaseOrderRepository.java"
package com.example.orders;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PurchaseOrderRepository extends JpaRepository<PurchaseOrder, Long> {
    @Query("select distinct o from PurchaseOrder o left join fetch o.lines where o.id = :id")
    Optional<PurchaseOrder> findDetailedById(@Param("id") Long id);
}
```

```java filename="ProductRepository.java"
package com.example.orders;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ProductRepository extends JpaRepository<Product, Long> {}
```

Fetch join, detay görünümü için siparişi ve kalemlerini tek sorguda yükler.

:::warning
Siparişleri sayfalarken collection fetch join’i kestirme olarak kullanmayın; birleştirilen satırlar üst nesne satırlarını çoğaltır. Sayfalı ekranda önce sipariş ID’lerini sayfalayın, sonra gereken ilişkileri sınırlı ikinci bir sorguda yükleyin.
:::

## 🛠️ Adım 4: Transaction’lı Servis Üzerinden Kaydedin

Mevcut bir ürünü yükleyin, yeni kalemi sipariş yardımcı metodu ile bağlayın ve aggregate kökünü kaydedin. Siparişten gelen cascade, yeni ve siparişe ait kalemi kaydeder; yönetilen ürün bağımsız bir satır olarak kalır.

```java filename="OrderService.java"
package com.example.orders;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class OrderService {
    private final PurchaseOrderRepository orders;
    private final ProductRepository products;

    public OrderService(PurchaseOrderRepository orders, ProductRepository products) {
        this.orders = orders;
        this.products = products;
    }

    @Transactional
    public Long createOrder(Long productId, int quantity) {
        Product product = products.findById(productId)
                .orElseThrow(() -> new IllegalArgumentException("product not found"));
        PurchaseOrder order = new PurchaseOrder();
        order.addLine(new OrderLine(product, quantity));
        return orders.save(order).getId();
    }

    @Transactional(readOnly = true)
    public PurchaseOrder getOrder(Long orderId) {
        return orders.findDetailedById(orderId)
                .orElseThrow(() -> new IllegalArgumentException("order not found"));
    }
}
```

Bir ürün ve `2` miktarıyla sipariş kaydetmek, bir `purchase_orders` satırı ve mevcut ürüne referans veren bir `order_lines` satırı oluşturmalıdır. Yönetilen siparişten bu kalemi çıkarıp flush etmek `orphanRemoval` nedeniyle kalemi silmeli; ürün satırı kalmalıdır.

## 🧪 Adım 5: Eşlemeyi Veritabanı Sınırında Kontrol Edin

Repository entegrasyon testinde siparişi kaydedin, persistence context’i temizleyin ve `findDetailedById` ile tekrar yükleyin. Siparişin beklenen kalemlere sahip olduğunu ve her kalemin ilk ürüne referans verdiğini doğrulayın. Sonra bir kalemi çıkarıp flush edin ve yalnızca `order_lines` satırının silindiğini kontrol edin.

Servis sınırında geçersiz miktar ve bulunamayan ürün ID’si durumlarını da test edin. Aynı kalemi iki kez ve ikinci bir siparişe eklemeyi deneyin; her iki deneme de collection’ları değiştirmeden başarısız olmalıdır. Bu kontroller, yalnızca bellekteki nesne grafiğinde görünmeyen; sahip tarafın ayarlanmaması veya istenmeyen cascade gibi hataları yakalar.

---

## 🏁 Sonuç

Bu eşleme foreign key’i `OrderLine` üzerinde tutar, aggregate metotlarıyla Java’daki iki referansı senkronize eder, yalnızca siparişe ait alt nesnelere cascade uygular ve detayları bilinçli yükler. Üretime geçmeden önce veritabanı kısıtları ve migration testleri ekleyin, N+1 sorguları için SQL’i inceleyin ve API sınırlarında lazy entity’ler yerine DTO döndürün.
