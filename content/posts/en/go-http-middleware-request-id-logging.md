---
title: 'Go HTTP Middleware: Request IDs, Logging, and Panic Recovery'
publishedDate: '2026-12-06'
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

- Go installed and familiarity with `net/http` handlers.
- A Go module, created with `go mod init example.com/http-middleware`.
- Basic understanding of structured logs and HTTP status codes.

## 🛠️ Step 1: Create and Validate a Request ID

Accept only a short, restricted ASCII value from the `X-Request-ID` header. If it is missing or malformed, create a random identifier. Validation prevents control characters and very long values from entering logs; it does not make the header an authentication credential.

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

Wrap `ResponseWriter` to capture the first status code. `Unwrap` lets `http.ResponseController` reach the original writer for operations such as flushing. If your handlers depend on direct `http.Flusher` or `http.Hijacker` type assertions, use a wrapper that explicitly preserves those interfaces or a maintained response-writer adapter.

```go filename="middleware.go"
type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	w.status = status
	w.ResponseWriter.WriteHeader(status)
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

Do not send panic values or stack traces to clients. Log a request ID and the panic value's type for correlation, then return a generic response only if the handler has not already written a response. Once headers or body bytes are sent, middleware cannot replace them with a clean 500 response.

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
				slog.Error("http handler panicked",
					"request_id", RequestIDFromContext(r.Context()),
					"panic_type", fmt.Sprintf("%T", recovered),
				)
				if recorder.status == 0 {
					http.Error(w, "internal server error", http.StatusInternalServerError)
				}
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
```

This is the server setup portion of `main.go`; import `io`, `log`, `net/http`, `time`, and the local middleware package. Run it with `go run .`, then request `curl -i http://localhost:8080/panic`. The response should have status `500`, a generic body, and an `X-Request-ID` header. The server log should include the same ID and status. A `/healthz` request should return `200` and `ok`.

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

Add `net/http/httptest`, `strings`, and `testing` to the test imports. Run `go test ./...`; it should pass while the panic detail remains absent from the client response.

---

## 🏁 Conclusion

The chain now gives each request a validated correlation ID, records its result, and turns handler panics into a controlled response when possible. Before production, add tests for already-committed responses and streaming handlers, preserve optional writer interfaces your routes require, and define which trusted proxy is allowed to supply request IDs.
