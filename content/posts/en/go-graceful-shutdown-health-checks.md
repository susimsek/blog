---
title: 'Graceful Shutdown and Health Checks for Go Services'
publishedDate: '2026-08-01'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Separate liveness from readiness, then drain in-flight requests on SIGINT or SIGTERM with a bounded Go HTTP server shutdown and a rollout-ready probe setup.'
thumbnail: '/images/go-graceful-shutdown-health-checks-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'microservice'
    name: 'Microservice'
    color: 'orange'
  - id: 'reliability'
    name: 'Reliability'
    color: 'green'
---

When a Go service is restarted, the process should stop accepting new work without cutting off requests already in progress. Health checks help a load balancer make that transition, but only when liveness and readiness describe different conditions. This tutorial connects those checks to a bounded HTTP shutdown flow and shows how to verify the behavior before deploying it.

## 🌟 Why Shutdown and Health Checks Belong Together

Liveness answers whether the process is still able to run; readiness answers whether it should receive new traffic. Keeping the checks separate prevents a temporary dependency outage from making an orchestrator repeatedly restart an otherwise healthy process. A service can return a successful status from `/livez` while returning `503` from `/readyz` during startup, dependency recovery, or shutdown.

On termination, the service first marks itself unready, leaves a short window for routing changes to propagate, then asks `http.Server` to drain ordinary requests. The deadline is essential: a stuck handler must not keep the process alive beyond the runtime's termination budget.

```mermaid
flowchart LR
  accTitle: Graceful shutdown sequence
  accDescr: A termination signal marks readiness false, waits for draining, and starts shutdown with a timeout. Completion exits; an error or timeout closes active connections.
  A[Termination signal] --> B[Readiness false] --> C[Drain delay] --> D[Shutdown with timeout]
  D -->|Completed| E[Exit]
  D -->|Error or timeout| F[Close active connections]
```

## 📋 Prerequisites

- Go 1.19 or later; the example uses `sync/atomic.Bool` for readiness shared between handlers and shutdown code.
- A Go module and a POSIX-style runtime that delivers `SIGTERM` to the service process, as container platforms commonly do.
- `curl` for the HTTP smoke checks. The server uses only the Go standard library.

Run the commands from the module root. The root route below is only a placeholder; mount the service's actual handlers there.

## 🛠️ Step 1: Define the Health Contract

Keep `/livez` independent of database and downstream-service checks. If liveness fails because a dependency is briefly unavailable, an orchestrator may restart every replica at once, increasing load on that same dependency. Readiness can reflect whether required initialization has completed and whether the service is accepting work.

Use a small atomic flag for the readiness transition. Health responses should be cheap, stable, and free of internal dependency details; update readiness from application state rather than running a costly dependency query on every probe.

## 🛠️ Step 2: Wire Signals to a Bounded HTTP Shutdown

Save this as `main.go`. The sample starts ready because it has no external dependencies; in an application, set readiness only after required initialization succeeds. On shutdown it flips readiness before pausing, uses a fresh timeout context for `Shutdown`, and calls `Close` if graceful draining reaches its deadline.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"sync/atomic"
	"syscall"
	"time"
)

const (
	drainDelay      = 2 * time.Second
	shutdownTimeout = 20 * time.Second
)

func main() {
	if err := run(); err != nil {
		log.Printf("server stopped with error: %v", err)
		os.Exit(1)
	}
}

func run() error {
	var ready atomic.Bool
	defer ready.Store(false)

	mux := http.NewServeMux()
	registerHealthChecks(mux, &ready)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	server := &http.Server{
		Addr:              ":8080",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	signalCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	listener, err := net.Listen("tcp", server.Addr)
	if err != nil {
		return fmt.Errorf("listen on %s: %w", server.Addr, err)
	}

	serveErr := make(chan error, 1)
	ready.Store(true)
	go func() {
		serveErr <- server.Serve(listener)
	}()

	select {
	case err := <-serveErr:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return fmt.Errorf("serve HTTP: %w", err)
	case <-signalCtx.Done():
		log.Print("termination signal received; disabling readiness")
	}

	// Stop diverting signals so another interrupt can use its default behavior.
	stop()
	ready.Store(false)
	time.Sleep(drainDelay)

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("graceful shutdown did not finish: %v; closing active connections", err)
		if closeErr := server.Close(); closeErr != nil {
			return fmt.Errorf("shutdown failed: %v; forced close failed: %w", err, closeErr)
		}
		return fmt.Errorf("shutdown did not complete: %w", err)
	}

	if err := <-serveErr; err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("serve HTTP: %w", err)
	}
	log.Print("server stopped cleanly")
	return nil
}

func registerHealthChecks(mux *http.ServeMux, ready *atomic.Bool) {
	mux.HandleFunc("/livez", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("/readyz", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if !ready.Load() {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}
```

`signal.NotifyContext` turns an interrupt or termination signal into context cancellation; call its returned stop function once signal handling is no longer needed. Here, that happens before the drain delay, so a second interrupt is no longer swallowed by the shutdown context. See the [`os/signal` documentation](https://pkg.go.dev/os/signal).

Do not pass the already-canceled `signalCtx` to `Shutdown`: it would give active requests no time to finish. `Server.Shutdown` closes listeners and idle connections, then waits for active HTTP connections until completion or the supplied context expires. The separate timeout and `Close` fallback bound the wait and make the forced-termination behavior explicit. See [`http.Server.Shutdown`](https://pkg.go.dev/net/http#Server.Shutdown).

## 🛠️ Step 3: Match Probes to the Runtime Grace Period

Use `/readyz` for routing eligibility and `/livez` for process liveness. A startup probe can give slow initialization a separate allowance; while it is checking `/readyz`, the endpoint remains unavailable until the application marks itself ready.

This Kubernetes pod-template fragment gives the process 30 seconds to exit. The sample application spends at most two seconds waiting for routing changes and twenty seconds draining requests, leaving time for process overhead. Tune all values to the platform, request duration, and any cleanup performed by the application.

```yaml
spec:
  terminationGracePeriodSeconds: 30
  containers:
    - name: api
      ports:
        - name: http
          containerPort: 8080
      startupProbe:
        httpGet:
          path: /readyz
          port: http
        periodSeconds: 5
        failureThreshold: 24
      readinessProbe:
        httpGet:
          path: /readyz
          port: http
        periodSeconds: 5
        timeoutSeconds: 2
        failureThreshold: 3
      livenessProbe:
        httpGet:
          path: /livez
          port: http
        periodSeconds: 10
        timeoutSeconds: 2
        failureThreshold: 3
```

The readiness status changes locally as soon as the signal is handled, but the routing layer may take time to observe it. Choose `drainDelay` from the actual propagation behavior rather than assuming a fixed universal interval. The full termination grace period must exceed that delay, the shutdown timeout, and any application-specific cleanup budget.

## 🧪 Step 4: Validate Health Responses and Shutdown

Add this focused test as `main_test.go`. It verifies that liveness remains healthy while readiness is false, then checks that readiness changes when the application state changes.

```go filename="main_test.go"
package main

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestHealthEndpoints(t *testing.T) {
	var ready atomic.Bool
	mux := http.NewServeMux()
	registerHealthChecks(mux, &ready)

	checkStatus := func(path string, want int) {
		t.Helper()
		request := httptest.NewRequest(http.MethodGet, path, nil)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("GET %s status = %d, want %d", path, response.Code, want)
		}
	}

	checkStatus("/livez", http.StatusNoContent)
	checkStatus("/readyz", http.StatusServiceUnavailable)
	ready.Store(true)
	checkStatus("/readyz", http.StatusNoContent)
}
```

Run the tests, start the binary, and check the endpoints from another terminal:

```sh
go test ./...
go run .
```

```sh
curl -i http://127.0.0.1:8080/livez
curl -i http://127.0.0.1:8080/readyz
```

Both requests should return `204 No Content` while the service is ready. Press `Ctrl+C` or send `SIGTERM` to the executable: readiness becomes false, the server waits through the drain delay, and it exits after active requests finish. For a drain check, start a real request that takes several seconds, send the signal while it is in progress, and verify the client receives its response before the process exits. If a request exceeds the 20-second shutdown deadline, expect it to be cut off by the explicit `Close` fallback rather than wait indefinitely.

## 🛠️ Step 5: Account for Connections Outside Normal HTTP

`Shutdown` is not a universal process supervisor. It does not close or wait for hijacked connections such as WebSockets; an application using them needs to notify its connection manager and track when those sessions finish. Background workers also need an explicit stop signal and a wait step before the process returns.

Other common failure modes are setting readiness false only after calling `Shutdown`, using the canceled signal context as the shutdown deadline, and treating every `http.ErrServerClosed` as an application failure. Keep the health endpoints free of secrets and expensive checks, distinguish expected server closure from real `Serve` errors, and size the orchestrator's termination grace period to exceed the complete shutdown budget.

---

## 🏁 Conclusion

The service now reports liveness independently from readiness, stops advertising readiness before termination, and gives ordinary requests a bounded opportunity to finish. For production hardening, connect readiness to real dependency and worker state, then test a deployment with a deliberately slow in-flight request against the actual runtime termination limit.
