---
title: 'Kotlin Null Safety and Data Class Fundamentals'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Learn Kotlin nullability, safe calls, Elvis returns, data classes, and collection transforms by turning a decoded API response into a validated profile.'
thumbnail: '/images/kotlin-null-safety-data-classes-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

An API response can omit a field, return `null`, or contain a value that is present but unusable. Kotlin makes those cases visible in types, so you can validate data before the rest of your application depends on it. This tutorial turns a small decoded response into a clean profile and tests the decisions along the way.

## 🌟 What You'll Build

The flow is `decoded response -> validation and normalization -> domain profile`. A JSON library or HTTP client normally creates the response object; this tutorial focuses on the Kotlin code after decoding, so it stays runnable without an extra dependency. The same rules apply whether the object came from a REST API, a database, or a Java library.

The sample response has an optional ID, name, email, and tag list. A profile requires a positive ID and a non-blank name. Email domain and tags are optional, so invalid or missing values become `null` or an empty list instead of causing a crash.

Assume a JSON decoder has read this payload and is about to create `ApiUserResponse`:

```json
{
  "id": 42,
  "name": " Mina ",
  "email": "MINA@example.com",
  "tags": [" Kotlin ", null, "backend", ""]
}
```

## 📋 Prerequisites

- A JDK and the Kotlin command-line compiler (`kotlinc`) available on your `PATH`.
- Basic familiarity with variables, functions, and lists. No JSON or HTTP library is required.
- The commands below create a small console test. If you use an IDE, create the same two files in a Kotlin/JVM project.

## 🛠️ Step 1: Model the API Response

Use nullable types only where the response can actually omit a value. `String?` means that the property can be a string or `null`; `String` cannot hold `null`. The outer `?` in `List<String?>?` describes two separate cases: the whole list may be absent, and an individual entry may also be `null`.

Start `UserProfile.kt` with the decoded API shape and the smaller object the rest of the app should consume:

```kotlin filename="UserProfile.kt"
data class ApiUserResponse(
    val id: Long?,
    val name: String?,
    val email: String?,
    val tags: List<String?>?,
)

data class UserProfile(
    val id: Long,
    val displayName: String,
    val emailDomain: String?,
    val tags: List<String>,
)
```

The response model mirrors what may arrive from outside. The profile is stricter: its ID and display name are non-null, while the email domain may be absent. Keeping these models separate prevents nullable transport details from spreading through UI and business code.

## 🛠️ Step 2: Validate Nullable Fields

Kotlin's [null-safety operators](https://kotlinlang.org/docs/null-safety.html) let you state what should happen when data is missing. A safe call (`?.`) continues only for a non-null value; the Elvis operator (`?:`) supplies a fallback or returns early. Add these functions below the data classes in `UserProfile.kt`:

```kotlin filename="UserProfile.kt"
private fun String?.toEmailDomain(): String? {
    val normalized = this?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    val separator = normalized.lastIndexOf('@')
    if (separator <= 0 || separator == normalized.lastIndex) return null

    return normalized.substring(separator + 1).lowercase()
}

fun ApiUserResponse.toProfileOrNull(): UserProfile? {
    val profileId = id?.takeIf { it > 0 } ?: return null
    val displayName = name?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    val normalizedTags = tags.orEmpty()
        .filterNotNull()
        .map { it.trim() }
        .filter { it.isNotEmpty() }
        .distinct()

    return UserProfile(
        id = profileId,
        displayName = displayName,
        emailDomain = email.toEmailDomain(),
        tags = normalizedTags,
    )
}
```

The ID and name are required, so the function returns `null` immediately if either fails validation. That keeps the happy path flat instead of nesting the rest of the function inside several `if` blocks. A malformed email is optional data here, so it becomes a missing domain without invalidating an otherwise usable profile.

Avoid using `!!` to silence a nullable type. It converts an assumption into a possible `NullPointerException`; validate with `?.`, `?:`, or an explicit condition instead. Reserve `!!` for a case where the value has already been proven non-null and the code structure cannot preserve that proof.

## 🛠️ Step 3: Transform Lists into an ID Lookup

Collections can carry nullable elements too. `orEmpty()` turns an absent tag list into an empty list, `filterNotNull()` removes null entries, and the remaining operations trim whitespace, drop blank strings, and remove duplicates while preserving their order.

Now add a collection transformation to `UserProfile.kt`:

```kotlin filename="UserProfile.kt"
fun parseProfiles(responses: List<ApiUserResponse>): Map<Long, UserProfile> =
    responses
        .mapNotNull { it.toProfileOrNull() }
        .associateBy { it.id }
```

`mapNotNull` keeps only responses that produced a profile. `associateBy` then builds a lookup keyed by the validated ID, so a lookup such as `profiles[42L]` is itself nullable: the requested ID might not exist. When IDs repeat, `associateBy` silently keeps the last profile; reject duplicates explicitly if replacing an earlier response is not acceptable. Kotlin's [collection operations](https://kotlinlang.org/docs/collection-operations.html) make these transformations explicit without mutating the input list.

Both models are `data class`es. Kotlin generates value-based `equals`, `hashCode`, `toString`, destructuring functions, and `copy` from primary-constructor properties, as described in the [data class documentation](https://kotlinlang.org/docs/data-classes.html). For example, `profile.copy(displayName = "Mina S.")` creates a changed profile while leaving the original profile intact. This is a shallow copy, so a mutable object held by a property would still be shared; the example uses read-only `List` values and does not mutate them.

## 🛠️ Step 4: Handle Java Values at the Boundary

When Kotlin calls a Java declaration without recognized nullability annotations, the compiler treats its type as a platform type. IDEs may display an unannotated Java `String` as `String!`; that notation describes uncertainty and is not a type you write in Kotlin source. A platform value can still be `null` at runtime, so passing it straight into code that expects a non-null `String` can fail.

Suppose a legacy Java class has an unannotated method like this:

```java filename="LegacyDirectory.java"
public class LegacyDirectory {
    public String findDisplayName(long id) {
        return id == 42 ? "Mina" : null;
    }
}
```

At the boundary, assign the platform value to an explicit nullable type, then validate it before use:

```kotlin filename="JavaInteropBoundary.kt"
fun cleanLegacyName(directory: LegacyDirectory, id: Long): String? {
    val javaName: String? = directory.findDisplayName(id)
    return javaName?.trim()?.takeIf { it.isNotEmpty() }
}
```

This small adapter also works for values passed from Java. When you own the Java API, add nullability annotations so Kotlin can see which values are nullable and which are guaranteed non-null. The [Java interop documentation](https://kotlinlang.org/docs/java-interop.html#null-safety-and-platform-types) explains platform types and recognized annotations in more detail.

## 🧪 Step 5: Test Missing and Malformed Values

These executable checks use Kotlin's standard `check` function, so they need no test framework. Create `UserProfileTest.kt` beside `UserProfile.kt`:

```kotlin filename="UserProfileTest.kt"
fun main() {
    val responses = listOf(
        ApiUserResponse(
            id = 42,
            name = " Mina ",
            email = "MINA@example.com",
            tags = listOf(" Kotlin ", null, "backend", "", "Kotlin"),
        ),
        ApiUserResponse(
            id = 43,
            name = "   ",
            email = null,
            tags = listOf("ignored"),
        ),
        ApiUserResponse(
            id = 44,
            name = "Ada",
            email = "not-an-email",
            tags = null,
        ),
        ApiUserResponse(
            id = null,
            name = "No ID",
            email = null,
            tags = emptyList(),
        ),
    )

    val profiles = parseProfiles(responses)
    val expected = UserProfile(
        id = 42,
        displayName = "Mina",
        emailDomain = "example.com",
        tags = listOf("Kotlin", "backend"),
    )

    check(profiles[42L] == expected) { "Valid response was not normalized" }
    check(profiles[43L] == null) { "Blank names must be rejected" }
    check(profiles[44L] == UserProfile(44, "Ada", null, emptyList())) {
        "Optional malformed fields should not reject the profile"
    }
    check(profiles[0L] == null) { "A missing ID must not become a profile" }

    val renamed = profiles.getValue(42L).copy(displayName = "Mina S.")
    check(renamed.displayName == "Mina S.")
    check(profiles.getValue(42L).displayName == "Mina") {
        "copy must leave the original profile unchanged"
    }

    println(profiles.getValue(42L))
    println("All checks passed.")
}
```

The checks cover a valid response, a missing required name, an invalid optional email, a missing ID, and collection cleanup. `copy` creates a changed data-class value; the last assertion verifies that the original value was not replaced.

## ▶️ Step 6: Compile and Run the Checks

From the directory containing both files, compile them into a self-contained JAR and run it. The [Kotlin command-line compiler guide](https://kotlinlang.org/docs/command-line.html) documents `-include-runtime` and the `-d` output option.

```bash
kotlinc UserProfile.kt UserProfileTest.kt -include-runtime -d kotlin-null-safety-tests.jar
java -jar kotlin-null-safety-tests.jar
```

The compiler command should exit successfully and produce the JAR. The run command should print:

```text
UserProfile(id=42, displayName=Mina, emailDomain=example.com, tags=[Kotlin, backend])
All checks passed.
```

If a check fails, the process exits with an `IllegalStateException` and identifies the failed condition. If compilation reports an unresolved reference, check that both Kotlin files are in the current directory and that the JDK and Kotlin compiler are installed.

---

## 🏁 Conclusion

Nullable DTOs let the API boundary describe imperfect data honestly, while a small conversion function keeps validated application data non-null where it matters. Safe calls, Elvis returns, data classes, and collection transforms are enough for this example without `!!` or a new dependency. Before using the pattern in production, connect it to your real JSON decoder, define which fields are required by the API contract, and add tests for that decoder's actual edge cases.
