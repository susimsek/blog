---
title: 'Go Concurrency with Goroutines and Channels'
publishedDate: '2026-07-15'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a bounded Go worker pool with goroutines and channels, propagate deadlines with context, and test result ordering, failures, and cancellation.'
thumbnail: '/images/go-concurrency-goroutines-channels-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'concurrency'
    name: 'Concurrency'
    color: 'purple'
  - id: 'async-tasks'
    name: 'Async Tasks'
    color: 'blue'
---

Concurrent Go code is easy to start and surprisingly easy to leave blocked. This tutorial builds a small worker pool that limits parallel work, returns results in input order, stops when its caller is canceled, and reports the first work error without abandoning goroutines.

## 🌟 What You Will Build

The example processes a list of integers with a fixed number of goroutines. An unbuffered jobs channel applies backpressure, a results channel carries completed work to one collector, and a context lets the caller stop the pipeline. The pattern transfers to bounded API calls, file processing, and other independent tasks; it does not replace synchronization when goroutines truly share mutable state. See [Effective Go's concurrency guidance](https://go.dev/doc/effective_go#concurrency) for the broader channel and goroutine model.

```mermaid
flowchart LR
  accTitle: Concurrent worker pipeline
  accDescr: A producer sends jobs to workers, which send results to a collector. Context cancellation can stop the producer and workers.
  P[Producer] -->|jobs| W[Workers]
  W -->|results| C[Collector]
  X[Context] -. cancellation .-> P
  X -. cancellation .-> W
```

## 📋 Prerequisites

- A working Go installation and a directory initialized as a Go module.
- Familiarity with functions, slices, errors, and importing standard-library packages.
- The example uses only the standard library and does not require a particular recent Go language feature.

## 🛠️ Step 1: Define Cancellable Work

A goroutine runs independently until its function returns. A `context.Context` does not forcibly terminate it: the work must check `Done` or call an operation that honors the context. The standard [`context` package](https://pkg.go.dev/context) is designed to carry cancellation and deadlines across API boundaries; pass a context explicitly as the first parameter instead of storing it in a long-lived struct.

Here, `transform` stands in for an operation that can take time. Its short, input-dependent timer makes completion order differ from input order while keeping the wait interruptible. A real HTTP request should use `http.NewRequestWithContext`, and a database or other client should receive the same context through its own API.

```go
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"
)

func transform(ctx context.Context, value int) (int, error) {
	select {
	case <-ctx.Done():
		return 0, ctx.Err()
	default:
	}

	if value < 0 {
		return 0, fmt.Errorf("value must not be negative: %d", value)
	}
	maxInt := int(^uint(0) >> 1)
	if value != 0 && value > maxInt/value {
		return 0, fmt.Errorf("square overflows int: %d", value)
	}

	timer := time.NewTimer(time.Duration(4-value%4) * 10 * time.Millisecond)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return 0, ctx.Err()
	case <-timer.C:
		return value * value, nil
	}
}
```

The early context check avoids beginning known-canceled work. The second `select` is still necessary because cancellation can arrive while the operation is waiting. Checking a context is cooperative, not atomic with starting work: when multiple `select` cases are ready, Go may choose any ready case.

## 🛠️ Step 2: Build a Bounded Worker Pool

Add the following types and `Map` function to the same file as `transform`. Workers receive indexed jobs and send results to a single collector. The collector alone writes the output slice, so workers do not race while updating shared result state.

```go
type job struct {
	index int
	value int
}

type result struct {
	index int
	value int
	err   error
}

func Map(ctx context.Context, inputs []int, workers int) ([]int, error) {
	if workers < 1 {
		return nil, errors.New("workers must be greater than zero")
	}
	if len(inputs) == 0 {
		return []int{}, nil
	}
	if workers > len(inputs) {
		workers = len(inputs)
	}

	workCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	jobs := make(chan job)
	results := make(chan result)
	var group sync.WaitGroup

	group.Add(workers + 1)
	for i := 0; i < workers; i++ {
		go func() {
			defer group.Done()
			for {
				select {
				case <-workCtx.Done():
					return
				case item, ok := <-jobs:
					if !ok {
						return
					}

					value, err := transform(workCtx, item.value)
					completed := result{index: item.index, value: value, err: err}
					select {
					case results <- completed:
					case <-workCtx.Done():
						return
					}
					if err != nil {
						return
					}
				}
			}
		}()
	}

	go func() {
		defer group.Done()
		defer close(jobs)
		for index, value := range inputs {
			select {
			case <-workCtx.Done():
				return
			case jobs <- job{index: index, value: value}:
			}
		}
	}()

	go func() {
		group.Wait()
		close(results)
	}()

	output := make([]int, len(inputs))
	var firstErr error
	for completed := range results {
		if completed.err != nil {
			if firstErr == nil {
				firstErr = completed.err
				cancel()
			}
			continue
		}
		output[completed.index] = completed.value
	}

	if firstErr != nil {
		return nil, firstErr
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return output, nil
}
```

The number of active workers never exceeds `workers`; it is reduced when there are fewer inputs. Because both channels are unbuffered, producers and workers advance only as their receivers are ready. This gives the pipeline natural backpressure rather than letting a queue grow without bound. The transform also rejects negative values and squares that cannot fit in the platform's `int` type.

Channel ownership is deliberate: the producer is the only sender to `jobs`, so it closes `jobs`; the waiter closes `results` only after every worker exits. A receiver should not close a channel just to signal completion, and multiple senders should not race to close one. The caller drains `results` through closure even after cancellation or an error, allowing every worker to return before `Map` finishes.

## 🛠️ Step 3: Run It with a Deadline

Put this `main` function in the same file to try the pool. `WithTimeout` returns both a derived context and a cancellation function; call the latter even when the work finishes early so associated resources can be released.

```go
func main() {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	values, err := Map(ctx, []int{2, 4, 6, 8}, 3)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(values) // [4 16 36 64]
}
```

An HTTP handler should derive its deadline from `r.Context()` rather than `context.Background()`, so client disconnects and upstream cancellation can reach the workers:

```go
ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
defer cancel()

values, err := Map(ctx, inputs, 4)
```

`Map` returns no partial slice: it returns the first work error it observes, or the caller's cancellation/deadline error when the context ends. Cancellation cannot undo side effects that already completed. If each task writes to an external system, make that operation idempotent or define how partial completion is reconciled.

## 🛠️ Step 4: Test Ordering and Cancellation

Check behavior rather than goroutine scheduling. The first test verifies that indexed results preserve input order even though workers finish independently; the second checks that a work error is returned without partial results; the third confirms that a deadline interrupts the pool and is returned to the caller.

```go
package main

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"
)

func TestMapPreservesInputOrder(t *testing.T) {
	got, err := Map(context.Background(), []int{1, 3, 2}, 2)
	if err != nil {
		t.Fatal(err)
	}
	want := []int{1, 9, 4}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Map() = %v, want %v", got, want)
	}
}

func TestMapStopsAfterWorkError(t *testing.T) {
	got, err := Map(context.Background(), []int{1, -1, 3, 4}, 2)
	if err == nil {
		t.Fatal("Map() error = nil, want validation error")
	}
	if got != nil {
		t.Fatalf("Map() results = %v, want nil after an error", got)
	}
}

func TestMapStopsAtDeadline(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Millisecond)
	defer cancel()

	_, err := Map(ctx, []int{1, 2, 3, 4}, 2)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Map() error = %v, want context deadline exceeded", err)
	}
}
```

Run the package tests and race detector:

```bash
go test ./...
go test -race ./...
```

The error test should return a non-nil error and no partial slice, the deadline test should finish with `context.DeadlineExceeded`, and the success test should return `[1 9 4]`. The race detector checks only the code paths exercised by tests; it complements, rather than replaces, a review of shared-state ownership. For common blocking bugs, inspect every channel send and receive: each blocking path needs a receiver, a close, or a cancellation case that can unblock it.

---

## 🏁 Conclusion

This worker pool uses goroutines for bounded parallel work, channels for job/result ownership and backpressure, and `context` for cooperative shutdown. Before using the pattern in production, add tests for the real operation's cancellation behavior and measure an appropriate worker limit against downstream capacity.
