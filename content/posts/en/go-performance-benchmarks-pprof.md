---
title: 'Go Performance: Benchmarks, pprof, and Profiling'
publishedDate: '2026-11-26'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Measure Go code with repeatable benchmarks, inspect CPU and memory profiles, and expose pprof only through a controlled endpoint.'
thumbnail: '/images/go-performance-benchmarks-pprof-thumbnail.webp'
readingTime: '11 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'performance'
    name: 'Performance'
    color: 'purple'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

Performance work starts with a question, not a rewrite: which operation is slow, and under what workload? Go's benchmark and profiling tools let you measure a focused function, then inspect where CPU time and memory are going. This tutorial uses a small string-joining example and follows it from correctness tests to profiles you can use to guide a change.

## 🌟 What you'll learn

You will write a benchmark that keeps its result observable, compare repeated runs, and generate CPU and memory profiles from both tests and a running HTTP service. The goal is to collect evidence before optimizing and to check that a faster implementation still produces the same result. A microbenchmark is useful for isolating a function; it does not predict end-to-end service latency by itself.

## 📋 Prerequisites

- Go installed and a module with a package you can test.
- Familiarity with basic Go tests and functions.
- Go 1.24 or newer for the `testing.B.Loop` benchmark API used below. For older toolchains, the same benchmark can use a conventional `for i := 0; i < b.N; i++` loop.
- A representative input and a specific performance question, such as whether repeated key formatting allocates more than necessary.

## 🛠️ Step 1: Define behavior and benchmark alternatives

First make the behavior explicit. The two functions below produce the same slash-separated key: one uses the standard library, while the other writes each part through a `strings.Builder`. The builder is a candidate to measure, not an assumed optimization; `strings.Join` is already optimized and may be simpler or faster for your workload.

```go filename="key.go"
package key

import "strings"

func joinKey(parts []string) string {
	return strings.Join(parts, "/")
}

func joinKeyBuilder(parts []string) string {
	if len(parts) == 0 {
		return ""
	}

	var builder strings.Builder
	for i, part := range parts {
		if i > 0 {
			builder.WriteByte('/')
		}
		builder.WriteString(part)
	}
	return builder.String()
}
```

Test empty input, a single component, and a multi-component value before comparing speed. Keeping correctness checks separate prevents a benchmark from rewarding an implementation that silently changes the output.

```go filename="key_test.go"
package key

import "testing"

func TestJoinKey(t *testing.T) {
	tests := []struct {
		name  string
		parts []string
		want  string
	}{
		{name: "empty", parts: []string{}, want: ""},
		{name: "one part", parts: []string{"orders"}, want: "orders"},
		{name: "multiple parts", parts: []string{"tenant-42", "orders", "2026"}, want: "tenant-42/orders/2026"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := joinKey(tt.parts); got != tt.want {
				t.Errorf("joinKey() = %q, want %q", got, tt.want)
			}
			if got := joinKeyBuilder(tt.parts); got != tt.want {
				t.Errorf("joinKeyBuilder() = %q, want %q", got, tt.want)
			}
		})
	}
}
```

## 🛠️ Step 2: Measure time and allocations

Put benchmarks in a `_test.go` file. Use the same realistic input for both implementations, report allocations, and keep the result in a package-level variable so the compiler cannot discard the work. `B.Loop` manages the benchmark timer and iteration count.

```go filename="key_bench_test.go"
package key

import (
	"strings"
	"testing"
)

var benchmarkKey string

func BenchmarkJoinKey(b *testing.B) {
	parts := []string{"tenant-42", "orders", "2026"}

	b.Run("strings.Join", func(b *testing.B) {
		b.ReportAllocs()
		var got string
		for b.Loop() {
			got = strings.Join(parts, "/")
		}
		benchmarkKey = got
	})

	b.Run("builder", func(b *testing.B) {
		b.ReportAllocs()
		var got string
		for b.Loop() {
			got = joinKeyBuilder(parts)
		}
		benchmarkKey = got
	})
}
```

From the package directory, run:

```bash
go test -run='^$' -bench='^BenchmarkJoinKey$' -benchmem -count=5 .
```

`-run='^$'` skips regular tests for this run, while `-bench` selects the benchmark and its sub-benchmarks. Each result reports `ns/op`; `-benchmem` adds `B/op` and `allocs/op`. The five samples help reveal run-to-run noise; compare them under similar machine load and with the same Go version and build settings. For data-processing benchmarks, `b.SetBytes(n)` can also report throughput when each iteration processes a known number of bytes.

Do not include setup or fixture construction in the timed loop unless production performs that work on every call. Conversely, do not benchmark a tiny repeated value if the real inputs vary substantially. An artificially narrow input can change allocation behavior, branch predictability, and cache locality.

## 🛠️ Step 3: Collect and read test profiles

Once a benchmark answers a question worth investigating, capture profiles during that workload:

```bash
go test -run='^$' -bench='^BenchmarkJoinKey$' -benchtime=5s -cpuprofile=cpu.out -memprofile=mem.out .
go tool pprof cpu.out
```

At the pprof prompt, `top` lists functions with the largest sampled cost. Use `list joinKeyBuilder` to inspect annotated source where available. CPU profiles show where the process spent CPU time during the sample; they are not a direct measure of time waiting on a database, network, or lock.

Heap profiles answer a different question. Inspect the memory profile by allocation volume or by memory that remains live:

```bash
go tool pprof -sample_index=alloc_space mem.out
go tool pprof -sample_index=inuse_space mem.out
```

`alloc_space` helps find code that allocates heavily over time, even if the objects are later collected. `inuse_space` focuses on sampled live memory. The [Go pprof walkthrough](https://go.dev/blog/pprof) explains how to move from a collected profile to useful views and source-level investigation. Profiles are sampled and have collection overhead, so use them to find likely hot spots, then confirm any proposed change with tests and another benchmark run.

## 🛠️ Step 4: Profile a running service without publishing pprof

For a service-level profile, register the handlers on a dedicated mux and bind it to loopback while investigating locally. Importing `net/http/pprof` also registers handlers on `http.DefaultServeMux`; do not serve that default mux publicly just because the package was imported. This explicit server uses its own mux:

```go
package main

import (
	"net/http"
	"net/http/pprof"
	"time"
)

func startPprof() error {
	mux := http.NewServeMux()
	mux.HandleFunc("/debug/pprof/", pprof.Index)
	mux.HandleFunc("/debug/pprof/cmdline", pprof.Cmdline)
	mux.HandleFunc("/debug/pprof/profile", pprof.Profile)
	mux.HandleFunc("/debug/pprof/symbol", pprof.Symbol)
	mux.HandleFunc("/debug/pprof/trace", pprof.Trace)

	server := &http.Server{
		Addr:              "127.0.0.1:6060",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	return server.ListenAndServe()
}
```

Wire this listener into a controlled diagnostic path, start the service, and collect profiles from the same machine:

```bash
go tool pprof 'http://127.0.0.1:6060/debug/pprof/profile?seconds=30'
go tool pprof 'http://127.0.0.1:6060/debug/pprof/heap'
```

The CPU endpoint records a time-bounded sample; the heap endpoint captures a memory profile. The [official `net/http/pprof` documentation](https://pkg.go.dev/net/http/pprof) lists the handlers and supported profiles. These endpoints expose process details and can consume resources while collecting data. Loopback binding is appropriate for local inspection; for a production incident, use a private diagnostic listener protected by network controls and authentication, and remove or disable it when the investigation ends. The pprof handlers do not provide application authentication for you.

## 🛠️ Step 5: Validate the change under the same conditions

After changing code, rerun correctness tests and the identical benchmark command with the same input, Go version, machine, and flags. A useful result is not just a lower `ns/op`: check allocations, verify edge cases, and ensure the improved code remains maintainable. When profiling a service, collect again under representative traffic and compare the same profile type and duration.

Common sources of misleading results include benchmarking setup unintentionally, allowing the result to be optimized away, comparing runs while system load differs, and treating one microbenchmark as an end-to-end latency guarantee. A CPU profile is also the wrong tool for a request that spends most of its time blocked; inspect goroutine, block, or mutex profiles when the symptom points to waiting or contention. Keep profiles out of source control if they contain internal symbol or workload details.

---

## 🏁 Conclusion

A dependable performance loop is: define behavior, benchmark representative work, profile the relevant CPU or memory signal, then rerun tests and measurements after a focused change. The builder example is useful only if measurements justify keeping it over `strings.Join`. For production hardening, add a private, authenticated profiling path with an explicit enablement and shutdown procedure, then verify its network reachability in deployment.
