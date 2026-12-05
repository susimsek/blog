---
title: 'Kotlin Coroutines and Flow: Structured Concurrency from the Ground Up'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Build a Kotlin/JVM temperature dashboard with suspend functions, structured concurrency, and cold Flow, then validate its output and cancellation behavior.'
thumbnail: '/images/kotlin-coroutines-flow-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
  - id: 'reactive-programming'
    name: 'Reactive Programming'
    color: 'blue'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

Concurrent code is useful when a screen needs several results or a source produces updates over time. It also needs clear ownership: callers should know when work starts, what waits for it, and how it stops. This tutorial builds a small temperature dashboard to make those rules concrete.

## 🌟 What You'll Build

The finished Kotlin/JVM program loads two room readings concurrently, checks the result, and then collects a stream of later readings. A coroutine scope owns the concurrent requests, so they cannot outlive the operation that started them. A cold `Flow` delays its work until collection and stops upstream when the collector takes only the values it needs.

We will use deterministic delays and values instead of a real sensor or network service. That keeps the sample runnable while still showing where suspending I/O belongs. The central distinction is simple: a coroutine is a unit of work with a lifecycle; a flow describes a sequence of values that runs in a collecting coroutine.

## 📋 Prerequisites

- JDK 17 or newer and a Kotlin/JVM Gradle project with its Gradle wrapper available.
- Basic Kotlin familiarity: functions, data classes, lists, and lambdas.
- The examples use Kotlin Gradle plugin `2.2.20` and `kotlinx-coroutines-core` `1.11.0`. The coroutines version and dependency coordinate follow the [official kotlinx.coroutines project setup](https://github.com/Kotlin/kotlinx.coroutines#using-in-your-projects); use the wrapper generated for your project rather than assuming a system Gradle version.

## 🛠️ Step 1: Add the Coroutines Dependency

The core artifact contains the coroutine builders used here and the `Flow` APIs. Put this configuration in the project-root `build.gradle.kts`. The application plugin gives the wrapper a `run` task, and `MainKt` is the JVM entry point for the top-level `main` function in `Main.kt`.

```kotlin filename="build.gradle.kts"
plugins {
    kotlin("jvm") version "2.2.20"
    application
}

repositories {
    mavenCentral()
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
}

kotlin {
    jvmToolchain(17)
}

application {
    mainClass.set("MainKt")
}
```

Place the Kotlin source files from the next steps under `src/main/kotlin/`. Gradle resolves the dependency when you run the project; no extra Flow artifact is needed for this example. If you already have a Kotlin/JVM project, keep its existing plugin and toolchain settings if they are compatible, and add only the coroutines dependency.

## 🛠️ Step 2: Write a Suspending Operation

A `suspend` function can pause without blocking its thread while it waits for an operation. It does not create a coroutine by itself: a coroutine builder or another suspending function must call it. `delay` is a convenient stand-in for remote I/O here; unlike `Thread.sleep`, it suspends cooperatively. See the [Kotlin coroutine basics guide](https://kotlinlang.org/docs/coroutines-basics.html) for the language and builder model.

Create `Sensors.kt`. The fixed values make validation repeatable, and the explicit unknown-room branch avoids silently returning a plausible but incorrect reading.

```kotlin filename="Sensors.kt"
import kotlinx.coroutines.delay

data class Reading(val room: String, val celsius: Double)

suspend fun readTemperature(room: String): Reading {
    delay(80)
    val celsius = when (room) {
        "kitchen" -> 21.5
        "office" -> 20.0
        else -> error("Unknown room: $room")
    }
    return Reading(room, celsius)
}
```

For a first call, use `runBlocking` only at the command-line boundary. It starts a coroutine and blocks the main thread until that coroutine and its children finish. Application code should normally enter through a lifecycle-owned scope or an existing suspending call, rather than nesting `runBlocking` inside request or UI code.

```kotlin filename="Main.kt"
import kotlinx.coroutines.runBlocking

fun main() = runBlocking {
    val reading = readTemperature("kitchen")
    println("Single reading: $reading")
}
```

## 🛠️ Step 3: Keep Concurrent Work in One Scope

Two independent requests can run concurrently, but their lifetimes should remain tied to one parent operation. `coroutineScope` waits for its children and propagates cancellation; if a child fails, its siblings are cancelled as well. The `async` builder returns a `Deferred`, and `await()` retrieves its result. This is structured concurrency, not detached background work.

Add `Dashboard.kt`. Both reads start before either result is awaited. The result list keeps a stable kitchen-then-office order even if the second operation happens to finish first.

```kotlin filename="Dashboard.kt"
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

suspend fun loadDashboard(): List<Reading> = coroutineScope {
    val kitchen = async { readTemperature("kitchen") }
    val office = async { readTemperature("office") }
    listOf(kitchen.await(), office.await())
}
```

Prefer the narrowest useful scope. Do not replace `coroutineScope` with `GlobalScope`: detached work loses the caller's cancellation and completion boundary. Also avoid launching two coroutines for operations that depend on each other's results; keep those sequential so the dependency stays visible.

## 🛠️ Step 4: Model Updates as a Cold Flow

A `Flow` is a description of asynchronous values, not a background queue that begins when constructed. The `flow` builder runs its block for each collection, and `emit` sends one value downstream. The [official Flow guide](https://kotlinlang.org/docs/flow.html) covers this cold-stream model, operators, and cancellation.

Create `TemperatureFlow.kt`. The `finally` block makes the upstream lifecycle observable. When a downstream operator stops collection early, the flow is cancelled and still runs this cleanup.

```kotlin filename="TemperatureFlow.kt"
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

fun temperatureUpdates(room: String): Flow<Reading> = flow {
    try {
        for (celsius in listOf(20.0, 20.5, 21.0, 21.5)) {
            delay(100)
            println("source: $room=$celsius")
            emit(Reading(room, celsius))
        }
    } finally {
        println("source closed")
    }
}
```

The producer is sequential: it does not need an extra coroutine for each `emit`. Operators such as `filter` transform values without changing the ownership rule. A collector can also be cancelled by its parent scope; cancellation travels upstream so a cooperative producer can stop and release resources. Keep `finally` for cleanup, and do not swallow cancellation by catching every `Throwable` and continuing.

## 🧪 Step 5: Collect, Validate, and Observe Cancellation

Replace the earlier `Main.kt` with the complete version below. It checks both concurrent results, creates a flow without collecting it yet, filters out readings below `20.5`, and uses `take(2)` to stop after two matching values. `take` completes the collection after its limit, which cancels upstream; this is why the source's cleanup message appears before the final check.

```kotlin filename="Main.kt"
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.runBlocking

fun main() = runBlocking {
    val dashboard = loadDashboard()
    val expected = listOf(
        Reading("kitchen", 21.5),
        Reading("office", 20.0),
    )
    check(dashboard == expected) { "Dashboard readings did not match" }
    println("Dashboard validated: $dashboard")

    val updates = temperatureUpdates("kitchen")
    println("Flow created; collection has not started")
    updates
        .filter { it.celsius >= 20.5 }
        .take(2)
        .collect { reading ->
            println("collector: ${reading.room}=${reading.celsius} C")
        }

    println("All checks passed.")
}
```

Run the project from its root. The readings and ordering are deterministic; no wall-clock timing is asserted, because scheduler and machine speed do not belong in a correctness check.

```bash
./gradlew run
```

The output should be:

```text
Dashboard validated: [Reading(room=kitchen, celsius=21.5), Reading(room=office, celsius=20.0)]
Flow created; collection has not started
source: kitchen=20.0
source: kitchen=20.5
collector: kitchen=20.5 C
source: kitchen=21.0
collector: kitchen=21.0 C
source closed
All checks passed.
```

The first source line appears only after `collect` begins. The `20.0` reading is emitted upstream but removed by `filter`; the next two pass through, and `take(2)` ends collection before `21.5`. If the dashboard check fails, verify the room mapping and that both `Dashboard.kt` and `Sensors.kt` are in the same source set. If compilation reports unresolved coroutine references, confirm Gradle downloaded the declared dependency and refresh the Gradle project.

---

## 🏁 Conclusion

The dashboard keeps request work inside `coroutineScope`, exposes independent results through `async`/`await`, and represents updates as a cold `Flow` whose collector controls execution and cancellation. Replace the deterministic producer with your real repository or sensor API next, then add tests for failure, cancellation, and empty streams before connecting collection to a long-lived application lifecycle.
