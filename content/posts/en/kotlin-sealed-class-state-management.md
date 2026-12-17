---
title: 'Kotlin Sealed Classes and when for Safe State Management'
publishedDate: '2026-10-12'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Represent loading, success, and failure as Kotlin sealed states, then use an exhaustive when expression to handle every case.'
thumbnail: '/images/kotlin-sealed-class-state-management-thumbnail.webp'
readingTime: '6 min read'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
---

Several Boolean flags can describe a screen, but they can also contradict one another: `isLoading` and `hasError` might both be true. A sealed hierarchy makes the alternatives explicit and lets the compiler help you handle each one.

## 🌟 What You'll Build

We will model an inventory screen with four states: idle, loading, ready, and failed. A `when` expression will turn each state into a message without a catch-all `else` branch.

This approach is useful when a value must be exactly one of a known set of alternatives. Adding a state later becomes a compile-time reminder to update the code that interprets it.

## 📋 Prerequisites

- Kotlin 1.5 or newer and a Kotlin/JVM project or command-line compiler.
- Basic familiarity with classes, objects, and `when` expressions.

## 🛠️ Step 1: Define the State Variants

Create `InventoryState.kt`. The sealed class keeps its direct subclasses in the same package and module. `object` represents a state without additional data; `data class` carries values needed by a particular state.

```kotlin filename="InventoryState.kt" {8-13}
sealed class InventoryState {
    object Idle : InventoryState()
    object Loading : InventoryState()
    data class Ready(val itemCount: Int) : InventoryState()
    data class Failed(val reason: String) : InventoryState()
}

fun describe(state: InventoryState): String = when (state) {
    InventoryState.Idle -> "Waiting for inventory"
    InventoryState.Loading -> "Loading inventory"
    is InventoryState.Ready -> "Loaded ${state.itemCount} items"
    is InventoryState.Failed -> "Could not load inventory: ${state.reason}"
}

fun main() {
    val states = listOf(
        InventoryState.Idle,
        InventoryState.Loading,
        InventoryState.Ready(itemCount = 12),
        InventoryState.Failed(reason = "timeout"),
    )

    states.forEach { println(describe(it)) }
}
```

The `when` is an expression, so every branch produces a `String`. Because `InventoryState` is sealed and all subclasses are covered, no `else` branch is needed. The `Ready` and `Failed` branches use `is` because each is a class with data.

## ▶️ Step 2: Run the Example

In a Kotlin/JVM project, run `main` from your IDE. With `kotlinc` installed, you can also compile this single file into a runnable jar:

```bash
kotlinc InventoryState.kt -include-runtime -d inventory-state.jar
java -jar inventory-state.jar
```

Expected output:

```text
Waiting for inventory
Loading inventory
Loaded 12 items
Could not load inventory: timeout
```

The list includes each variant so you can verify the rendering path without a network or UI dependency. In an application, the data layer would create `Loading`, then either `Ready` or `Failed` after the request finishes.

## 🛠️ Step 3: Make State Changes Explicit

Use one state value instead of several independent flags. A screen that stores `loading`, `error`, and `items` separately must define which combinations are valid. With this hierarchy, `Ready` always carries its item count and `Failed` always carries a reason; `Loading` cannot accidentally also contain stale error text.

To see the compiler help, add a new variant such as `object Empty : InventoryState` and compile again. Kotlin reports the `when` as non-exhaustive until you decide how `Empty` should be described. That makes the state model and its consumers evolve together.

## 🧪 Step 4: Verify State Data

Add a small assertion before printing: `check(describe(InventoryState.Ready(12)) == "Loaded 12 items")`. Run the program again; it should complete without an exception. Change the expected count to `13` and the assertion should fail, confirming that the test checks the rendered result.

Keep state payloads small and safe to display. Do not put raw credentials, private server responses, or internal stack traces in a failure state that may reach the UI.

---

## 🏁 Conclusion

A sealed state type prevents contradictory combinations and makes `when` handling exhaustive. Before using it in production, define which layer owns transitions and map low-level failures to user-safe messages, then test every state and transition.
