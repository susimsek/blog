---
title: 'Filter and Group Collections with Java Streams'
publishedDate: '2026-10-31'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Use Java streams to filter inventory, transform names, group items, and handle duplicate keys, with a runnable example and tests.'
thumbnail: '/images/java-stream-api-collections-thumbnail.webp'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

A collection often needs several views: a list of items to reorder, names grouped by category, or a total per category. Java streams let us describe each view as a pipeline without changing the input collection.

## 🌟 What We'll Build

We'll start with an in-memory inventory and produce a sorted reorder list, grouped names, unique tags, category totals, and a lookup that handles duplicate SKUs. The program and its tests use only the JDK; no database, build tool, or external dependency is required.

A stream is a sequence of elements processed by a pipeline, not a new collection. Operations such as `filter`, `map`, and `flatMap` are intermediate; a terminal operation such as `toList` or `collect` produces the result. Intermediate operations are lazy, and a stream cannot be reused after a terminal operation. Create a fresh stream from the collection for each result.

## 📋 Prerequisites

- JDK 17 or later, including `java` and `javac` on your `PATH`. The example uses records and `Stream.toList()`.
- A terminal and basic familiarity with lists, methods, and lambdas.

## 🛠️ Step 1: Create the Inventory Report

Save this complete program as `StreamInventory.java` in an empty working directory. Quantities represent whole units, not prices; the input is deliberately small and trusted.

```java filename="StreamInventory.java"
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;

public class StreamInventory {
    record Item(String sku, String name, String category, int quantity, List<String> tags) {}

    static List<Item> sampleItems() {
        return List.of(
            new Item("KB-1", "Keyboard", "peripheral", 4, List.of("usb", "office")),
            new Item("CB-2", "Cable", "accessory", 12, List.of("usb")),
            new Item("MS-3", "Mouse", "peripheral", 2, List.of("wireless", "office")),
            new Item("KB-1", "Keyboard replacement", "peripheral", 7, List.of("usb"))
        );
    }

    static List<String> reorderNames(List<Item> items, int threshold) {
        return items.stream()
            .filter(item -> item.quantity() <= threshold)
            .map(Item::name)
            .sorted()
            .toList();
    }

    static Map<String, List<String>> namesByCategory(List<Item> items) {
        return items.stream().collect(Collectors.groupingBy(
            Item::category,
            TreeMap::new,
            Collectors.mapping(Item::name, Collectors.toList())
        ));
    }

    static List<String> uniqueTags(List<Item> items) {
        return items.stream()
            .flatMap(item -> item.tags().stream())
            .distinct()
            .sorted()
            .toList();
    }

    static Map<String, Integer> unitsByCategory(List<Item> items) {
        return items.stream().collect(Collectors.groupingBy(
            Item::category, TreeMap::new, Collectors.summingInt(Item::quantity)
        ));
    }

    static Map<String, Item> firstBySku(List<Item> items) {
        return items.stream().collect(Collectors.toMap(
            Item::sku, Function.identity(), (first, later) -> first, TreeMap::new
        ));
    }

    public static void main(String[] args) {
        List<Item> items = sampleItems();
        System.out.println("Reorder: " + reorderNames(items, 5));
        System.out.println("Names: " + namesByCategory(items));
        System.out.println("Tags: " + uniqueTags(items));
        System.out.println("Units: " + unitsByCategory(items));
        System.out.println("First KB-1: " + firstBySku(items).get("KB-1").name());
    }
}
```

### Read the Pipelines

`filter` keeps quantities at or below the threshold, `map` extracts names, and `sorted` orders those names. `flatMap` turns each item's tag list into a stream of individual tags; `distinct` removes equal tags before sorting. These transformations do not modify `items`.

`groupingBy` classifies each item by category. Its downstream `mapping` collector gathers names, while `summingInt` adds quantities. The explicit `TreeMap` factories sort category keys; names inside each group follow the encounter order of this sequential list stream. Without an explicit map factory, don't assume the returned map's implementation or iteration order. `summingInt` uses `int` arithmetic and can overflow; choose an appropriate numeric type and overflow policy for real data.

The two `KB-1` entries illustrate duplicate keys. The two-argument `toMap` throws `IllegalStateException` on duplicates; this example explicitly retains the first value in the sequential encounter order. Grouping and totals still include both rows: they are reports over the original input, not over the SKU lookup. In an actual inventory, decide whether duplicate SKUs should be rejected, merged, or treated as separate records before reporting.

## ▶️ Step 2: Compile and Run

In the directory containing the file, run:

```bash
javac --release 17 StreamInventory.java
java StreamInventory
```

Expected output:

```text
Reorder: [Keyboard, Mouse]
Names: {accessory=[Cable], peripheral=[Keyboard, Mouse, Keyboard replacement]}
Tags: [office, usb, wireless]
Units: {accessory=12, peripheral=13}
First KB-1: Keyboard
```

## 🧪 Step 3: Test Boundaries and Duplicates

Save the following as `StreamInventoryTest.java` in the same directory. It uses explicit checks, so it does not depend on the JVM's disabled-by-default `assert` statements or a test framework.

```java filename="StreamInventoryTest.java"
import java.util.List;
import java.util.Map;
import java.util.Objects;

public class StreamInventoryTest {
    private static void check(Object expected, Object actual) {
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("Expected " + expected + " but got " + actual);
        }
    }

    public static void main(String[] args) {
        var items = StreamInventory.sampleItems();
        check(List.of("Keyboard", "Mouse"), StreamInventory.reorderNames(items, 5));
        check(List.of("Keyboard", "Mouse"), StreamInventory.reorderNames(items, 4));
        check(List.of(), StreamInventory.reorderNames(items, 1));
        check(Map.of("accessory", List.of("Cable"), "peripheral",
                List.of("Keyboard", "Mouse", "Keyboard replacement")),
            StreamInventory.namesByCategory(items));
        check(List.of("office", "usb", "wireless"), StreamInventory.uniqueTags(items));
        check(Map.of("accessory", 12, "peripheral", 13), StreamInventory.unitsByCategory(items));
        check("Keyboard", StreamInventory.firstBySku(items).get("KB-1").name());
        check(Map.of(), StreamInventory.firstBySku(List.of()));
        check(Map.of(), StreamInventory.namesByCategory(List.of()));
        check(List.of(), StreamInventory.uniqueTags(List.of()));
        check(Map.of(), StreamInventory.unitsByCategory(List.of()));
        check(4, items.size());
        try {
            StreamInventory.reorderNames(items, 5).add("Unexpected");
            throw new AssertionError("Expected an unmodifiable list");
        } catch (UnsupportedOperationException expected) {
            // Stream.toList() returns an unmodifiable list.
        }
        System.out.println("All checks passed");
    }
}
```

Compile and run the tests:

```bash
javac --release 17 StreamInventory.java StreamInventoryTest.java
java StreamInventoryTest
```

The expected output is `All checks passed`; a failed check throws an `AssertionError` and exits with an error. The threshold of four includes the keyboard, which verifies the inclusive boundary. The test also checks an empty result, empty inputs, duplicate handling, and the unmodifiable result of `Stream.toList()`.

## 🛠️ Step 4: Choose the Right Stream Behavior

`Stream.toList()` returns an unmodifiable list, but its elements are not made immutable. If a mutable result is required, explicitly collect into an `ArrayList` with `Collectors.toCollection(java.util.ArrayList::new)`. Do not infer the mutability of `Collectors.toList()` or the default map implementation from a particular JDK.

The example assumes non-null items, fields, tag lists, and category keys. Validate external data at the boundary; `groupingBy` does not accept a null classifier result. Avoid modifying the source while a pipeline runs or relying on side effects in intermediate operations, which may not always execute. A list-backed stream needs no closing, but streams backed by I/O resources, such as `Files.lines`, should be used in try-with-resources.

Start with sequential streams. Parallel execution can introduce coordination and map-merging costs, and concurrent grouping can change ordering guarantees. Measure realistic workloads before changing execution mode; avoid shared mutable state inside stream operations. For database-backed data, filter and aggregate in the database when appropriate instead of loading an unbounded result into memory.

To remove only the class files generated by this example when finished, run:

```bash
rm StreamInventory.class 'StreamInventory$Item.class' StreamInventoryTest.class
```

See the official [Stream API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Stream.html), [Collectors API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collectors.html), and [stream package documentation](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/package-summary.html) for operation contracts and parallelism.

---

## 🏁 Conclusion

The inventory now has separate stream pipelines for filtering, transformation, grouping, and duplicate-aware lookup, with executable checks for their results. These are in-memory reports over trusted sample data; add validation and a deliberate duplicate policy before using real input.
