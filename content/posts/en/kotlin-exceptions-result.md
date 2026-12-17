---
title: 'Exception Handling and Result in Kotlin'
publishedDate: '2026-11-16'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Handle file and validation failures in Kotlin with targeted exceptions and Result, then verify success, error propagation, and resource cleanup.'
thumbnail: '/images/kotlin-exceptions-result-thumbnail.webp'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
---

A failed file read and an invalid value need different handling, even when both prevent a calculation. Kotlin lets you throw and catch exceptions directly, or carry a successful value or failure in `Result<T>`. This tutorial builds a small JVM program that reads a percentage from a file and checks both paths.

## 🌟 What You'll Build

The program reads the first line of a UTF-8 file, accepts an integer from 0 through 100, and returns it as `Result<Int>`. A caller formats the success or selects a message for a known failure. The executable also creates temporary fixtures and verifies a valid value, invalid input, an out-of-range value, an empty file, and a missing file.

`Result` carries a `Throwable`, not a typed list of possible errors. If callers must exhaustively handle domain failures, use a sealed result type instead. Kotlin exceptions are unchecked; callers are not forced by the compiler to catch them. See the [exception documentation](https://kotlinlang.org/docs/exceptions.html).

## 📋 Prerequisites

- JDK 11 or newer and the Kotlin command-line compiler, `kotlinc`, on `PATH`. The example was tested with Kotlin 2.2.20 and JDK 25.
- A terminal and basic familiarity with Kotlin functions. The example uses Kotlin's standard library and JDK APIs only; no Gradle project or external dependencies are needed.
- Run the commands in a disposable working directory. The program creates and removes its own temporary files.

## 🛠️ Step 1: Read and Validate a File

Create `Percentage.kt` with the complete program below. `use` closes the reader after the block, including when reading fails. `require` throws `IllegalArgumentException` when its condition is false. The `try` expression catches the two expected categories and converts them into failures; other exceptions are not silently converted.

```kotlin filename="Percentage.kt"
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path

fun readPercentage(path: Path): Result<Int> = try {
    val line = Files.newBufferedReader(path, StandardCharsets.UTF_8).use { reader ->
        reader.readLine()
    }
    val value = line?.trim()?.toIntOrNull()
    require(value != null && value in 0..100) {
        "Expected an integer between 0 and 100 on the first line"
    }
    Result.success(value)
} catch (error: IOException) {
    Result.failure(error)
} catch (error: IllegalArgumentException) {
    Result.failure(error)
}

fun message(result: Result<Int>): String = result
    .map { "Percentage: $it%" }
    .fold(
        onSuccess = { it },
        onFailure = { error ->
            when (error) {
                is IOException -> "Could not read the file"
                is IllegalArgumentException -> "Invalid percentage"
                else -> throw error
            }
        },
    )

fun main() {
    val directory = Files.createTempDirectory("percentage-demo-")
    val input = directory.resolve("percentage.txt")
    val missing = directory.resolve("missing.txt")
    try {
        Files.writeString(input, " 42 \n", StandardCharsets.UTF_8)
        val success = readPercentage(input)
        check(success.getOrThrow() == 42)
        check(message(success) == "Percentage: 42%")

        for (content in listOf("abc", "101", "")) {
            Files.writeString(input, content, StandardCharsets.UTF_8)
            val invalid = readPercentage(input)
            check(invalid.exceptionOrNull() is IllegalArgumentException)
            check(message(invalid) == "Invalid percentage")
        }

        val unreadable = readPercentage(missing)
        check(unreadable.exceptionOrNull() is IOException)
        check(message(unreadable) == "Could not read the file")
        println(message(success))
        println("All checks passed")
    } finally {
        Files.deleteIfExists(input)
        Files.deleteIfExists(directory)
    }
}
```

The reader is closed by [`use`](https://kotlinlang.org/api/core/kotlin-stdlib/kotlin.io/use.html); the outer `finally` removes the fixture and directory on ordinary completion or an exception. A forced termination can still leave temporary files behind. Only the first line is considered, so additional lines are ignored. For untrusted files, impose an input-size limit before accepting arbitrary lines, and enforce an appropriate trusted directory and access policy rather than accepting unrestricted paths.

## 🛠️ Step 2: Choose the Error Boundary

The `try` block either produces `Result.success(value)` or one of the `Result.failure(error)` values. `toIntOrNull()` avoids throwing for malformed or overflowing numbers; `require` makes missing, malformed, and out-of-range values the same validation failure. `IOException` remains distinguishable, and the original exception remains available through `exceptionOrNull()` or `getOrThrow()`.

`map` transforms a success and passes an existing failure through unchanged. If its transformation throws, that exception escapes; `mapCatching` instead captures a thrown `Throwable` as a failure. `fold` selects the success or failure branch and returns the branch's value; exceptions thrown by those branches propagate. The sample's final `else` rethrows unexpected failures rather than pretending they are bad input. See the [`Result` API](https://kotlinlang.org/api/core/kotlin-stdlib/kotlin/-result/).

> [!WARNING]
> `runCatching { ... }` is convenient at a deliberate boundary, but it catches every `Throwable`, including serious JVM errors and coroutine cancellation. Do not wrap arbitrary suspending work with it without preserving cancellation: catch `CancellationException` and rethrow it before handling expected exceptions. In coroutines, cancellation is control flow, not an ordinary business failure; see [cancellation and timeouts](https://kotlinlang.org/docs/cancellation-and-timeouts.html). This synchronous example catches only the expected exceptions instead.

For ordinary user input, a nullable return or a sealed domain error may communicate the contract better than exceptions. Use `getOrThrow()` when the caller intentionally wants to propagate a failure; use `getOrNull()` only when discarding the failure reason is acceptable. Avoid logging raw file contents, paths, credentials, or exception details to users. Record diagnostic details only in access-controlled logs with suitable redaction.

## 🧪 Step 3: Compile and Verify

From the directory containing `Percentage.kt`, compile and run the executable JAR:

```bash
kotlinc Percentage.kt -include-runtime -d percentage.jar
java -jar percentage.jar
```

Expected output:

```text
Percentage: 42%
All checks passed
```

Each `check` throws if an assertion fails, so the second line appears only after all cases pass. The example requires a JDK with `Files.writeString` support (Java 11 or newer). Delete the two files created in your working directory when finished:

```bash
rm Percentage.kt percentage.jar
```

---

## 🏁 Conclusion

You built and exercised a file-reading boundary that distinguishes input validation from I/O failure, closes its reader, and exposes failures as `Result`. For a real service, define its error contract and input limits explicitly, and preserve cancellation when adding coroutine-based work.
