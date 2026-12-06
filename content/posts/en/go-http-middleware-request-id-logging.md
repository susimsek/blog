---
title: 'Go HTTP Middleware: Request IDs, Logging, and Panic Recovery'
publishedDate: '2026-10-09'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Compose net/http middleware for validated request IDs, structured access logs, and safe panic recovery, then verify the resulting 500 response.'
thumbnail: '/images/go-http-middleware-request-id-logging-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

HTTP handlers often need the same cross-cutting behavior: identify a request, record its outcome, and keep one handler panic from terminating the server. In Go, middleware is an ordinary `http.Handler` wrapper. We will compose three small wrappers and test the response and correlation header.

## 🌟 A Small Middleware Chain Is Easier to Reason About

Each middleware should have one job and a clear place in the chain. The request-ID wrapper adds an ID to the request context and response header. The recovery wrapper converts a handler panic into a generic 500 response when nothing has been written yet. The access logger records the final status and elapsed time.

Order matters: the request ID must be available to both recovery and logging, and the logger must observe the 500 response written by recovery. Recovery applies only to panics in the same goroutine as `ServeHTTP`; it does not catch panics in background goroutines.

## 📋 Prerequisites

- Go 1.21 or later for `log/slog`, and familiarity with `net/http` handlers.
- A Go module, created with `go mod init example.com/http-middleware`.
- Basic understanding of structured logs and HTTP status codes.

## 🛠️ Step 1: Create and Validate a Request ID

Place this file at `middleware/middleware.go` under the module root. Accept only a short, restricted ASCII value from the `X-Request-ID` header. If it is missing or malformed, create a random identifier. Validation prevents control characters and very long values from entering logs; it does not make the header an authentication credential.

```go filename="middleware.go"
package middleware

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
)

type requestIDKey struct{}

func RequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-ID")
		if !validRequestID(id) {
			var err error
			id, err = newRequestID()
			if err != nil {
				http.Error(w, "request unavailable", http.StatusInternalServerError)
				return
			}
		}

		w.Header().Set("X-Request-ID", id)
		ctx := context.WithValue(r.Context(), requestIDKey{}, id)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func RequestIDFromContext(ctx context.Context) string {
	id, _ := ctx.Value(requestIDKey{}).(string)
	return id
}

func validRequestID(id string) bool {
	if len(id) == 0 || len(id) > 64 {
		return false
	}
	for i := 0; i < len(id); i++ {
		c := id[i]
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') || c == '-' || c == '_') {
			return false
		}
	}
	return true
}

func newRequestID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw[:]), nil
}
```

Add the `context` import to this file; the complete import list is `context`, `crypto/rand`, `encoding/hex`, and `net/http`. In deployments behind a trusted gateway, decide whether the gateway or the application owns ID generation. A valid caller-supplied ID can still be chosen by an untrusted client.

## 🛠️ Step 2: Record Status and Request Duration

Wrap `ResponseWriter` to capture the final status code, forwarding informational responses without treating them as final. Record a final status only after the underlying `WriteHeader` returns: an invalid status can panic before committing a response, leaving recovery free to send a 500. `FlushError` records an implicit `200` before `http.ResponseController` flushes the underlying writer. This example does not preserve direct `http.Flusher` or `http.Hijacker` type assertions; use a maintained adapter when handlers need those interfaces.

```go filename="middleware.go"
type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	if status >= 100 && status <= 199 && status != http.StatusSwitchingProtocols {
		w.ResponseWriter.WriteHeader(status)
		return
	}
	w.ResponseWriter.WriteHeader(status)
	w.status = status
}

func (w *statusWriter) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(body)
}

func (w *statusWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func (w *statusWriter) FlushError() error {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	return http.NewResponseController(w.ResponseWriter).Flush()
}

func AccessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		recorder := &statusWriter{ResponseWriter: w}
		next.ServeHTTP(recorder, r)

		status := recorder.status
		if status == 0 {
			status = http.StatusOK
		}
		slog.Info("http request completed",
			"method", r.Method,
			"path", r.URL.Path,
			"status", status,
			"duration", time.Since(start),
			"request_id", RequestIDFromContext(r.Context()),
		)
	})
}
```

This snippet continues `middleware.go`; add `log/slog`, `time`, and `net/http` to the imports. Avoid logging query strings or request bodies by default because they can contain credentials or personal data. Add only fields your team needs to diagnose latency and failures.

## 🛠️ Step 3: Recover Panics Before the Response Is Committed

Do not send panic values or stack traces to clients. Log a request ID and the panic value's type for correlation, then return a generic response only if the handler has not already written a final response. Once committed, abort with `http.ErrAbortHandler` so the server interrupts the response rather than presenting a truncated body as complete. Preserve an existing `http.ErrAbortHandler` panic as well; the access logger below does not emit a completed-request record for aborted responses.

```go filename="middleware.go"
func Recover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		recorder, ok := w.(*statusWriter)
		if !ok {
			recorder = &statusWriter{ResponseWriter: w}
			w = recorder
		}

		defer func() {
			if recovered := recover(); recovered != nil {
				if recovered == http.ErrAbortHandler {
					panic(recovered)
				}
				slog.Error("http handler panicked",
					"request_id", RequestIDFromContext(r.Context()),
					"panic_type", fmt.Sprintf("%T", recovered),
				)
				if recorder.status == 0 {
					http.Error(w, "internal server error", http.StatusInternalServerError)
					return
				}
				panic(http.ErrAbortHandler)
			}
		}()

		next.ServeHTTP(w, r)
	})
}
```

The full import list across the snippets is `context`, `crypto/rand`, `encoding/hex`, `fmt`, `log/slog`, `net/http`, and `time`. Keep recovery around the handler call itself. A goroutine started by a handler must handle its own panic and lifecycle.

## 🛠️ Step 4: Compose the Chain and Exercise It

Place request-ID middleware outermost so its context reaches every inner wrapper. The logger surrounds recovery, which allows it to record the 500 written after a panic.

```go filename="main.go"
package main

import (
	"io"
	"log"
	"net/http"
	"time"

	"example.com/http-middleware/middleware"
)

func main() {
mux := http.NewServeMux()
mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, "ok\n")
})
mux.HandleFunc("/panic", func(http.ResponseWriter, *http.Request) {
	panic("demonstration only")
})

handler := middleware.RequestID(
	middleware.AccessLog(
		middleware.Recover(mux),
	),
)

server := &http.Server{
	Addr:              ":8080",
	Handler:           handler,
	ReadHeaderTimeout: 5 * time.Second,
}
log.Fatal(server.ListenAndServe())
}
```

Place `main.go` at the module root, alongside `go.mod`, and run `go run .` there. Then request `curl -i http://localhost:8080/panic`. The response should have status `500`, a generic body, and an `X-Request-ID` header. The server log should include the same ID and status. A `/healthz` request should return `200` and `ok`.

## 🧪 Step 5: Test the Panic Response

Test the observable contract instead of depending on the exact log formatting. This test verifies that the middleware returns a generic 500 and preserves a valid request ID.

```go filename="middleware_test.go"
func TestRecoverReturnsGenericError(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/panic", func(http.ResponseWriter, *http.Request) {
		panic("secret detail")
	})
	handler := RequestID(AccessLog(Recover(mux)))

	req := httptest.NewRequest(http.MethodGet, "/panic", nil)
	req.Header.Set("X-Request-ID", "trace-42")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, req)

	if response.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want %d", response.Code, http.StatusInternalServerError)
	}
	if response.Header().Get("X-Request-ID") != "trace-42" {
		t.Fatalf("request ID = %q, want trace-42", response.Header().Get("X-Request-ID"))
	}
	if strings.Contains(response.Body.String(), "secret detail") {
		t.Fatal("panic detail leaked to the response")
	}
}
```

Place the test in `middleware/middleware_test.go`, declare `package middleware`, and import `net/http`, `net/http/httptest`, `strings`, and `testing`. Run `go test ./...` from the module root; it should pass while the panic detail remains absent from the client response.

Add these tests to the same file to cover an informational response, a flush, an invalid status, and a panic after the response is committed:

```go filename="middleware_test.go"
func TestInformationalResponseDoesNotCommitFinalStatus(t *testing.T) {
	recorder := &statusWriter{ResponseWriter: httptest.NewRecorder()}
	recorder.WriteHeader(http.StatusEarlyHints)
	if recorder.status != 0 {
		t.Fatalf("informational status committed response: %d", recorder.status)
	}
	recorder.WriteHeader(http.StatusNoContent)
	if recorder.status != http.StatusNoContent {
		t.Fatalf("final status = %d, want 204", recorder.status)
	}
}

func TestFlushCommitsResponse(t *testing.T) {
	recorder := &statusWriter{ResponseWriter: httptest.NewRecorder()}
	if err := http.NewResponseController(recorder).Flush(); err != nil {
		t.Fatal(err)
	}
	if recorder.status != http.StatusOK {
		t.Fatalf("status = %d, want 200", recorder.status)
	}
}

func TestRecoverInvalidStatusReturns500(t *testing.T) {
	handler := Recover(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(99)
	}))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))
	if response.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", response.Code)
	}
}

func TestRecoverAbortsCommittedResponse(t *testing.T) {
	handler := Recover(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("partial"))
		panic("failure")
	}))
	defer func() {
		if got := recover(); got != http.ErrAbortHandler {
			t.Fatalf("panic = %v, want http.ErrAbortHandler", got)
		}
	}()
	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
}
```

Run the tests again; all should pass. `httptest.ResponseRecorder` does not emulate a network interruption, so exercise an aborted response against a real HTTP server in integration tests too.

---

## 🏁 Conclusion

The chain gives each request a validated correlation ID, records completed responses, and handles panics according to whether the response has been committed. Before production, test interrupted responses over a real connection, preserve the writer interfaces your routes require, and define which trusted proxy is allowed to supply request IDs.
