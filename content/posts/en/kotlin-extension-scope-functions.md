---
title: 'Kotlin Extension Functions and Scope Functions: let, apply, also, and run'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Normalize nullable input with a Kotlin extension and use let, apply, also, and run according to their receiver and return-value behavior.'
thumbnail: '/images/kotlin-extension-scope-functions-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
---

Kotlin extension functions add a focused operation to an existing type without changing that type. Scope functions make a short operation on an object readable, but choosing among them is easier when you track what the lambda receives and what the function returns.

## 🌟 What You'll Build

We will normalize a nullable email string, create a profile, validate and configure it, then format a label. The example uses an extension function plus `let`, `apply`, `also`, and `run` for distinct roles.

Scope functions are standard-library helpers, not special syntax. Avoid chaining them just to shorten code; each call should make the data flow clearer.

## 📋 Prerequisites

- Kotlin 1.5 or newer and a Kotlin/JVM project or `kotlinc`.
- Basic familiarity with nullable types, functions, and data classes.

## 🛠️ Step 1: Add a Small Extension Function

Create `ProfileDemo.kt`. The extension keeps normalization next to the `String` operation without inheriting from or editing the `String` class.

```kotlin filename="ProfileDemo.kt"
data class Profile(var name: String = "", var email: String = "")

fun String.normalizedEmail(): String = trim().lowercase()

fun main() {
    val rawEmail: String? = " ADA@EXAMPLE.COM "

    val profile = rawEmail
        ?.let { email ->
            Profile(name = "Ada", email = email.normalizedEmail())
        }
        ?.apply {
            name = name.trim()
        }
        ?.also { configured ->
            require(configured.email.contains('@'))
            println("Created profile for ${configured.name}")
        }
        ?: error("Email is required")

    val label = profile.run {
        "$name <$email>"
    }
    println(label)
}
```

`normalizedEmail` is called on a `String`; it trims whitespace and normalizes the casing. The safe call before `let` means the lambda runs only when `rawEmail` is not `null`. The Elvis branch provides a clear failure for missing input.

## 🛠️ Step 2: Read the Scope Function Flow

`let` receives the value as a named argument and returns the lambda result, so it transforms the non-null email into a `Profile`. `apply` uses the profile as `this` and returns that same profile, which suits configuration. `also` exposes the profile as `configured`, performs a check and side effect, then returns the object unchanged.

These return rules make the chain possible. `require` throws `IllegalArgumentException` if the normalized value has no `@`; a real application should use its actual validation policy rather than treating this small check as complete email verification.

## ▶️ Step 3: Compile and Run the Example

Run `main` from your IDE, or compile the file with the Kotlin command-line compiler:

```bash
kotlinc ProfileDemo.kt -include-runtime -d profile-demo.jar
java -jar profile-demo.jar
```

Expected output:

```text
Created profile for Ada
Ada <ada@example.com>
```

`run` makes the profile the lambda receiver and returns the formatted string. In contrast to `apply`, it returns the lambda result, so it is useful here for computing `label`.

## 🧪 Step 4: Verify Null and Validation Paths

Change `rawEmail` to `null` and run again. The `let`, `apply`, and `also` blocks are skipped, then `error` reports `Email is required`. Restore the value and remove the `@` from the input; `require` rejects the normalized string.

The standard scope-function guide describes each function by receiver style and return value. Keep that pair in mind: use `apply` for configuring an object, `also` for an extra action that should return it, `let` for a transformation, and `run` when the result of a receiver-based block is what you need.

---

## 🏁 Conclusion

The extension gives normalization a reusable name, while the four scope functions express a nullable transformation, object setup, validation side effect, and final computation. Before production use, replace the demonstration email check with a documented validation policy and add tests for whitespace, casing, missing input, and invalid addresses.
