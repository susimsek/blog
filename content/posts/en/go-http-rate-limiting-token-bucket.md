---
title: 'Rate Limiting in Go: net/http Middleware and a Token Bucket'
publishedDate: '2026-11-25'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build and test a concurrency-safe per-client token bucket as net/http middleware, with burst and refill semantics, HTTP 429 responses, and a practical review of proxy and multi-instance limits.'
thumbnail: '/images/go-http-rate-limiting-token-bucket-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

An endpoint that works under normal traffic can still become unreliable when one caller sends requests faster than the service can process them. A token bucket limits sustained traffic while allowing a small, deliberate burst, and middleware keeps that policy outside individual handlers. This tutorial implements a per-client limiter with the standard library and verifies both its timing and HTTP behavior.

## 🌟 Why Use a Token Bucket?

A bucket starts with a fixed number of tokens. Each accepted request consumes one; tokens return at a configured rate until the bucket reaches its capacity. For example, a rate of five tokens per second and a burst of ten permits ten immediate requests, then replenishes at five requests per second. It does not promise a fixed number in every calendar second: the burst and refill are independent parts of the policy.

The Go [`net/http` Handler contract](https://pkg.go.dev/net/http#Handler) makes middleware a natural fit: a wrapper can decide whether to call the next handler or write a response. Go's [`golang.org/x/time/rate`](https://pkg.go.dev/golang.org/x/time/rate) package is a maintained option when you do not need to teach the algorithm. Here, a small implementation keeps the bucket state and synchronization visible.

## 📋 Prerequisites

- Go installed and a terminal with permission to create a project directory.
- Basic familiarity with Go structs, interfaces, and HTTP status codes.
- An HTTP handler to protect. The example uses only the Go standard library, so no external module is required.

## 🛠️ Step 1: Create a Module

Create a scratch module for the example. If you are adding the limiter to an existing service, keep that service's module and package layout instead.

```bash
mkdir rate-limited-api
cd rate-limited-api
go mod init example.com/rate-limited-api
```

The command creates `go.mod`. The limiter below can live in `limiter.go` in the same package as your server, or in a package imported by it.

## 🛠️ Step 2: Implement the Bucket and Middleware

Create `limiter.go`. The mutex protects both map access and bucket updates, so two simultaneous requests cannot spend the same token. The first request for a key receives a full bucket. `allowAt` accepts a time argument so tests can exercise refill without sleeping; production middleware supplies `time.Now`.

```go filename="limiter.go"
package main

import (
	"fmt"
	"math"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

type bucket struct {
	tokens float64
	last   time.Time
}

type clientLimiter struct {
	mu      sync.Mutex
	buckets map[string]*bucket
	rate    float64 // tokens per second
	burst   float64
	now     func() time.Time
}

func newClientLimiter(tokensPerSecond float64, burst int) *clientLimiter {
	if tokensPerSecond <= 0 || math.IsNaN(tokensPerSecond) || math.IsInf(tokensPerSecond, 0) || burst < 1 {
		panic("rate must be finite and positive; burst must be at least one")
	}
	return &clientLimiter{
		buckets: make(map[string]*bucket),
		rate:    tokensPerSecond,
		burst:   float64(burst),
		now:     time.Now,
	}
}

func (l *clientLimiter) allow(key string) (bool, time.Duration) {
	return l.allowAt(key, l.now())
}

func (l *clientLimiter) allowAt(key string, now time.Time) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()

	b, ok := l.buckets[key]
	if !ok {
		b = &bucket{tokens: l.burst, last: now}
		l.buckets[key] = b
	}
	if elapsed := now.Sub(b.last).Seconds(); elapsed > 0 {
		b.tokens = math.Min(l.burst, b.tokens+elapsed*l.rate)
		b.last = now
	}
	if b.tokens >= 1 {
		b.tokens--
		return true, 0
	}

	seconds := (1 - b.tokens) / l.rate
	maxDuration := time.Duration(1<<63 - 1)
	if seconds >= float64(maxDuration)/float64(time.Second) {
		return false, maxDuration
	}
	return false, time.Duration(math.Ceil(seconds * float64(time.Second)))
}

func clientKey(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

func (l *clientLimiter) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		allowed, wait := l.allow(clientKey(r))
		if !allowed {
			seconds := int64(math.Ceil(wait.Seconds()))
			if seconds < 1 {
				seconds = 1
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("Retry-After", strconv.FormatInt(seconds, 10))
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = fmt.Fprintln(w, `{"error":"rate limit exceeded"}`)
			return
		}
		next.ServeHTTP(w, r)
	})
}
```

The retry delay is rounded up to a whole second because the `Retry-After` delta form uses integer seconds. It is a conservative hint for when one token should be available; a concurrent request can consume that token first. The response uses `429 Too Many Requests`, the status defined for rate limiting by [RFC 6585, Section 4](https://www.rfc-editor.org/rfc/rfc6585#section-4). The optional `Retry-After` field follows [RFC 9110, Section 10.2.3](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3).

## 🛠️ Step 3: Wrap the Routes

Build your normal mux first, then wrap it once at the server boundary. The middleware does not need to know which route it protects.

```go
package main

import (
	"log"
	"net/http"
	"time"
)

func main() {
mux := http.NewServeMux()
	mux.HandleFunc("/v1/reports", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})

limiter := newClientLimiter(5, 10)
server := &http.Server{
	Addr:              ":8080",
	Handler:           limiter.Middleware(mux),
	ReadHeaderTimeout: 5 * time.Second,
}
log.Fatal(server.ListenAndServe())
}
```

Start the server with `go run .`. With this policy, one client can spend its initial ten-token burst immediately. Later requests are admitted as tokens refill. Issue a short burst with `curl`; requests within the available budget receive `204`, while an excess request receives status `429`, JSON content type, and `Retry-After`. After waiting for refill, requests are accepted again. Keep ordinary authentication, validation, and authorization in their usual handlers; a rate limiter is not a substitute for them.

## 🧪 Step 4: Test Refill, Rejection, and Concurrency

Add `limiter_test.go`. A fixed clock makes the refill assertion exact, and the middleware test checks the status and response header rather than relying on log output.

```go filename="limiter_test.go"
package main

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestBurstAndRefill(t *testing.T) {
	limiter := newClientLimiter(2, 2)
	now := time.Unix(0, 0)
	limiter.now = func() time.Time { return now }

	for i := 0; i < 2; i++ {
		if allowed, _ := limiter.allow("client"); !allowed {
			t.Fatal("initial burst was rejected")
		}
	}
	if allowed, wait := limiter.allow("client"); allowed || wait != 500*time.Millisecond {
		t.Fatalf("third request: allowed=%v wait=%v", allowed, wait)
	}
	now = now.Add(500 * time.Millisecond)
	if allowed, _ := limiter.allow("client"); !allowed {
		t.Fatal("request was rejected after one token refilled")
	}
}

func TestMiddlewareReturns429(t *testing.T) {
	limiter := newClientLimiter(1, 1)
	limiter.now = func() time.Time { return time.Unix(0, 0) }
	handler := limiter.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))

	for i, want := range []int{http.StatusNoContent, http.StatusTooManyRequests} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))
		if response.Code != want {
			t.Fatalf("request %d: got %d, want %d", i+1, response.Code, want)
		}
		if i == 1 && response.Header().Get("Retry-After") != "1" {
			t.Fatalf("Retry-After = %q, want 1", response.Header().Get("Retry-After"))
		}
	}
}

func TestConcurrentRequestsRespectBurst(t *testing.T) {
	limiter := newClientLimiter(1, 10)
	now := time.Unix(0, 0)
	var accepted atomic.Int64
	var wg sync.WaitGroup
	for i := 0; i < 100; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if ok, _ := limiter.allowAt("same-client", now); ok {
				accepted.Add(1)
			}
		}()
	}
	wg.Wait()
	if got := accepted.Load(); got != 10 {
		t.Fatalf("accepted %d requests, want burst of 10", got)
	}
}
```

Run the suite with the race detector:

```bash
go test -race ./...
```

The refill test should accept the first two requests, reject the third with a half-second wait, then admit one after that interval. The middleware test should return `204` followed by `429` and `Retry-After: 1`; the concurrent test must accept exactly ten requests. `go test -race` should report no data races.

## 🛠️ Step 5: Choose an Identity and Deployment Boundary

`RemoteAddr` identifies the direct TCP peer. Behind a reverse proxy, that peer may be the proxy itself, so every visitor can share one bucket. Do not blindly trust `X-Forwarded-For`: clients can forge it unless a trusted proxy strips and rewrites the header. Configure proxy trust at the edge, or key authenticated requests by a validated account or API-key identity. Also decide whether login, health, and internal routes need separate policies.

This in-memory map has two intentional limits. First, it retains every key indefinitely; a public endpoint with many source addresses can grow memory without bound. Add idle-entry expiration and a maximum size, or use a bounded cache. Second, each process owns its own buckets, so multiple replicas multiply the effective allowance and do not share state. A shared store or gateway-level limiter is needed for a global quota. The single mutex also serializes bucket updates; profile before replacing this simple design with sharding or a vetted limiter.

---

## 🏁 Conclusion

The middleware now enforces a clear policy: a per-key burst capacity, a continuous refill rate, concurrency-safe token consumption, and a standards-based `429` response with a retry hint. Before production, the next step is to bound and expire client state, then decide whether identity and quota enforcement belong in a trusted gateway or a shared distributed store.
