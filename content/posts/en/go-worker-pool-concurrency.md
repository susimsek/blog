---
title: 'Build a Bounded Worker Pool in Go'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Limit concurrent work and queued jobs in Go with a worker pool that handles per-job errors, backpressure, cancellation, and shutdown.'
thumbnail: '/images/go-worker-pool-concurrency-thumbnail.webp'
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

Starting one goroutine per item can put more pressure on a downstream service than it can handle. A fixed worker pool puts a ceiling on active calls, while a bounded channel makes the producer wait when the queue fills. This example processes a finite batch and keeps each job's error alongside its result.

## 🌟 What You Will Build

The pool starts a fixed number of workers, queues at most a configured number of jobs, and collects results as they finish. A failed job does not cancel its siblings; caller cancellation stops submission and asks in-flight work to stop. Results include an input index because completion order is not guaranteed.

This is a batch API, not a durable job system: the input and accumulated results still occupy memory proportional to batch size. For a streaming service, consume results incrementally and apply a separate limit to incoming requests. See the [Go pipelines article](https://go.dev/blog/pipelines) for channel ownership and cancellation patterns.

## 📋 Prerequisites

- Go 1.20 or later, a terminal, and familiarity with functions, slices, and errors. The example is tested with Go 1.27.3.
- No external dependencies or services; the Go standard library is enough.
- The race detector requires a supported platform and C toolchain; see the [race detector requirements](https://go.dev/doc/articles/race_detector).

Create an empty directory and initialize the module:

```bash
mkdir worker-pool-demo
cd worker-pool-demo
go mod init example.com/worker-pool-demo
```

## 🛠️ Step 1: Implement the Pool

Create `main.go` with the complete program below. `Run` accepts a context, a finite input slice, the worker and queue limits, and a function to execute. The example function simulates work with a cancellable timer and rejects negative inputs.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sort"
	"sync"
	"time"
)

type job struct {
	index int
	value int
}

type Result struct {
	Index int
	Input int
	Value int
	Err   error
}

func Run(ctx context.Context, inputs []int, workers, queueSize int, work func(context.Context, int) (int, error)) ([]Result, error) {
	if workers < 1 || queueSize < 0 || work == nil {
		return nil, errors.New("workers must be positive, queue size nonnegative, and work non-nil")
	}
	jobs := make(chan job, queueSize)
	results := make(chan Result)
	var group sync.WaitGroup

	group.Add(workers + 1)
	go func() {
		defer group.Done()
		defer close(jobs)
		for index, value := range inputs {
			select {
			case <-ctx.Done():
				return
			case jobs <- job{index: index, value: value}:
			}
		}
	}()

	for i := 0; i < workers; i++ {
		go func() {
			defer group.Done()
			for {
				select {
				case <-ctx.Done():
					return
				case item, ok := <-jobs:
					if !ok {
						return
					}
					value, err := work(ctx, item.value)
					select {
					case results <- Result{Index: item.index, Input: item.value, Value: value, Err: err}:
					case <-ctx.Done():
						return
					}
				}
			}
		}()
	}

	go func() {
		group.Wait()
		close(results)
	}()

	collected := make([]Result, 0, len(inputs))
	for result := range results {
		collected = append(collected, result)
	}
	return collected, ctx.Err()
}

func double(ctx context.Context, value int) (int, error) {
	if value < 0 || value > int(^uint(0)>>1)/2 {
		return 0, fmt.Errorf("input outside safe range: %d", value)
	}
	timer := time.NewTimer(20 * time.Millisecond)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return 0, ctx.Err()
	case <-timer.C:
		return value * 2, nil
	}
}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	results, err := Run(ctx, []int{1, -1, 3, 4}, 2, 2, double)
	if err != nil {
		log.Fatal(err)
	}
	sort.Slice(results, func(i, j int) bool { return results[i].Index < results[j].Index })
	for _, result := range results {
		if result.Err != nil {
			fmt.Printf("%d: error: %v\n", result.Input, result.Err)
			continue
		}
		fmt.Printf("%d: %d\n", result.Input, result.Value)
	}
}
```

The producer alone closes `jobs`; the coordinator closes `results` after the producer and every worker have returned. The collector drains `results` until it closes, including after cancellation. A queue size of zero makes `jobs` unbuffered. Otherwise, once the buffer is full, the producer waits for a worker or cancellation: this is backpressure. At most `workers` calls to `work` run simultaneously, and at most `queueSize` jobs wait in the channel; input, results, and any allocations inside `work` are not included in those limits.

`Run` returns job errors in `Result.Err`, not as its own error. Invalid configuration returns an error immediately. On cancellation it returns `ctx.Err()` plus whatever results reached the collector; queued jobs and even completed results may be absent. A `select` does not prioritize cancellation when multiple cases are ready, so work can briefly start after cancellation. Cancellation is cooperative: `work` must honor the context and return, or `Run` can wait indefinitely. For real HTTP or database calls, use their context-aware APIs and close response bodies or other resources as appropriate. Do not put secrets in job logs.

## ▶️ Step 2: Run the Batch

From the module directory, run:

```bash
go run .
```

The program sorts only for display; the pool itself returns completion order. Expected output:

```text
1: 2
-1: error: input outside safe range: -1
3: 6
4: 8
```

One invalid input does not prevent the remaining jobs from completing. A deadline or external cancellation instead returns a pool-level error; callers that need partial results should inspect them before handling that error. The demo uses `log.Fatal` because it does not use partial results.

## 🧪 Step 3: Test Bounds and Cancellation

Create `main_test.go` in the same directory. The blocking work function lets the test observe how many workers enter concurrently without relying on sleep-based timing.

```go filename="main_test.go"
package main

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestResultsAndJobErrors(t *testing.T) {
	results, err := Run(context.Background(), []int{2, -1, 3}, 2, 1, double)
	if err != nil || len(results) != 3 {
		t.Fatalf("results=%v, err=%v", results, err)
	}
	byIndex := make(map[int]Result)
	for _, result := range results {
		byIndex[result.Index] = result
	}
	if len(byIndex) != 3 || byIndex[0].Value != 4 || byIndex[1].Err == nil || byIndex[2].Value != 6 {
		t.Fatalf("unexpected results: %+v", byIndex)
	}
}

func TestWorkerLimit(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	started := make(chan struct{}, 4)
	release := make(chan struct{})
	var active, maximum atomic.Int32
	work := func(ctx context.Context, value int) (int, error) {
		n := active.Add(1)
		defer active.Add(-1)
		for old := maximum.Load(); n > old; old = maximum.Load() {
			if maximum.CompareAndSwap(old, n) {
				break
			}
		}
		started <- struct{}{}
		select {
		case <-release:
			return value, nil
		case <-ctx.Done():
			return 0, ctx.Err()
		}
	}
	done := make(chan error, 1)
	go func() {
		_, err := Run(ctx, []int{1, 2, 3, 4}, 2, 1, work)
		done <- err
	}()
	for i := 0; i < 2; i++ {
		select {
		case <-started:
		case <-ctx.Done():
			t.Fatal("workers did not start")
		}
	}
	close(release)
	if err := <-done; err != nil || maximum.Load() != 2 {
		t.Fatalf("err=%v, maximum=%d", err, maximum.Load())
	}
}

func TestCancellationAndValidation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	started := make(chan struct{})
	done := make(chan error, 1)
	var once sync.Once
	go func() {
		_, err := Run(ctx, []int{1, 2, 3}, 1, 0, func(ctx context.Context, _ int) (int, error) {
			once.Do(func() { close(started) })
			<-ctx.Done()
			return 0, ctx.Err()
		})
		done <- err
	}()
	<-started
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("expected cancellation, got %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("pool did not stop")
	}
	if _, err := Run(context.Background(), nil, 0, 0, double); err == nil {
		t.Fatal("expected invalid configuration error")
	}
	results, err := Run(context.Background(), nil, 1, 0, double)
	if err != nil || len(results) != 0 {
		t.Fatalf("empty batch: results=%v, err=%v", results, err)
	}
}
```

Run the tests and the race detector:

```bash
go test ./...
go test -race ./...
```

Both commands should report `ok`. The tests check successful and failed jobs, the active-worker ceiling, cancellation, invalid configuration, and an empty batch. The race detector only detects races exercised during a run; it is not a proof that all schedules are safe. See the [`sync.WaitGroup` documentation](https://pkg.go.dev/sync#WaitGroup) and [`context` documentation](https://pkg.go.dev/context) for their contracts.

## 🛠️ Step 4: Choose Operational Limits

Choose worker and queue limits from the downstream system's capacity and measured latency, not from a universal formula. A larger queue absorbs short bursts but increases wait time and retained memory; a worker limit bounds concurrency, not requests per second. For rate quotas, add a separate rate limiter. Bound batch size too, and record queue wait, execution latency, errors, and cancellations without logging sensitive payloads. This in-memory pool does not retry, persist, recover worker panics, or guarantee exactly-once execution; define those policies before adapting it to critical work.

When finished, remove the demo directory if it is no longer needed. No external resources were created.

---

## 🏁 Conclusion

You built a bounded batch worker pool with explicit channel ownership, per-job errors, and cooperative cancellation. For unbounded streams, redesign the API to stream results and bound admission as well as the internal queue.
