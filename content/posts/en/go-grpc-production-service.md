---
title: 'Build a Production-Ready gRPC Service in Go: Protobuf, Deadlines, Interceptors, and Health Checks'
publishedDate: '2026-11-30'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-04'
summary: 'Build and test a small Go gRPC service with generated Protobuf code, propagated deadlines, structured unary logging, standard health checks, and graceful shutdown.'
thumbnail: '/images/go-grpc-production-service-thumbnail.webp'
readingTime: '14 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'grpc'
    name: 'gRPC'
    color: 'cyan'
  - id: 'reliability'
    name: 'Reliability'
    color: 'green'
---

A gRPC server can be easy to start and still be difficult to operate: calls may wait forever, request work may outlive a disconnected client, and a process can drop in-flight requests during deployment. This tutorial builds a small Go service with generated Protobuf code and adds the lifecycle controls that make the example a sound starting point for a real service.

## 🌟 What You'll Build

The service exposes one unary `Greet` RPC. A generated client calls it with a deadline; a server interceptor records the method, duration, and gRPC status without logging request contents. The server also exposes the standard gRPC health API, observes operating-system shutdown signals, and drains active calls before exiting. A `bufconn` test verifies both the health status and cancellation propagation without opening a TCP port.

The example binds to loopback and uses insecure transport credentials only for local development. Before exposing it to another machine or network, configure TLS or mutual TLS and authenticate callers.

## 📋 Prerequisites

- Go 1.27 or a compatible recent Go release, plus `protoc` version 3.
- The Go Protobuf and gRPC code-generation plugins, installed in a directory on `PATH`.
- A terminal with two sessions for running the server and client.

The official [gRPC-Go quick start](https://grpc.io/docs/languages/go/quickstart/) documents the current compiler and plugin installation steps. The code below uses the official generated-code workflow and APIs; pin compiler and plugin versions in your build pipeline so regeneration is reproducible.

## 🛠️ Step 1: Create the Module and Service Contract

Start with a Go module and a versioned Protobuf package. Keeping the `.proto` package stable is important because it becomes part of the RPC method's fully qualified name.

```bash
mkdir go-grpc-production-service
cd go-grpc-production-service
go mod init example.com/greeter
mkdir -p proto/greeter/v1 internal/greeter cmd/server cmd/client
```

Define the wire contract in `greeter.proto`. Field numbers are part of the serialized format; once released, do not reuse a removed field number for a different meaning.

```proto filename="greeter.proto"
syntax = "proto3";

package greeter.v1;

option go_package = "example.com/greeter/proto/greeter/v1;greeterv1";

service Greeter {
  rpc Greet(GreetRequest) returns (GreetResponse);
}

message GreetRequest {
  string name = 1;
}

message GreetResponse {
  string message = 1;
}
```

The Go import path in `go_package` matches the module and directory layout. The versioned package name gives future incompatible contract changes a place to live without silently changing `greeter.v1`.

## 🛠️ Step 2: Generate the Go Stubs

Install the two official Go plugins. `protoc-gen-go` generates message types, while `protoc-gen-go-grpc` generates the client and server interfaces.

```bash
go install google.golang.org/protobuf/cmd/protoc-gen-go@latest
go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@latest
export PATH="$PATH:$(go env GOPATH)/bin"
protoc --version
```

From the module root, generate source-relative files and add the runtime modules:

```bash
protoc \
  --go_out=. --go_opt=paths=source_relative \
  --go-grpc_out=. --go-grpc_opt=paths=source_relative \
  proto/greeter/v1/greeter.proto
go get google.golang.org/grpc google.golang.org/protobuf
go mod tidy
```

Generation creates `greeter.pb.go` and `greeter_grpc.pb.go` beside the contract. The first contains Protobuf messages; the second contains the RPC client and server APIs. Commit the resulting `go.mod` and `go.sum` in a real project, and run the same pinned generator versions in CI. See the official [Go generated-code reference](https://grpc.io/docs/languages/go/generated-code/).

## 🛠️ Step 3: Implement a Cancellation-Aware Service

The handler validates input, delegates work with the incoming context, and maps failures to stable gRPC status codes. The lookup function stands in for a database or downstream RPC; it deliberately accepts `context.Context` so that request cancellation can stop the work.

```go filename="server.go"
package greeter

import (
	"context"
	"strings"

	greeterv1 "example.com/greeter/proto/greeter/v1"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
)

type LookupFunc func(context.Context, string) (string, error)

type Server struct {
	greeterv1.UnimplementedGreeterServer
	lookup LookupFunc
}

func NewServer(lookup LookupFunc) *Server {
	return &Server{lookup: lookup}
}

func (s *Server) Greet(ctx context.Context, req *greeterv1.GreetRequest) (*greeterv1.GreetResponse, error) {
	name := strings.TrimSpace(req.GetName())
	if name == "" {
		return nil, status.Error(codes.InvalidArgument, "name is required")
	}
	if s.lookup == nil {
		return nil, status.Error(codes.Unavailable, "greeting lookup is not configured")
	}

	message, err := s.lookup(ctx, name)
	if err != nil {
		if ctx.Err() != nil {
			return nil, status.FromContextError(ctx.Err()).Err()
		}
		return nil, status.Error(codes.Internal, "greeting lookup failed")
	}

	return &greeterv1.GreetResponse{Message: message}, nil
}
```

Returning a generic internal error avoids leaking database or dependency details to the caller; record diagnostic details in your internal telemetry instead. In Go, pass the handler's `ctx` to downstream gRPC calls and context-aware storage methods. gRPC-Go propagates the remaining deadline on outgoing RPCs, so each dependency gets the caller's actual remaining budget rather than a fresh timeout. See [deadlines](https://grpc.io/docs/guides/deadlines/) and [cancellation](https://grpc.io/docs/guides/cancellation/).

## 🛠️ Step 4: Add Logging, Health, and Graceful Shutdown

The unary interceptor logs only operational fields. The health service reports both overall server status and the fully qualified service name. On `SIGINT` or `SIGTERM`, the process first reports `NOT_SERVING`, then gives active RPCs up to ten seconds to finish before forcing a stop.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"syscall"
	"time"

	"example.com/greeter/internal/greeter"
	greeterv1 "example.com/greeter/proto/greeter/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"
)

const serviceName = "greeter.v1.Greeter"

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	listener, err := net.Listen("tcp", "127.0.0.1:50051")
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}

	grpcServer := grpc.NewServer(grpc.UnaryInterceptor(loggingInterceptor))
	greeterv1.RegisterGreeterServer(grpcServer, greeter.NewServer(lookupGreeting))

	healthServer := health.NewServer()
	healthpb.RegisterHealthServer(grpcServer, healthServer)
	healthServer.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
	healthServer.SetServingStatus(serviceName, healthpb.HealthCheckResponse_SERVING)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	serveErr := make(chan error, 1)
	go func() {
		serveErr <- grpcServer.Serve(listener)
	}()
	log.Printf("gRPC server listening on %s", listener.Addr())

	select {
	case err := <-serveErr:
		if err != nil && !errors.Is(err, grpc.ErrServerStopped) {
			return fmt.Errorf("serve: %w", err)
		}
		return nil
	case <-ctx.Done():
	}

	healthServer.SetServingStatus("", healthpb.HealthCheckResponse_NOT_SERVING)
	healthServer.SetServingStatus(serviceName, healthpb.HealthCheckResponse_NOT_SERVING)
	log.Print("draining gRPC requests")

	gracefulDone := make(chan struct{})
	go func() {
		grpcServer.GracefulStop()
		close(gracefulDone)
	}()

	shutdownTimer := time.NewTimer(10 * time.Second)
	defer shutdownTimer.Stop()
	select {
	case <-gracefulDone:
		log.Print("gRPC server stopped gracefully")
	case <-shutdownTimer.C:
		log.Print("graceful shutdown timed out; forcing stop")
		grpcServer.Stop()
		<-gracefulDone
	}

	return nil
}

func loggingInterceptor(ctx context.Context, req any, info *grpc.UnaryServerInfo, handler grpc.UnaryHandler) (any, error) {
	started := time.Now()
	response, err := handler(ctx, req)
	log.Printf("rpc method=%s code=%s duration=%s", info.FullMethod, status.Code(err), time.Since(started))
	return response, err
}

func lookupGreeting(ctx context.Context, name string) (string, error) {
	// This delay stands in for context-aware I/O such as a database query.
	timer := time.NewTimer(25 * time.Millisecond)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return "", ctx.Err()
	case <-timer.C:
		return "Hello, " + name, nil
	}
}
```

`GracefulStop` waits for in-flight RPCs, so the timer is essential: without a fallback to `Stop`, one stuck handler could hold process termination indefinitely. Health status is application-owned; update it when required dependencies become unavailable, not only when the listener starts. The health API supports both unary `Check` calls and streaming `Watch` updates, as described in the [health-checking guide](https://grpc.io/docs/guides/health-checking/). For production, replace the local insecure listener with TLS credentials and the timer-backed lookup with a real dependency call that receives `ctx`. See [interceptors](https://grpc.io/docs/guides/interceptors/) and [graceful shutdown](https://grpc.io/docs/guides/server-graceful-stop/).

## 🛠️ Step 5: Build a Deadline-Bounded Client

`grpc.NewClient` creates a managed client connection; it does not make the RPC itself synchronous. Give each RPC an explicit, realistic deadline and always call the returned cancellation function to release resources.

```go filename="main.go"
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"time"

	greeterv1 "example.com/greeter/proto/greeter/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	name := flag.String("name", "world", "name to greet")
	timeout := flag.Duration("timeout", time.Second, "maximum time for the Greet RPC")
	flag.Parse()

	conn, err := grpc.NewClient(
		"127.0.0.1:50051",
		grpc.WithTransportCredentials(insecure.NewCredentials()),
	)
	if err != nil {
		return fmt.Errorf("create gRPC client: %w", err)
	}
	defer conn.Close()

	healthCtx, cancelHealth := context.WithTimeout(context.Background(), time.Second)
	healthReply, err := healthpb.NewHealthClient(conn).Check(healthCtx, &healthpb.HealthCheckRequest{
		Service: "greeter.v1.Greeter",
	})
	cancelHealth()
	if err != nil {
		return fmt.Errorf("health check: %w", err)
	}
	if healthReply.GetStatus() != healthpb.HealthCheckResponse_SERVING {
		return fmt.Errorf("service is not serving: %s", healthReply.GetStatus())
	}
	fmt.Printf("health=%s\n", healthReply.GetStatus())

	ctx, cancel := context.WithTimeout(context.Background(), *timeout)
	defer cancel()
	response, err := greeterv1.NewGreeterClient(conn).Greet(ctx, &greeterv1.GreetRequest{Name: *name})
	if err != nil {
		if status.Code(err) == codes.DeadlineExceeded {
			return fmt.Errorf("greet RPC exceeded its deadline: %w", err)
		}
		return fmt.Errorf("greet RPC: %w", err)
	}

	fmt.Println(response.GetMessage())
	return nil
}
```

The insecure transport credential is acceptable here only because the server listens on loopback. Do not reuse it for a remotely reachable service. A short client deadline bounds the complete RPC, including network and server work; it is not a guarantee that the operation itself will be rolled back if it already caused a side effect.

## 🧪 Step 6: Test the RPC, Health, and Deadline Behavior

`bufconn` runs an in-memory listener with the real gRPC server and generated client. The timeout test waits until the handler has started before letting the caller's deadline expire, then checks that cancellation reached the service callback.

```go filename="server_test.go"
package greeter

import (
	"context"
	"net"
	"testing"
	"time"

	greeterv1 "example.com/greeter/proto/greeter/v1"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/health"
	healthpb "google.golang.org/grpc/health/grpc_health_v1"
	"google.golang.org/grpc/status"
	"google.golang.org/grpc/test/bufconn"
)

const testServiceName = "greeter.v1.Greeter"

func startTestClients(t *testing.T, lookup LookupFunc) (greeterv1.GreeterClient, healthpb.HealthClient) {
	t.Helper()

	listener := bufconn.Listen(1024 * 1024)
	grpcServer := grpc.NewServer()
	greeterv1.RegisterGreeterServer(grpcServer, NewServer(lookup))
	healthServer := health.NewServer()
	healthServer.SetServingStatus("", healthpb.HealthCheckResponse_SERVING)
	healthServer.SetServingStatus(testServiceName, healthpb.HealthCheckResponse_SERVING)
	healthpb.RegisterHealthServer(grpcServer, healthServer)

	go func() {
		_ = grpcServer.Serve(listener)
	}()

	conn, err := grpc.NewClient(
		"passthrough:///bufnet",
		grpc.WithContextDialer(func(ctx context.Context, _ string) (net.Conn, error) {
			return listener.DialContext(ctx)
		}),
		grpc.WithTransportCredentials(insecure.NewCredentials()),
	)
	if err != nil {
		grpcServer.Stop()
		_ = listener.Close()
		t.Fatalf("create in-memory gRPC client: %v", err)
	}

	t.Cleanup(func() {
		_ = conn.Close()
		grpcServer.Stop()
		_ = listener.Close()
	})

	return greeterv1.NewGreeterClient(conn), healthpb.NewHealthClient(conn)
}

func TestGreet(t *testing.T) {
	client, _ := startTestClients(t, func(_ context.Context, name string) (string, error) {
		return "Hello, " + name, nil
	})

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	response, err := client.Greet(ctx, &greeterv1.GreetRequest{Name: "Ada"})
	if err != nil {
		t.Fatalf("Greet() error = %v", err)
	}
	if got, want := response.GetMessage(), "Hello, Ada"; got != want {
		t.Fatalf("Greet() message = %q, want %q", got, want)
	}
}

func TestHealthCheck(t *testing.T) {
	_, client := startTestClients(t, func(_ context.Context, name string) (string, error) {
		return "Hello, " + name, nil
	})

	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	response, err := client.Check(ctx, &healthpb.HealthCheckRequest{Service: testServiceName})
	if err != nil {
		t.Fatalf("Health Check() error = %v", err)
	}
	if got := response.GetStatus(); got != healthpb.HealthCheckResponse_SERVING {
		t.Fatalf("health status = %s, want SERVING", got)
	}
}

func TestDeadlineCancelsLookup(t *testing.T) {
	started := make(chan struct{})
	cancelled := make(chan struct{})
	client, _ := startTestClients(t, func(ctx context.Context, _ string) (string, error) {
		close(started)
		<-ctx.Done()
		close(cancelled)
		return "", ctx.Err()
	})

	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()
	result := make(chan error, 1)
	go func() {
		_, err := client.Greet(ctx, &greeterv1.GreetRequest{Name: "Ada"})
		result <- err
	}()

	select {
	case <-started:
	case <-time.After(time.Second):
		t.Fatal("server handler did not start")
	}

	select {
	case err := <-result:
		if got := status.Code(err); got != codes.DeadlineExceeded {
			t.Fatalf("Greet() status = %s, want %s (err: %v)", got, codes.DeadlineExceeded, err)
		}
	case <-time.After(time.Second):
		t.Fatal("Greet() did not return after the deadline")
	}

	select {
	case <-cancelled:
	case <-time.After(time.Second):
		t.Fatal("deadline cancellation did not reach the lookup")
	}
}
```

Run the tests and race detector:

```bash
go test ./...
go test -race ./...
```

Expected result: the service and health tests pass, and the deadline test receives `DeadlineExceeded` while its in-flight lookup observes `ctx.Done()`. `bufconn` avoids flaky port allocation and exercises the same generated RPC path used by a network client. See the [`bufconn` package](https://pkg.go.dev/google.golang.org/grpc/test/bufconn) and the [gRPC status package](https://pkg.go.dev/google.golang.org/grpc/status).

## ▶️ Step 7: Run the Service End to End

Start the server in one terminal. It reports its loopback listener and remains active until it receives a termination signal.

```bash
go run ./cmd/server
```

Run the client from another terminal:

```bash
go run ./cmd/client -name=Ada -timeout=1s
```

Expected output:

```text
health=SERVING
Hello, Ada
```

The sample lookup waits 25 milliseconds to model cancellable I/O. A deadline shorter than that should fail with the `DeadlineExceeded` code:

```bash
go run ./cmd/client -name=Ada -timeout=5ms
```

Stop the server with `Ctrl+C`. It changes the health status to `NOT_SERVING`, stops accepting new RPCs, and waits for active handlers. The ten-second limit then forces termination if a handler does not finish.

---

## 🏁 Conclusion

This service combines generated Protobuf contracts with explicit client deadlines, context-aware server work, a low-noise unary interceptor, standard health reporting, graceful shutdown, and in-memory RPC tests. Before production, replace the simulated lookup, enable TLS and caller authentication, pin both code generators, and connect health status to the service's real dependencies.
