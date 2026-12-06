---
title: 'OpenTelemetry in Go Services: Distributed Traces and Metrics'
publishedDate: '2026-07-30'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Instrument a Go HTTP service with OpenTelemetry traces and metrics, propagate W3C trace context, export through OTLP, and shut down providers without losing buffered data.'
thumbnail: '/images/go-opentelemetry-http-service-tracing-metrics-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'monitoring'
    name: 'Monitoring'
    color: 'cyan'
---

When a request crosses several handlers or services, a log line alone rarely shows where time was spent or which operation failed. OpenTelemetry gives a Go service a common way to create traces and measurements, then export them to a collector instead of binding application code to one observability vendor. This tutorial instruments a small HTTP API and verifies both signals locally.

## 🌟 What You’ll Build

The service will create an HTTP server span with `otelhttp`, add a child span around application work, record a request counter and duration histogram, and export through OTLP over gRPC. A W3C `traceparent` header will demonstrate inbound context propagation; a short client example shows how to propagate the same context to another service. The OpenTelemetry [Go instrumentation guide](https://opentelemetry.io/docs/languages/go/instrumentation/) explains providers and manual instrumentation, while the [OTLP exporter guide](https://opentelemetry.io/docs/languages/go/exporters/) covers sending data to an OpenTelemetry Collector.

Traces answer how one operation moved through a system. Metrics aggregate measurements across requests, which makes them useful for rates and latency distributions without storing one time series for every request. Both are emitted by the SDK, but they have different data models and should be queried with the backend suited to each signal.

## 📋 Prerequisites

- A Go toolchain meeting the minimum declared by the resolved OpenTelemetry modules, plus a terminal and `curl`. The sample also uses `errors.Join`, available in the standard library since Go 1.20.
- Docker Compose for the local Collector, or an OTLP/gRPC endpoint reachable at `localhost:4317`.
- Basic familiarity with Go HTTP handlers and environment-specific configuration. The example uses an insecure local OTLP connection only; use TLS and authentication for a remote collector.

## 🛠️ Step 1: Create the Module and Local Collector

Create a module and resolve the OpenTelemetry API, SDK, OTLP exporters, and HTTP instrumentation package. `go get` records the selected module versions in `go.mod` and `go.sum`; commit those files in a real application so builds use the same dependency graph.

```bash
mkdir otel-http-demo
cd otel-http-demo
go mod init example.com/otel-http-demo
go get go.opentelemetry.io/otel go.opentelemetry.io/otel/sdk \
  go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc \
  go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetricgrpc \
  go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp
```

Save this as `otel-collector.yaml`. It receives OTLP/gRPC on the standard local port and prints the received trace and metric records to its own log. Pin the Collector image to a release approved by your environment rather than relying on a moving `latest` tag.

```yaml
receivers:
  otlp:
    protocols:
      grpc:
        endpoint: 0.0.0.0:4317
exporters:
  debug:
    verbosity: detailed
service:
  pipelines:
    traces:
      receivers: [otlp]
      exporters: [debug]
    metrics:
      receivers: [otlp]
      exporters: [debug]
```

Save this as `compose.yaml`, using a Collector image tag your team has tested:

```yaml
services:
  otel-collector:
    image: otel/opentelemetry-collector-contrib:0.120.0
    command: ['--config=/etc/otelcol-contrib/config.yaml']
    volumes:
      - ./otel-collector.yaml:/etc/otelcol-contrib/config.yaml:ro
    ports:
      - '4317:4317'
```

Start the receiver before the application:

```bash
docker compose up -d
```

The Collector should stay running and listen on port `4317`. If the port is already used, change the host-side mapping and set the matching endpoint in the Go exporters below.

## 🛠️ Step 2: Add Trace and Metric Instrumentation

Create `main.go`. The setup assigns a stable service identity, registers both providers globally, and chooses W3C Trace Context plus Baggage propagation. The request middleware extracts incoming trace context; the child span and measurements use the context passed to the handler.

```go
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetricgrpc"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracegrpc"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/propagation"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
)

func setupTelemetry(ctx context.Context) (func(context.Context) error, error) {
	res, err := resource.New(ctx, resource.WithAttributes(
		attribute.String("service.name", "catalog-api"),
		attribute.String("service.version", "1.0.0"),
	))
	if err != nil {
		return nil, fmt.Errorf("create telemetry resource: %w", err)
	}

	traceExporter, err := otlptracegrpc.New(ctx,
		otlptracegrpc.WithEndpoint("localhost:4317"),
		otlptracegrpc.WithInsecure(),
	)
	if err != nil {
		return nil, fmt.Errorf("create OTLP trace exporter: %w", err)
	}
	metricExporter, err := otlpmetricgrpc.New(ctx,
		otlpmetricgrpc.WithEndpoint("localhost:4317"),
		otlpmetricgrpc.WithInsecure(),
	)
	if err != nil {
		_ = traceExporter.Shutdown(ctx)
		return nil, fmt.Errorf("create OTLP metric exporter: %w", err)
	}

	tracerProvider := sdktrace.NewTracerProvider(
		sdktrace.WithResource(res),
		sdktrace.WithBatcher(traceExporter),
		sdktrace.WithSampler(sdktrace.ParentBased(sdktrace.TraceIDRatioBased(0.1))),
	)
	meterProvider := sdkmetric.NewMeterProvider(
		sdkmetric.WithResource(res),
		sdkmetric.WithReader(sdkmetric.NewPeriodicReader(
			metricExporter,
			sdkmetric.WithInterval(10*time.Second),
		)),
	)
	otel.SetTracerProvider(tracerProvider)
	otel.SetMeterProvider(meterProvider)
	otel.SetTextMapPropagator(propagation.NewCompositeTextMapPropagator(
		propagation.TraceContext{},
		propagation.Baggage{},
	))

	return func(ctx context.Context) error {
		return errors.Join(meterProvider.Shutdown(ctx), tracerProvider.Shutdown(ctx))
	}, nil
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	shutdownTelemetry, err := setupTelemetry(ctx)
	if err != nil {
		log.Fatal(err)
	}

	meter := otel.Meter("catalog-api")
	requestCount, err := meter.Int64Counter("app.http.server.requests",
		metric.WithDescription("Number of requests handled by the hello route"))
	if err != nil {
		log.Fatal(err)
	}
	requestDuration, err := meter.Float64Histogram("app.http.server.duration",
		metric.WithUnit("s"), metric.WithDescription("Time spent handling hello requests"))
	if err != nil {
		log.Fatal(err)
	}
	tracer := otel.Tracer("catalog-api")

	mux := http.NewServeMux()
	mux.Handle("/hello", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()
		status := http.StatusOK
		ctx, span := tracer.Start(r.Context(), "catalog.lookup")
		defer func() {
			attrs := metric.WithAttributes(
				attribute.String("http.route", "/hello"),
				attribute.String("http.request.method", r.Method),
				attribute.Int("http.response.status_code", status),
			)
			requestCount.Add(ctx, 1, attrs)
			requestDuration.Record(ctx, time.Since(started).Seconds(), attrs)
			span.End()
		}()
		span.SetAttributes(attribute.String("catalog.operation", "lookup"))
		if r.URL.Query().Get("fail") == "1" {
			status = http.StatusInternalServerError
			err := errors.New("simulated lookup failure")
			span.RecordError(err)
			span.SetStatus(codes.Error, "lookup failed")
			http.Error(w, "lookup failed", status)
			return
		}
		_, _ = fmt.Fprintln(w, "hello from catalog-api")
	}))
	mux.HandleFunc("/dependency", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = fmt.Fprintln(w, "dependency ok")
	})

	server := &http.Server{
		Addr: ":8080", Handler: otelhttp.NewHandler(mux, "catalog-api"),
		ReadHeaderTimeout: 5 * time.Second,
	}
	serverErr := make(chan error, 1)
	go func() { serverErr <- server.ListenAndServe() }()
	log.Println("listening on :8080")

	select {
	case <-ctx.Done():
	case err := <-serverErr:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Printf("HTTP server stopped: %v", err)
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("HTTP shutdown: %v", err)
	}
	cancel()
	flushCtx, cancelFlush := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancelFlush()
	if err := shutdownTelemetry(flushCtx); err != nil {
		log.Printf("telemetry shutdown: %v", err)
	}
}
```

Format and run the service:

```bash
gofmt -w main.go
go mod tidy
go run .
```

The server logs `listening on :8080`. `otelhttp.NewHandler` creates the server-side span and extracts the configured propagators. The handler adds `catalog.lookup` as a child span, records errors with an error status, and emits a counter and duration histogram. The `http.route` label is a fixed route template, not the raw URL path.

## 🧪 Step 3: Propagate Context to an Outgoing HTTP Call

Automatic server instrumentation handles incoming requests. For outgoing calls, wrap the client's transport and build the request with the current context so the client span is a child of the active operation and the propagator injects trace headers:

```go
client := &http.Client{Transport: otelhttp.NewTransport(http.DefaultTransport)}
req, err := http.NewRequestWithContext(ctx, http.MethodGet, dependencyURL, nil)
if err != nil {
	return err
}
resp, err := client.Do(req)
if err != nil {
	return err
}
defer resp.Body.Close()
```

Read or drain the response body before returning a reused connection to the pool. If the receiving service also uses OpenTelemetry HTTP instrumentation, its server span should continue the same trace. The [otelhttp package documentation](https://pkg.go.dev/go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp) describes its handler and transport wrappers. Do not put credentials or personal data in baggage: propagation sends it across service boundaries.

## 🧪 Step 4: Generate and Inspect Both Signals

With the server running, send an ordinary request and one request carrying a sampled W3C parent:

```bash
curl -i http://localhost:8080/hello
curl -i -H 'traceparent: 00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01' \
  http://localhost:8080/hello
curl -i 'http://localhost:8080/hello?fail=1'
docker compose logs -f otel-collector
```

The first two calls return `hello from catalog-api`; the third returns HTTP 500 with `lookup failed`. Collector output should include resource attributes such as `service.name: catalog-api`, the server and `catalog.lookup` spans, and the counter/histogram after the periodic export interval. The supplied `traceparent` has its sampled flag set, so the parent-based sampler keeps its trace. Without a sampled incoming parent, the configured root ratio keeps approximately one in ten traces. Metrics remain independent of trace sampling.

Stop the Go process with Ctrl+C after a metric export has appeared. The signal handler first drains HTTP requests, then calls both provider shutdown methods with a deadline. The batch span processor and periodic metric reader flush pending data during shutdown; a process that exits without provider shutdown can lose buffered telemetry. The Collector's `debug` exporter is for this local check, not durable storage or production alerting.

## 🛠️ Step 5: Keep Sampling and Metric Cardinality Deliberate

The ratio in `TraceIDRatioBased(0.1)` is an example, not a universal target. Parent-based sampling respects a trace decision made upstream, which keeps sampled distributed traces connected across services. Choose a root sampling policy from traffic volume, storage limits, and the traces needed for diagnosis; check how your backend treats unsampled traces before reducing the rate. Sampling traces does not reduce metric volume.

Metric attributes define time-series dimensions. The example uses a bounded route, method, and status code. Never label a metric with raw paths containing IDs, user or session identifiers, query strings, or arbitrary error text: each distinct value can create another series. Keep detailed, request-specific context in traces, redact sensitive values, and check the SDK's cardinality-limit behavior and your backend's series budget. OpenTelemetry documents [trace sampling](https://opentelemetry.io/docs/specs/otel/trace/sdk/#sampling) and [metric cardinality limits](https://opentelemetry.io/docs/specs/otel/metrics/sdk/#cardinality-limits) separately because they control different costs.

---

## 🏁 Conclusion

This service now connects incoming context, server and application spans, bounded request metrics, OTLP export, and a deadline-bound shutdown in one small Go process. Before production, the next step is to secure the Collector connection, export to your chosen trace and metric backends, and test queue capacity, sampling, and shutdown behavior under representative load.
