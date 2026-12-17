---
title: 'Run Parallel Operations with Java CompletableFuture'
publishedDate: '2026-11-19'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Compose independent Java tasks, combine their results, handle failures and timeouts, and shut down their executor in a runnable example.'
thumbnail: '/images/java-completablefuture-parallel-operations-thumbnail.webp'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

When a response needs data from independent operations, waiting for each operation before starting the next can waste time. `CompletableFuture` lets us start work separately and describe how to combine its results, while keeping dependent work in a chain.

## 🌟 What We'll Build

We'll assemble an in-memory order summary from independent price and stock lookups, then fetch a label that depends on the stock result. The complete program also checks a fallback and a timeout. The lookups are simulated, so this is a composition example, not a performance benchmark or a network client.

`supplyAsync` submits a value-producing task. `thenCombine` combines two successful results; `thenCompose` flattens an operation that itself returns a future. Neither makes dependent work independent. Actual overlap depends on available executor threads and the work being performed.

## 📋 Prerequisites

- JDK 17 or later, with `java` and `javac` on your `PATH`.
- Familiarity with Java methods, lambdas, exceptions, and basic concurrency. No build tool, external dependency, credentials, or service is needed.

## 🛠️ Step 1: Create the Program

In an empty working directory, create `ParallelOrder.java` with the complete source below. Values are fixed and trusted; prices are integer cents. The bounded queue and rejection policy make overload visible rather than silently accepting unlimited work.

```java filename="ParallelOrder.java"
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

public class ParallelOrder {
    record Summary(int priceCents, int stock, String label) {}

    static CompletableFuture<Summary> loadSummary(ExecutorService executor) {
        CompletableFuture<Integer> price = CompletableFuture.supplyAsync(() -> 1299, executor);
        CompletableFuture<Integer> stock = CompletableFuture.supplyAsync(() -> 3, executor);

        CompletableFuture<String> label = stock.thenCompose(count ->
            CompletableFuture.supplyAsync(() -> count > 0 ? "available" : "sold out", executor)
        );

        return price.thenCombine(stock, (cents, count) -> new Summary(cents, count, ""))
            .thenCombine(label, (partial, text) ->
                new Summary(partial.priceCents(), partial.stock(), text));
    }

    static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    public static void main(String[] args) throws InterruptedException {
        ExecutorService executor = new ThreadPoolExecutor(
            2, 2, 0L, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(16), new ThreadPoolExecutor.AbortPolicy());
        try {
            CompletableFuture<Summary> summary = loadSummary(executor);
            CompletableFuture<String> region = CompletableFuture.supplyAsync(() -> "EU", executor);
            CompletableFuture.allOf(summary, region).join();
            Summary result = summary.join();
            check(result.equals(new Summary(1299, 3, "available")), "Unexpected summary");
            check(region.join().equals("EU"), "Unexpected region");
            System.out.println("Summary: " + result + ", region=" + region.join());

            CompletableFuture<Integer> failed = CompletableFuture.supplyAsync(() -> {
                throw new IllegalStateException("lookup failed");
            }, executor);
            int fallback = failed.exceptionally(error -> 0).join();
            check(fallback == 0, "Fallback failed");
            System.out.println("Fallback stock: " + fallback);

            CompletableFuture<String> pending = new CompletableFuture<>();
            try {
                pending.orTimeout(100, TimeUnit.MILLISECONDS).join();
                throw new AssertionError("Expected timeout");
            } catch (CompletionException error) {
                check(error.getCause() instanceof TimeoutException, "Unexpected failure");
                System.out.println("Timeout observed");
            }
            System.out.println("All checks passed");
        } finally {
            executor.shutdown();
            try {
                if (!executor.awaitTermination(5, TimeUnit.SECONDS)) {
                    executor.shutdownNow();
                    if (!executor.awaitTermination(5, TimeUnit.SECONDS)) {
                        System.err.println("Executor did not terminate");
                    }
                }
            } catch (InterruptedException error) {
                executor.shutdownNow();
                Thread.currentThread().interrupt();
                throw error;
            }
        }
    }
}
```

The price and stock tasks are submitted before either result is awaited. The label starts only after stock succeeds. `allOf` waits for both the summary and region futures to finish; it returns no combined values, so the program reads each result after it completes. If either fails, `join()` throws instead of producing a partial summary. `join()` reports failures through `CompletionException` and blocks the calling thread; keep blocking at an application boundary, not inside a task that needs the same constrained executor.

## ▶️ Step 2: Compile and Verify

Run these commands in the directory containing the source:

```bash
javac --release 17 ParallelOrder.java
java ParallelOrder
```

The checks run without enabling JVM assertions. Expected output is:

```text
Summary: Summary[priceCents=1299, stock=3, label=available], region=EU
Fallback stock: 0
Timeout observed
All checks passed
```

The fallback deliberately converts a failed lookup to zero for demonstration. In a real inventory system, an unknown stock count is not necessarily zero: preserve the error or return an explicit unavailable status when that distinction matters. `exceptionally` sees exceptional completion, including cancellation; do not hide errors without logging or a deliberate recovery policy.

## 🧪 Step 3: Understand Timeouts and Resource Limits

> [!WARNING]
> The pending future never completes normally, so `orTimeout` completes that same future exceptionally after the deadline. A timeout or `cancel(true)` on a `CompletableFuture` does **not** guarantee that underlying work stops or that its thread is interrupted. Configure timeouts and cancellation on the actual HTTP client, database driver, or other operation as well; keep the executor alive until work has stopped. `allOf` waits for all inputs even when one fails and does not cancel siblings automatically.

The example owns its executor and shuts it down in `finally`, waits for completion, and requests interruption if needed. Interruption is cooperative: code and external clients must respond to it. A shared application executor should instead be shut down by its owner during application shutdown. Without an explicit executor, async methods generally use the common fork-join pool; non-async continuations may run on the completing thread or another caller. Use a suitable executor for blocking work, size its threads and queue against downstream capacity, and handle `RejectedExecutionException` at submission under load.

For real inputs, validate identifiers and impose request and concurrency limits. Keep credentials out of source and logs, use authenticated encrypted connections, and avoid exposing internal exception details to callers. Do not infer a speedup from this small in-memory sample; measure representative workloads and downstream limits before choosing a pool size.

Remove the demo files when finished:

```bash
rm -f ParallelOrder.java ParallelOrder*.class
```

---

## 🏁 Conclusion

`CompletableFuture` can combine independent tasks and chain dependent ones without serially waiting between submissions. This example uses in-memory values; integrating real services still requires operation-level timeouts, an explicit failure policy, capacity limits, and lifecycle management.

For API details, see Oracle's [CompletableFuture documentation](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/CompletableFuture.html) and [ExecutorService documentation](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/ExecutorService.html).
