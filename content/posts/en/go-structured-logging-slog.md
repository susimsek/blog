---
title: 'Structured Logging in Go with log/slog'
publishedDate: '2026-11-25'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a JSON logger with Go’s standard log/slog, attach request context deliberately, protect sensitive fields, and verify records with a focused test.'
thumbnail: '/images/go-structured-logging-slog-thumbnail.webp'
readingTime: '11 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'cyan'
  - id: 'structured-logging'
    name: 'Structured Logging'
    color: 'green'
---

Plain-text logs are easy to emit but difficult to filter once a service handles many requests and components. Go’s `log/slog` lets each event carry a message and typed attributes, giving log collectors fields they can parse without guessing from prose. This tutorial configures a JSON logger, adds request context explicitly, and tests the records it writes.

## 🌟 Turn Log Lines into Searchable Events

`log/slog` became part of the Go standard library in Go 1.21. Its design separates call sites (`Logger`), event data (`Record`), and output or processing (`Handler`), so application code can keep using the same logging calls while the handler controls the format. The [Go announcement of structured logging](https://go.dev/blog/slog) explains that design, and the [`log/slog` package reference](https://pkg.go.dev/log/slog) documents the concrete APIs used below.

A JSON handler emits one JSON object per record. Instead of putting values such as a request ID or status code into a sentence, attach them as named attributes. That gives operators stable fields to filter and aggregate while keeping the message readable. The format is useful in containers and hosted environments where a platform or collector already reads the process’s standard output; the application does not need to own log rotation.

## 📋 Prerequisites

- Go 1.21 or later, which provides `log/slog` in the standard library.
- A Go module and familiarity with functions, `context.Context`, and the `testing` package.
- A service or small executable where you can direct logs to an `io.Writer` such as standard output or a test buffer.

## 🛠️ Step 1: Configure a JSON Logger

Create the handler once during startup and pass the resulting logger to the components that need it. The minimum level below comes from `LOG_LEVEL`; empty or `info` selects `INFO`, while an unrecognized value stops startup instead of silently changing the logging policy. A JSON handler defaults to `INFO` when no level is supplied, but configuring it explicitly makes the service’s behavior visible.

```go
package main

import (
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
)

func parseLevel(raw string) (slog.Level, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", "info":
		return slog.LevelInfo, nil
	case "debug":
		return slog.LevelDebug, nil
	case "warn", "warning":
		return slog.LevelWarn, nil
	case "error":
		return slog.LevelError, nil
	default:
		return 0, fmt.Errorf("unsupported LOG_LEVEL %q", raw)
	}
}

func redact(_ []string, attr slog.Attr) slog.Attr {
	key := strings.ToLower(strings.ReplaceAll(attr.Key, "-", "_"))
	switch key {
	case "authorization", "cookie", "password", "token", "access_token", "refresh_token", "api_key", "secret":
		return slog.String(attr.Key, "[REDACTED]")
	default:
		return attr
	}
}

func newLogger(out io.Writer, rawLevel string) (*slog.Logger, error) {
	level, err := parseLevel(rawLevel)
	if err != nil {
		return nil, err
	}

	handler := slog.NewJSONHandler(out, &slog.HandlerOptions{
		Level:       level,
		ReplaceAttr: redact,
	})
	return slog.New(handler).With("service", "orders"), nil
}

func main() {
	logger, err := newLogger(os.Stdout, os.Getenv("LOG_LEVEL"))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}

	logger.Info("service started")
}
```

The [`NewJSONHandler` and `HandlerOptions` documentation](https://pkg.go.dev/log/slog#NewJSONHandler) describes the JSON output, level filter, and `ReplaceAttr` hook. Keep the redaction hook as defense in depth, not as permission to log entire request or domain objects: it only catches the keys listed, and a secret can still appear inside an error string or under an unexpected field name. Add fields deliberately and keep this policy aligned with the application’s data classification rules.

## 🛠️ Step 2: Separate Stable Attributes from Event Fields

Use `Logger.With` for fields that stay true across many records, such as a service or component name. Put values that describe one event on that event. This distinction keeps records compact and makes common queries predictable.

```go
package main

import "log/slog"

func logOrderAccepted(logger *slog.Logger, orderID string, itemCount int) {
	checkoutLog := logger.With("component", "checkout")
	checkoutLog.Info(
		"order accepted",
		"order_id", orderID,
		"item_count", itemCount,
	)
}
```

Use a consistent key and value type for the same concept across the service: `item_count` should remain an integer, not become a string in another call site. Keep the message short and stable; do not interpolate changing values into it when an attribute would be easier to query. For example, `slog.Info("order accepted", "order_id", id)` is more useful to a collector than `slog.Info(fmt.Sprintf("order %s accepted", id))`.

For values from a few related fields, use a group to make the JSON shape explicit:

```go
package main

import (
	"log/slog"
	"time"
)

func logRequestCompleted(
	logger *slog.Logger,
	method string,
	route string,
	status int,
	duration time.Duration,
) {
	logger.Info(
		"request completed",
		slog.Group("http",
			slog.String("method", method),
			slog.String("route", route),
			slog.Int("status_code", status),
			slog.Duration("duration", duration),
		),
	)
}
```

The route should be a bounded route template such as `/orders/{id}`, not an arbitrary URL containing identifiers or query parameters. Structured fields help with searching, but they do not replace metrics: use a metrics system for rates and distributions, and avoid turning unbounded values into metric labels.

## 🛠️ Step 3: Correlate Events with Request Context

Pass the request context to context-aware logging methods so a custom handler can inspect it if needed. The built-in JSON handler does not automatically copy values from `context.Context` into the record, so attach identifiers you need to query as logger attributes. Obtain the request ID from trusted middleware that generates it or validates an upstream value; do not blindly log an untrusted header.

```go
package main

import (
	"context"
	"log/slog"
)

func logRequestStarted(
	ctx context.Context,
	base *slog.Logger,
	requestID string,
	method string,
	route string,
) {
	requestLog := base.With(
		"request_id", requestID,
		"http.method", method,
		"http.route", route,
	)
	requestLog.InfoContext(ctx, "request started")
}
```

Create the request-scoped logger at the HTTP boundary and pass it to the service handling that request. This avoids a package-global logger that silently lacks request-specific fields. If tracing is enabled, explicitly add trace and span identifiers or use a handler that is designed to extract them; merely passing a context does not make the default handler discover arbitrary context values.

## 🛠️ Step 4: Keep Sensitive Data and Errors Under Control

Treat every attribute as data that may be retained, indexed, and viewed by more people than the application’s primary database. Prefer an allowlist of operational fields over logging full structs, request bodies, headers, cookies, credentials, or user-provided strings. JSON encoding protects the output format from embedded newlines, but it does not make sensitive or excessive data safe to store.

For failures, a stable error category is often more useful than an unrestricted error string:

```go
package main

import (
	"context"
	"log/slog"
)

func logPersistenceFailure(ctx context.Context, logger *slog.Logger) {
	logger.ErrorContext(
		ctx,
		"order persistence failed",
		"error_code", "storage_unavailable",
		"retryable", true,
	)
}
```

An `error` may contain a database statement, connection string, user input, or another secret. Log the raw error only when its contents are controlled and reviewed; otherwise map it to an approved code and retain detailed diagnostics in a protected channel. Redaction hooks are fallible guardrails, so also avoid constructing secret-bearing attributes in the first place.

## 🧪 Step 5: Verify the JSON Record and Common Failure Cases

Test the handler at the output boundary with a buffer. Parsing the emitted JSON and asserting fields checks the format your collector will receive, including the level filter and the redaction hook.

```go
package main

import (
	"bytes"
	"encoding/json"
	"testing"
)

func TestJSONLoggerWritesFilteredAndRedactedRecords(t *testing.T) {
	var out bytes.Buffer
	logger, err := newLogger(&out, "warn")
	if err != nil {
		t.Fatal(err)
	}

	logger.Info("below threshold")
	if out.Len() != 0 {
		t.Fatalf("INFO record should be filtered, got %q", out.String())
	}

	logger.Error("storage unavailable",
		"error_code", "storage_unavailable",
		"token", "test-secret",
	)

	var record map[string]any
	if err := json.Unmarshal(out.Bytes(), &record); err != nil {
		t.Fatalf("parse JSON log record: %v", err)
	}
	for key, want := range map[string]any{
		"level":      "ERROR",
		"msg":        "storage unavailable",
		"service":    "orders",
		"error_code": "storage_unavailable",
		"token":      "[REDACTED]",
	} {
		if record[key] != want {
			t.Errorf("record[%q] = %v, want %v", key, record[key], want)
		}
	}
}
```

Run the test with `go test ./...`. It should pass with one `ERROR` JSON record, no `INFO` record, and the token replaced by `[REDACTED]`. Also cover invalid `LOG_LEVEL` values and any custom fields that may contain sensitive data. Common `slog` mistakes include an unmatched key-value argument, inconsistent field names, using the full request as an attribute, and assuming that a context value automatically appears in a JSON record. Typed constructors such as `slog.String` and `slog.Int` make attribute intent explicit; use `LogAttrs` when profiling shows attribute construction is a hot path, not as a substitute for measuring.

---

## 🏁 Conclusion

The result is one configurable JSON handler, shared service attributes, explicit request correlation, guarded fields, and a test that checks the emitted record. Before deploying it, review the redaction allowlist against the data your handlers can produce and add regression cases for every sensitive field.
