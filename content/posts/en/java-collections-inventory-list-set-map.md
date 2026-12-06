---
title: 'Java Collections Guide: Build an Inventory with List, Set, and Map'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Build a small Java inventory and learn when an ordered List, a unique-value Set, and a key-based Map each make the code simpler.'
thumbnail: '/images/java-collections-inventory-list-set-map-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

Collections are easier to choose when you start from the questions your program needs to answer. This tutorial builds a tiny inventory and uses a `List`, a `Set`, and a `Map` for three different jobs.

## 🌟 What You'll Build

The program receives stock items, rejects duplicate stock-keeping units (SKUs), and then reports the inventory and its categories. A list keeps the incoming sequence, a set keeps category names unique, and a map makes an item addressable by its SKU.

These types are not interchangeable. Choosing one based on the access pattern keeps the intent visible and avoids writing extra search or duplicate-removal code.

## 📋 Prerequisites

- JDK 17 or newer, because this example uses a Java record.
- A terminal and basic familiarity with variables, loops, and methods.

## 🛠️ Step 1: Create the Inventory Program

Save this complete program as `InventoryDemo.java`. `List.of` supplies the input in a known order; `LinkedHashMap` and `LinkedHashSet` retain first-seen order while enforcing their key and uniqueness rules.

```java filename="InventoryDemo.java"
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

record Item(String sku, String name, String category, int quantity) {}

public class InventoryDemo {
    public static void main(String[] args) {
        List<Item> received = List.of(
            new Item("KB-1", "Keyboard", "peripheral", 8),
            new Item("CB-2", "Cable", "accessory", 20),
            new Item("MS-3", "Mouse", "peripheral", 4),
            new Item("KB-1", "Duplicate keyboard", "peripheral", 2)
        );

        Map<String, Item> bySku = new LinkedHashMap<>();
        Set<String> categories = new LinkedHashSet<>();
        List<String> rejectedSkus = new ArrayList<>();

        for (Item item : received) {
            if (item.sku().isBlank() || item.quantity() < 0) {
                rejectedSkus.add(item.sku());
                continue;
            }

            Item previous = bySku.putIfAbsent(item.sku(), item);
            if (previous != null) {
                rejectedSkus.add(item.sku());
            } else {
                categories.add(item.category());
            }
        }

        System.out.println("Items: " + bySku.size());
        System.out.println("Lookup KB-1: " + bySku.get("KB-1"));
        System.out.println("Categories: " + categories);
        System.out.println("Rejected SKUs: " + rejectedSkus);
    }
}
```

The `Item` record is a compact data carrier. The collections do the main work: `received` preserves every input row, `bySku` permits direct lookup and refuses to replace an existing SKU, and `categories` stores each category once.

## ▶️ Step 2: Compile and Run It

Run these commands from the directory containing `InventoryDemo.java`. The compiler creates the class files, and the program prints the accepted inventory summary.

```bash
javac InventoryDemo.java
java InventoryDemo
```

Expected output:

```text
Items: 3
Lookup KB-1: Item[sku=KB-1, name=Keyboard, category=peripheral, quantity=8]
Categories: [peripheral, accessory]
Rejected SKUs: [KB-1]
```

`putIfAbsent` leaves the first `KB-1` item in the map. The second row is recorded as rejected, while the set contains `peripheral` only once even though two accepted items use it.

## 🛠️ Step 3: Choose the Collection for the Operation

Use a `List` when position or repeated values matter, such as an import batch or a display sequence. A `Set` is a better fit when membership and uniqueness are the contract. A `Map<K, V>` fits when callers have a key and need the associated value; here the key is the SKU.

The linked implementations are useful when stable iteration order is part of the output. If order is irrelevant, a plain `HashMap` or `HashSet` may be sufficient. Do not rely on their iteration order. Also decide what duplicate keys mean: keep the first value, replace it, or report an error. The example deliberately keeps the first and reports later duplicates.

## 🧪 Step 4: Check the Input Rules

Try changing the final input row's SKU to a new value and run the program again. The item count becomes four and the rejected list becomes empty. Try setting its quantity to `-1`; it is rejected before insertion.

This small program validates only the fields needed for the demonstration. In a real import, validate SKU format, category, and quantity at the input boundary, and add tests for duplicates, blank identifiers, and invalid quantities.

---

## 🏁 Conclusion

The inventory uses a `List` for the ordered batch, a `Set` for unique categories, and a `Map` for SKU lookup. Before using the pattern in production, add boundary validation and automated tests for duplicate and malformed rows, then decide whether the data belongs in persistent storage rather than process memory.
