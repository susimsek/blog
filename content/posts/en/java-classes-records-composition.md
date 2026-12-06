---
title: 'Java Classes and Objects: Constructors, Records, and Composition'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Model a small shopping cart with Java classes and records, then use constructors and composition to keep invalid data out of the domain.'
thumbnail: '/images/java-classes-records-composition-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Java gives you more than one way to represent an object. A class is useful when an object owns behavior or changes over time; a record is a concise choice for a value whose identity comes from its data. This tutorial combines both in a small shopping cart.

## 🌟 What You'll Build

The example models products and cart lines as records, then uses a `ShoppingCart` class to hold lines and calculate a total. The cart is composed of smaller objects instead of inheriting from them.

The constructors validate values as objects are created. That keeps checks close to the data they protect and means the cart does not need to handle impossible quantities later.

## 📋 Prerequisites

- JDK 17 or newer for Java records.
- Basic familiarity with Java variables, methods, and `new`.

## 🛠️ Step 1: Define Values and Their Invariants

Create `OrderDemo.java`. The compact constructors validate record components; Java assigns the components after the constructor body succeeds. `BigDecimal` is used for prices instead of binary floating-point arithmetic.

```java filename="OrderDemo.java"
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

record Product(String sku, String name, BigDecimal unitPrice) {
    Product {
        Objects.requireNonNull(sku, "sku");
        Objects.requireNonNull(name, "name");
        Objects.requireNonNull(unitPrice, "unitPrice");
        if (sku.isBlank() || name.isBlank()) {
            throw new IllegalArgumentException("SKU and name are required");
        }
        if (unitPrice.signum() < 0) {
            throw new IllegalArgumentException("Price cannot be negative");
        }
    }
}

record CartLine(Product product, int quantity) {
    CartLine {
        Objects.requireNonNull(product, "product");
        if (quantity <= 0) {
            throw new IllegalArgumentException("Quantity must be positive");
        }
    }

    BigDecimal lineTotal() {
        return product.unitPrice().multiply(BigDecimal.valueOf(quantity));
    }
}

final class ShoppingCart {
    private final List<CartLine> lines = new ArrayList<>();

    public void add(Product product, int quantity) {
        lines.add(new CartLine(product, quantity));
    }

    public List<CartLine> lines() {
        return List.copyOf(lines);
    }

    public BigDecimal total() {
        return lines.stream()
            .map(CartLine::lineTotal)
            .reduce(BigDecimal.ZERO, BigDecimal::add);
    }
}

public class OrderDemo {
    public static void main(String[] args) {
        ShoppingCart cart = new ShoppingCart();
        cart.add(new Product("BOOK-1", "Java Primer", new BigDecimal("29.90")), 2);
        cart.add(new Product("MUG-2", "Coffee Mug", new BigDecimal("8.50")), 1);

        System.out.println("Lines: " + cart.lines().size());
        System.out.println("Total: " + cart.total().toPlainString());
    }
}
```

The records expose accessors such as `product.unitPrice()` and provide value-based `equals` and `toString`. Their immutability is shallow: this example is safe to share because its components are `String` and immutable `BigDecimal` values. A record containing a mutable list would need defensive copying.

## ▶️ Step 2: Compile and Inspect the Result

Compile and run the program from its directory. Two items cost `2 × 29.90 + 8.50`, so the output should contain two lines and a total of `68.30`.

```bash
javac OrderDemo.java
java OrderDemo
```

```text
Lines: 2
Total: 68.30
```

Try changing the quantity to zero. `CartLine` throws `IllegalArgumentException` before the invalid line can enter the cart. This is constructor validation: the object is either created in a valid state or not created.

## 🛠️ Step 3: Use Composition for the Cart

`ShoppingCart` has a list of `CartLine` objects, and each line has a `Product`. That relationship is composition: the cart delegates price calculation to its lines rather than extending `Product` or copying product fields into the cart.

The `lines()` method returns a snapshot with `List.copyOf`, so callers cannot mutate the cart through the returned list. The cart itself remains mutable through its `add` method. Keep that distinction deliberate: use records for simple values, and a class when you need controlled state changes or behavior.

## 🧪 Step 4: Exercise the Boundaries

Check three cases: a negative product price, a zero quantity, and an empty cart. The first two should be rejected by constructors; the empty cart should report `0` because `reduce` starts with `BigDecimal.ZERO`.

These checks are useful demonstrations, but production code also needs tests for rounding, currency, and cart updates. `BigDecimal` prevents binary floating-point surprises; it does not decide your currency scale or tax policy.

---

## 🏁 Conclusion

Records work well for validated values, while a class gives the cart controlled mutable behavior; composition connects them without an inheritance hierarchy. Before production use, define currency and rounding rules explicitly and add tests for price boundaries, quantity changes, and concurrent access if carts can be shared across threads.
