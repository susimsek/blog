---
title: 'Go Context: Timeouts and Cancellation'
publishedDate: '2026-10-10'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Propagate request deadlines through Go services, cancel downstream HTTP calls, and test timeout behavior without leaking work.'
thumbnail: '/images/go-context-timeouts-cancellation-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
---

A request can outlive the client that started it unless every layer observes cancellation. Go's `context.Context` carries a deadline and cancellation signal through that call chain. This tutorial builds a small HTTP client function, applies a bounded timeout, and verifies that the request is canceled.

## 🌟 Why Context Must Reach Every Layer

A context is a signal, not a worker-killing mechanism. When a deadline expires, code must pass the context to an API that observes it or check `ctx.Done()` itself. For an outgoing HTTP request, `http.NewRequestWithContext` makes the transport stop waiting when the context is canceled. The caller still needs to handle the returned error and stop any work it owns.

An incoming server request already has a context. It is canceled when the client disconnects, the request is canceled, or the handler returns. A timeout derived from that request adds a service-level budget without losing the parent's cancellation signal.

## 📋 Prerequisites

- Go installed and a basic understanding of functions, errors, and HTTP requests.
- A Go module for the examples, created with `go mod init example.com/context-demo`.
- Familiarity with `net/http`; the examples use only the Go standard library.

## 🛠️ Step 1: Pass Context to the Downstream Request

Keep the context as the first function argument and pass it into the request constructor. The function returns promptly with the request error if its caller cancels or its deadline expires.

```go filename="report.go" {10-11,16}
package report

import (
	"context"
	"fmt"
	"io"
	"net/http"
)

func Fetch(ctx context.Context, client *http.Client, endpoint string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", fmt.Errorf("create report request: %w", err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("fetch report: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("fetch report: unexpected status %s", resp.Status)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", fmt.Errorf("read report response: %w", err)
	}
	return string(body), nil
}
```

The function accepts a client instead of creating one per call, so callers can reuse its connection pool and configure transport policy. In production, bound response sizes before reading untrusted bodies and close every response body.

## 🛠️ Step 2: Set a Deadline at the Operation Boundary

The layer that knows the user-facing time budget should create the timeout. Always call the returned cancel function; it releases timer and parent-child context resources even when the request succeeds early.

```go filename="main.go" {1-2,5,7}
ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
defer cancel()

client := &http.Client{}
body, err := report.Fetch(ctx, client, "http://127.0.0.1:8081/report")
if err != nil {
	if errors.Is(err, context.DeadlineExceeded) {
		log.Printf("report exceeded its two-second budget: %v", err)
		return
	}
	log.Printf("report failed: %v", err)
	return
}

fmt.Println(body)
```

This snippet belongs inside a function that can use `return`; add `context`, `errors`, `fmt`, `log`, `net/http`, `time`, and the local `report` package to its imports. A client-wide `http.Client.Timeout` can also bound requests, but a context is more composable when the same operation spans several downstream calls.

## 🛠️ Step 3: Add a Smaller Budget Inside an HTTP Handler

Start from `r.Context()` rather than `context.Background()`. The child deadline can be shorter than the caller's remaining time, and cancellation from the caller still propagates to the child.

```go filename="handler.go" {2-3,5,7,11}
func (h *Handler) ServeReport(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond)
	defer cancel()

	body, err := h.reports.Fetch(ctx, r.URL.Query().Get("source"))
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			http.Error(w, "report timed out", http.StatusGatewayTimeout)
			return
		}
		if errors.Is(err, context.Canceled) {
			return
		}
		http.Error(w, "report unavailable", http.StatusBadGateway)
		return
	}

	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = io.WriteString(w, body)
}
```

In a real handler, validate the `source` value before using it. Do not turn every error into a timeout response: a canceled client request is different from an upstream deadline, and an unrelated upstream failure deserves a different status and log record.

## 🧪 Step 4: Verify That a Deadline Cancels the Request

An `httptest` server can wait for the request context to end. The test below gives the client a short deadline and checks the wrapped error with `errors.Is` rather than comparing error strings.

```go filename="report_test.go" {14,18-19,21-22}
package report

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestFetchHonorsDeadline(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	}))
	defer server.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()

	_, err := Fetch(ctx, server.Client(), server.URL)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Fetch() error = %v, want context deadline exceeded", err)
	}
}
```

Run `go test ./...`. The test should finish quickly and pass; the server observes the canceled request rather than waiting for its handler to complete unrelated work.

---

## 🏁 Conclusion

Contexts make a request's time budget and cancellation visible across service boundaries, but each operation must pass the context onward and respond to cancellation. Before production, add bounded response-body reads, choose deadlines from measured service budgets, and test cancellation for every downstream client your operation uses.
