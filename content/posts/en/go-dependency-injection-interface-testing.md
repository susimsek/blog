---
title: 'Dependency Injection and Interface Testing in Go'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Build a Go service with a small injected interface, wire an in-memory adapter, and test validation, failures, and cancellation with a fake.'
thumbnail: '/images/go-dependency-injection-interface-testing-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

When a service creates its own database client, tests must deal with that client even when they only need to check business rules. Passing a dependency into the service makes that boundary explicit and lets a test substitute a small fake.

## 🌟 What You Will Build

This tutorial builds a profile lookup service, an in-memory implementation, and tests for successful lookup, input validation, dependency failure, and cancellation. The example uses constructor injection and only the Go standard library. It is a local demonstration, not a database or authentication system.

Go interfaces are satisfied implicitly: a type implements an interface when its method set matches, without declaring that relationship. Define the small interface where it is consumed; do not add an interface for every concrete type. See the [Go interfaces tour](https://go.dev/tour/methods/9) and the [testing package documentation](https://pkg.go.dev/testing).

## 📋 Prerequisites

- Go 1.22 or later, a terminal, and familiarity with packages, methods, and errors.
- An empty working directory outside this repository. No external modules or running services are required.

Create the module and the command directory:

```bash
mkdir go-di-example
cd go-di-example
go mod init example.com/go-di-example
mkdir -p cmd/demo
```

Run the remaining commands from `go-di-example`. The module path in the source must match the one passed to `go mod init`.

## 🛠️ Step 1: Define the Consumer and Its Dependency

Create `service.go` at the module root:

```go filename="service.go"
package profile

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

var ErrInvalidID = errors.New("invalid profile ID")

type Profile struct {
	ID   string
	Name string
}

type Reader interface {
	Find(ctx context.Context, id string) (Profile, error)
}

type Service struct {
	reader Reader
}

func NewService(reader Reader) (*Service, error) {
	if reader == nil {
		return nil, errors.New("profile reader is required")
	}
	return &Service{reader: reader}, nil
}

func (s *Service) Get(ctx context.Context, id string) (Profile, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return Profile{}, ErrInvalidID
	}
	profile, err := s.reader.Find(ctx, id)
	if err != nil {
		return Profile{}, fmt.Errorf("find profile: %w", err)
	}
	return profile, nil
}
```

`NewService` receives the dependency; it does not construct it. `Get` rejects an empty ID before calling the reader, passes the request context through, and wraps reader errors with `%w` so callers can use [`errors.Is`](https://pkg.go.dev/errors#Is). The constructor catches a nil interface, but not an interface containing a typed nil pointer: callers must pass a usable implementation.

## 🛠️ Step 2: Wire a Concrete Adapter

Create `cmd/demo/main.go`. The main package is the composition root: it chooses the adapter and passes it to the service. The adapter checks cancellation before accessing its local map.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"

	profile "example.com/go-di-example"
)

var errNotFound = errors.New("profile not found")

type memoryReader struct {
	profiles map[string]profile.Profile
}

func (r memoryReader) Find(ctx context.Context, id string) (profile.Profile, error) {
	if err := ctx.Err(); err != nil {
		return profile.Profile{}, err
	}
	result, ok := r.profiles[id]
	if !ok {
		return profile.Profile{}, errNotFound
	}
	return result, nil
}

func main() {
	reader := memoryReader{profiles: map[string]profile.Profile{
		"42": {ID: "42", Name: "Ada"},
	}}
	service, err := profile.NewService(reader)
	if err != nil {
		log.Fatal(err)
	}
	result, err := service.Get(context.Background(), " 42 ")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("%s: %s\n", result.ID, result.Name)
}
```

`memoryReader` satisfies `Reader` through its `Find` method. Its map is read-only after construction; concurrent writes would require synchronization. A real database adapter should honor context cancellation and expose a deliberate not-found contract. Resource-owning adapters should be closed by the code that created them, including on error; this in-memory adapter has nothing to close.

## 🧪 Step 3: Test the Boundary with a Fake

Create `service_test.go` at the module root. The fake records calls and returns a configured result or error; it also observes cancellation, like the demo adapter.

```go filename="service_test.go"
package profile

import (
	"context"
	"errors"
	"testing"
)

type fakeReader struct {
	result Profile
	err    error
	calls  int
	gotID  string
}

func (f *fakeReader) Find(ctx context.Context, id string) (Profile, error) {
	f.calls++
	f.gotID = id
	if err := ctx.Err(); err != nil {
		return Profile{}, err
	}
	return f.result, f.err
}

func TestNewServiceRejectsNil(t *testing.T) {
	if _, err := NewService(nil); err == nil {
		t.Fatal("expected an error for a nil reader")
	}
}

func TestServiceGet(t *testing.T) {
	backendErr := errors.New("backend unavailable")
	canceled, cancel := context.WithCancel(context.Background())
	cancel()

	tests := []struct {
		name      string
		ctx       context.Context
		id        string
		fake      fakeReader
		want      Profile
		wantErr   error
		wantCalls int
		wantID    string
	}{
		{name: "success", ctx: context.Background(), id: " 42 ",
			fake: fakeReader{result: Profile{ID: "42", Name: "Ada"}},
			want: Profile{ID: "42", Name: "Ada"}, wantCalls: 1, wantID: "42"},
		{name: "invalid", ctx: context.Background(), id: "  ", wantErr: ErrInvalidID},
		{name: "reader error", ctx: context.Background(), id: "42",
			fake: fakeReader{err: backendErr}, wantErr: backendErr, wantCalls: 1, wantID: "42"},
		{name: "canceled", ctx: canceled, id: "42",
			wantErr: context.Canceled, wantCalls: 1, wantID: "42"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			service, err := NewService(&tc.fake)
			if err != nil {
				t.Fatal(err)
			}
			got, err := service.Get(tc.ctx, tc.id)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("error = %v, want %v", err, tc.wantErr)
			}
			if got != tc.want {
				t.Errorf("profile = %#v, want %#v", got, tc.want)
			}
			if tc.fake.calls != tc.wantCalls || tc.fake.gotID != tc.wantID {
				t.Errorf("reader calls = %d, ID = %q; want %d, %q",
					tc.fake.calls, tc.fake.gotID, tc.wantCalls, tc.wantID)
			}
		})
	}
}
```

The invalid case verifies that the reader is never called. The error and cancellation cases verify the wrapped error with `errors.Is`, not its text. The fake tests service behavior, not the real adapter's storage semantics; add separate integration tests when a database adapter exists. Each subtest owns its fake; this mutable fake is not intended for concurrent use.

## ▶️ Step 4: Run and Clean Up

Run the tests, race detector, and demonstration:

```bash
go test ./...
go test -race ./...
go run ./cmd/demo
```

The tests should pass and the command should print `42: Ada`. The race detector requires a supported platform and C toolchain; see the [race detector requirements](https://go.dev/doc/articles/race_detector). Afterward, leave the directory and remove only the example directory you created if you no longer need it; no server or external resource was started.

For a real service, validate identifiers according to the domain, authenticate and authorize access before returning a profile, protect credentials, and avoid exposing internal errors to clients. Trimming whitespace alone is not a security boundary. Test adapter behavior, cleanup, and cancellation against the actual infrastructure as well.

---

## 🏁 Conclusion

The service now depends on one consumer-owned interface, while the composition root supplies a concrete reader and tests supply a fake. This isolates the service's decisions without pretending that fake-based tests replace integration or security tests.
