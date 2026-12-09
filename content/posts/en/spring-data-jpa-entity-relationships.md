---
title: 'Mapping Relationships with Spring Data JPA'
publishedDate: '2026-10-06'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Map an order and its line items with JPA, keep both sides of a bidirectional association in sync, and choose cascade and orphan removal safely.'
thumbnail: '/images/spring-data-jpa-entity-relationships-thumbnail.webp'
topics:
  - id: 'spring-boot'
    name: 'Spring Boot'
    color: 'green'
  - id: 'jpa'
    name: 'JPA'
    color: 'blue'
---

JPA relationships describe both object navigation and database foreign keys. Choosing the owning side, cascade rules, and fetch behavior deliberately prevents missing links, accidental deletes, and slow query patterns. We will map an order, its private line items, and shared products using Spring Data JPA.

## 🌟 Start with Ownership and Lifecycle

In a bidirectional one-to-many relationship, the `ManyToOne` side normally owns the foreign key. The `OneToMany` side points back with `mappedBy`. Updating only the collection in Java does not update the owning side, so helper methods should keep both references synchronized.

Cascade is a lifecycle decision, not a shortcut to save every object in a graph. An order line belongs to one order and can be cascaded from it; a product is shared catalog data and should not be deleted when an order is removed.

## 📋 Prerequisites

- A Spring Boot project with Spring Data JPA and a relational database configured.
- Familiarity with Java classes, constructors, and repository interfaces.
- Migrations or schema management for `purchase_orders`, `order_lines`, and `products`.

## 🛠️ Step 1: Map the Aggregate and Its Private Children

The order owns its collection lifecycle. `mappedBy = "order"` names the field on `OrderLine` that owns the foreign key. `orphanRemoval` deletes a line removed from the order; it does not apply to the shared `Product` entity.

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

Returning an unmodifiable view prevents callers from changing the collection without using the synchronization methods. `attachTo` rejects an already attached line before the collection changes, preventing duplicate entries and conflicting owners. With `orphanRemoval`, treat a removed persisted line as deleted rather than reassigning it to another order. Avoid generated `toString`, `equals`, or `hashCode` methods that walk both sides of a bidirectional relationship; they can recurse or trigger lazy database access.

## 🛠️ Step 2: Put the Foreign Key on the Many Side

`OrderLine.order` owns the `order_id` column. Its product association points to shared catalog data, so it deliberately has no cascade setting. The explicit lazy fetch request avoids asking every order-line lookup to eagerly load its product, although JPA providers may treat lazy loading for a to-one association as a hint.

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

The relational schema has `order_lines.order_id` and `order_lines.product_id` foreign keys. The `PurchaseOrder` collection is the inverse view; the database relationship is written through `OrderLine.order`.

## 🛠️ Step 3: Keep Shared Products Independent

Products can be referenced by many orders. They must not be created, merged, or deleted as a side effect of saving an order. A small product entity and repositories make that lifecycle boundary explicit.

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

The fetch join loads the order and its lines in one query for a detail view.

:::warning
Do not use a collection fetch join as a shortcut for paginating orders: the joined rows multiply the parent rows. For a paged screen, page order IDs first and load the needed associations in a bounded second query.
:::

## 🛠️ Step 4: Save Through a Transactional Service

Load an existing product, connect a new line through the order helper, and save the aggregate root. Cascading from the order persists the new private line; the already managed product remains an independent row.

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

With one product and quantity `2`, saving the order should create one `purchase_orders` row and one `order_lines` row referencing the existing product. Removing that line from a managed order and flushing should delete the line because of `orphanRemoval`; the product row should remain.

## 🧪 Step 5: Check the Mapping at the Database Boundary

Use a repository integration test to persist an order, clear the persistence context, and load it with `findDetailedById`. Verify that the order has its expected lines and that each line references the original product. Then remove one line, flush, and verify only the `order_lines` row was removed.

Also test invalid quantities and missing product IDs at the service boundary. Attempt to add the same line twice and to a second order; both attempts should fail without changing either collection. These checks catch cases that a successful in-memory object graph alone cannot reveal, such as an unset owning side or an unintended cascade.

---

## 🏁 Conclusion

The mapping keeps the foreign key on `OrderLine`, synchronizes both Java references through aggregate methods, cascades only to order-owned children, and loads details intentionally. Before production, add database constraints and migration tests, inspect generated SQL for N+1 queries, and return DTOs from API boundaries instead of exposing lazy entities.
