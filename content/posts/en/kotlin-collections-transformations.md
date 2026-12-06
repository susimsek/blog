---
title: 'Filtering and Transforming Kotlin Collections'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Filter inventory, transform nullable values, group and count records, and compare eager collections with lazy sequences using a tested Kotlin example.'
thumbnail: '/images/kotlin-collections-transformations-thumbnail.webp'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
---

An inventory list often needs more than one pass: select available items, display their names, and summarize them by category. Kotlin's collection operations let you express each step directly, but choosing the wrong operation can quietly discard duplicate keys or allocate lists you do not need.

## 🌟 What You'll Build

We'll turn a small in-memory inventory into a report using filtering, transformation, grouping, and a sequence. The same runnable file includes checks for the normal result and important edge cases. This is a Kotlin/JVM example; it does not query a database or demonstrate concurrent access.

## 📋 Prerequisites

- JDK 17 and a Kotlin/JVM command-line compiler (`kotlinc`) 1.9 or newer available on your `PATH`.
- Familiarity with data classes, lists, lambdas, and nullable types.
- No third-party dependencies or explicit imports: the example uses Kotlin's standard library and its default imports. `kotlinc -include-runtime` packages the runtime into the executable jar.

## 🛠️ Step 1: Build an Inventory Report

Create `InventoryReport.kt` in an empty working directory. The complete file contains both the report and its executable checks:

```kotlin filename="InventoryReport.kt"
data class Item(
    val id: Int,
    val name: String,
    val category: String,
    val quantity: Int,
    val sku: String?,
    val tags: List<String>,
)

data class Report(
    val availableNames: List<String>,
    val unavailableNames: List<String>,
    val skus: List<String>,
    val tags: List<String>,
    val namesByCategory: Map<String, List<String>>,
    val countsByCategory: Map<String, Int>,
)

fun buildReport(items: List<Item>): Report {
    val (available, unavailable) = items.partition { it.quantity > 0 }
    val namesByCategory = available
        .groupBy(keySelector = { it.category }, valueTransform = { it.name })

    return Report(
        availableNames = available.map { it.name },
        unavailableNames = unavailable.map { it.name },
        skus = available.mapNotNull { it.sku },
        tags = available.flatMap { it.tags }.distinct().sorted(),
        namesByCategory = namesByCategory,
        countsByCategory = available.groupingBy { it.category }.eachCount(),
    )
}

fun sampleItems(): List<Item> = listOf(
    Item(1, "Keyboard", "Accessories", 3, "KB-1", listOf("desk", "usb")),
    Item(2, "Mouse", "Accessories", 0, "MS-1", listOf("usb")),
    Item(3, "Monitor", "Displays", 2, null, listOf("desk", "video")),
    Item(4, "Dock", "Accessories", 1, "DK-1", listOf("desk", "usb")),
)

fun runChecks() {
    val items = sampleItems()
    val report = buildReport(items)
    check(report.availableNames == listOf("Keyboard", "Monitor", "Dock"))
    check(report.unavailableNames == listOf("Mouse"))
    check(report.skus == listOf("KB-1", "DK-1"))
    check(report.tags == listOf("desk", "usb", "video"))
    check(report.namesByCategory == mapOf(
        "Accessories" to listOf("Keyboard", "Dock"),
        "Displays" to listOf("Monitor"),
    ))
    check(report.countsByCategory == mapOf("Accessories" to 2, "Displays" to 1))

    val empty = buildReport(emptyList())
    check(empty.availableNames.isEmpty() && empty.unavailableNames.isEmpty())
    check(empty.skus.isEmpty() && empty.tags.isEmpty())
    check(empty.namesByCategory.isEmpty() && empty.countsByCategory.isEmpty())
    check(buildReport(listOf(items[1])).availableNames.isEmpty())
    check(buildReport(listOf(items[2])).skus.isEmpty())

    val byCategory = items.associateBy { it.category }
    check(byCategory.getValue("Accessories").name == "Dock")
    check(items.groupBy { it.category }.getValue("Accessories").size == 3)

    var visited = 0
    val firstTwo = items.asSequence()
        .filter { visited++; it.quantity > 0 }
        .map { it.name }
        .take(2)
    check(visited == 0)
    check(firstTwo.toList() == listOf("Keyboard", "Monitor"))
    check(visited == 3)
}

fun main() {
    runChecks()
    val report = buildReport(sampleItems())
    println("Available: ${report.availableNames}")
    println("Unavailable: ${report.unavailableNames}")
    println("SKUs: ${report.skus}")
    println("Tags: ${report.tags}")
    println("By category: ${report.namesByCategory}")
    println("Counts: ${report.countsByCategory}")
    println("All checks passed")
}
```

`partition` returns matching and non-matching lists in a `Pair`; destructuring names them `available` and `unavailable`. For just one side, use `items.filter { it.quantity > 0 }` instead. A quantity of zero or less is treated as unavailable in this example; validate negative quantities separately if the domain forbids them.

## 🛠️ Step 2: Choose the Right Transformation

`map` produces one name per available item. `mapNotNull` omits null results, so the monitor remains in the report but has no entry in `skus`. It does not remove blank strings or validate SKU format. `flatMap` concatenates the tag lists; `distinct` removes duplicates and `sorted` gives the displayed tags a predictable order.

These operations return new collection structures rather than changing the source list. They are not a deep copy: mutable objects inside a result can still be shared. Kotlin's `List` interface is read-only, not a guarantee that the underlying data can never change.

## 🛠️ Step 3: Group, Count, and Handle Duplicate Keys

`groupBy` collects each category's names into a list. `groupingBy(...).eachCount()` counts records per key without constructing a list of records for every group. Use the former when you need the members and the latter when counts are sufficient; the report deliberately shows both.

`associateBy` has different semantics: when keys collide, the last element wins. The checks show that `Accessories` maps to `Dock`, while `groupBy` retains all three accessories, including the unavailable mouse. Use a genuinely unique key, reject duplicates explicitly, or group them when losing records would be incorrect. Map equality in the checks does not depend on key order; sort keys explicitly when output order is part of your contract.

## 🛠️ Step 4: Understand Lazy Sequences

The checks build a sequence from the existing list, then filter, map, and take two names. Intermediate operations are lazy: `visited` stays at zero until `toList()` consumes the sequence. The terminal operation visits three items to find the two available ones and stops before `Dock`.

An ordinary list pipeline evaluates each operation eagerly and creates intermediate results; a sequence can avoid some of that work, especially with `take`. It still starts with an already materialized list here, and terminal or stateful operations can require memory. Sequences also have overhead, so measure with representative data rather than assuming they are faster. A sequence can be evaluated again on another traversal, so avoid relying on side effects; some sequence implementations are single-use.

## ▶️ Step 5: Compile and Run

From the directory containing `InventoryReport.kt`, run:

```bash
kotlinc InventoryReport.kt -include-runtime -d inventory-report.jar
java -jar inventory-report.jar
```

Expected output:

```text
Available: [Keyboard, Monitor, Dock]
Unavailable: [Mouse]
SKUs: [KB-1, DK-1]
Tags: [desk, usb, video]
By category: {Accessories=[Keyboard, Dock], Displays=[Monitor]}
Counts: {Accessories=2, Displays=1}
All checks passed
```

The example's maps display keys in encounter order. If a `check` fails, the program throws an exception before printing the report. Remove `inventory-report.jar` when finished; no services or persistent data were created.

## 🧪 Step 6: Exercise the Checks

The checks cover empty input, an unavailable-only list, a missing SKU, duplicate category keys, grouping, and sequence short-circuiting. To confirm a failure is visible, temporarily change the expected accessory count from `2` to `3`, recompile, and run: the process should fail with `IllegalStateException`. Restore `2` and rerun to recover the expected output.

For a real application, put equivalent cases in its normal test suite and add domain-specific cases such as invalid quantities and duplicate IDs. Do not log private item data merely to inspect a pipeline; the sample data here is synthetic.

For further details, see the official Kotlin guides to [filtering](https://kotlinlang.org/docs/collection-filtering.html), [transformations](https://kotlinlang.org/docs/collection-transformations.html), [grouping](https://kotlinlang.org/docs/collection-grouping.html), and [sequences](https://kotlinlang.org/docs/sequences.html).

---

## 🏁 Conclusion

The report separates selection, transformation, and aggregation while keeping the duplicate-key and null behavior visible. Start with collection operations for clarity, then consider a sequence when a measured workload benefits from lazy processing or early termination.
