---
title: 'Build Reliable HTTP Servers with net/http and ServeMux'
publishedDate: '2026-07-24'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a small Go HTTP API with method-aware ServeMux routes, explicit server timeouts, graceful shutdown, and httptest coverage using only the standard library.'
thumbnail: '/images/go-http-server-net-http-servemux-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

A reliable HTTP service needs more than a handler that returns `200 OK`: routes should be explicit, slow connections must not occupy resources indefinitely, and deployments should let active requests finish. This tutorial builds that foundation with Go's standard library, then tests the routing behavior without opening a network port.

## 🌟 What You'll Build

The result is a small JSON service with a health endpoint and a parameterized greeting route. Its explicit `ServeMux` makes method behavior visible, while `http.Server` settings and signal-aware shutdown give the process predictable connection and termination behavior.

## 📋 Prerequisites

- Go 1.22 or later. This example uses method-aware route patterns and `Request.PathValue`, introduced with the ServeMux routing changes in [Go 1.22](https://go.dev/doc/go1.22).
- A terminal and a text editor.
- Familiarity with Go functions, structs, and modules.

## 🛠️ Step 1: Create the Module

Start with a small module; no third-party router or server dependency is needed.

```bash
mkdir reliable-http
cd reliable-http
go mod init example.com/reliable-http
```

## 🛠️ Step 2: Add Routes and Handlers

Create `main.go`. The `GET` prefix limits each route to that method; `GET` also matches `HEAD`. The `{name}` wildcard is available to the handler through `r.PathValue("name")`. See the [`net/http` ServeMux documentation](https://pkg.go.dev/net/http#ServeMux) for the complete pattern syntax and matching rules.

```go filename="main.go"
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

type greetingResponse struct {
	Message string `json:"message"`
}

func newMux() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /v1/greetings/{name}", greetingHandler)
	return mux
}

func greetingHandler(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if name == "" || len(name) > 128 {
		http.Error(w, "invalid name", http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if err := json.NewEncoder(w).Encode(greetingResponse{Message: "Hello, " + name}); err != nil {
		log.Printf("write greeting response: %v", err)
	}
}

func main() {
	if err := run(); err != nil {
		log.Printf("server stopped with error: %v", err)
		os.Exit(1)
	}
}

func run() error {
	server := &http.Server{
		Addr:              ":8080",
		Handler:           newMux(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	serverErr := make(chan error, 1)
	go func() {
		serverErr <- server.ListenAndServe()
	}()
	log.Printf("listening on %s", server.Addr)

	select {
	case err := <-serverErr:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return fmt.Errorf("listen: %w", err)
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		if closeErr := server.Close(); closeErr != nil {
			log.Printf("force close server: %v", closeErr)
		}
		return fmt.Errorf("graceful shutdown: %w", err)
	}

	if err := <-serverErr; !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("server stopped unexpectedly: %w", err)
	}
	return nil
}
```

The explicit mux also makes this route table easy to pass directly to tests. A method mismatch for a known path produces `405 Method Not Allowed` with an `Allow` header; an unknown path produces `404 Not Found`.

## ▶️ Step 3: Run the Server

Start the service from the module directory:

```bash
go run .
```

In another terminal, check both routes and a method mismatch:

```bash
curl -i http://localhost:8080/healthz
curl -i http://localhost:8080/v1/greetings/Ada
curl -i -X POST http://localhost:8080/v1/greetings/Ada
```

Expect `204 No Content` from `/healthz`, a JSON `200 OK` response containing `{"message":"Hello, Ada"}` from the greeting route, and `405 Method Not Allowed` for the `POST` request. The final response includes the methods accepted for that path in its `Allow` header.

## 🧪 Step 4: Test Routing Without a Listener

`httptest.NewRecorder` captures the response while the mux handles an in-memory request. Add this as `main_test.go`; the test checks the contract callers rely on, not just whether the handler returned.

```go filename="main_test.go"
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGreetingRoute(t *testing.T) {
	mux := newMux()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/v1/greetings/Ada", nil)
	mux.ServeHTTP(recorder, request)

	response := recorder.Result()
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want %d", response.StatusCode, http.StatusOK)
	}
	if got := response.Header.Get("Content-Type"); got != "application/json; charset=utf-8" {
		t.Fatalf("Content-Type = %q", got)
	}

	var body greetingResponse
	if err := json.NewDecoder(response.Body).Decode(&body); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if body.Message != "Hello, Ada" {
		t.Fatalf("message = %q, want %q", body.Message, "Hello, Ada")
	}
}

func TestGreetingRejectsOtherMethods(t *testing.T) {
	mux := newMux()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/v1/greetings/Ada", nil)
	mux.ServeHTTP(recorder, request)

	response := recorder.Result()
	defer response.Body.Close()
	if response.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("status = %d, want %d", response.StatusCode, http.StatusMethodNotAllowed)
	}
	if !strings.Contains(response.Header.Get("Allow"), "GET") {
		t.Fatalf("Allow = %q, want it to contain GET", response.Header.Get("Allow"))
	}
}
```

Run the tests with:

```bash
go test ./...
```

Both tests should pass. The first protects the JSON response shape and content type; the second guards the distinction between an unsupported method and a missing route.

## 🛠️ Step 5: Set Limits and Review Deployment Boundaries

The [`http.Server` fields](https://pkg.go.dev/net/http#Server) bound time spent reading headers and requests, writing responses, and keeping idle connections open. `MaxHeaderBytes` limits headers, not request bodies; endpoints that accept bodies should separately wrap them with `http.MaxBytesReader` and validate content type and decoded input. The `ReadTimeout` and `WriteTimeout` values here suit a small API, not every upload or streaming workload.

The signal handler calls [`Server.Shutdown`](https://pkg.go.dev/net/http#Server.Shutdown) with a deadline so active requests can complete during termination. If the deadline expires, the code force-closes connections and reports the shutdown error. A production deployment should also decide where TLS terminates: this example uses plain HTTP on port 8080, so expose it only on a trusted network or behind a correctly configured TLS-terminating proxy. Do not trust forwarded client or scheme headers from arbitrary peers.

Keep handlers bounded as well: pass `r.Context()` to downstream calls, avoid writing a second response after headers or body bytes have been sent, and log response-write failures rather than trying to change an already-committed status. Tune `WriteTimeout` carefully for streaming endpoints, which may need a different server configuration.

---

## 🏁 Conclusion

An explicit `ServeMux`, bounded `http.Server`, signal-aware shutdown, and `httptest` checks provide a dependable standard-library baseline without hiding HTTP behavior behind a framework. The next production-hardening step is to define and verify the TLS boundary for the environment where this service will run.
