---
title: 'Go Error Handling: Wrapping, Sentinel Errors, and errors.Is/As'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build an error contract that adds useful context while keeping stable categories and typed details inspectable with errors.Is and errors.As.'
thumbnail: '/images/go-error-handling-wrapping-thumbnail.webp'
readingTime: '5 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'error-handling'
    name: 'Error Handling'
    color: 'yellow'
  - id: 'clean-coding'
    name: 'Clean Coding'
    color: 'orange'
---

An error message is useful to a person, but callers also need a dependable way to decide what to do next. In this tutorial, we will build a small item lookup API that adds context to failures without losing their identity, then verify its contract with tests.

## 🌟 Why Error Chains Matter

An error often crosses several layers: a repository reports a lookup failure, a service adds the item ID, and an HTTP handler maps the result to a response. If each layer replaces the error with a string, the caller loses the original cause and must guess from text. Go's error wrapping keeps that cause inspectable while allowing each layer to add context.

The practical distinction is between **classification** and **details**. A sentinel error such as `ErrNotFound` gives callers a stable category. A typed error such as `ValidationError` carries structured information, such as which field failed. Use `errors.Is` for the former and `errors.As` for the latter. The standard wrapping and inspection APIs were introduced in Go 1.13; the [Go 1.13 errors article](https://go.dev/blog/go1.13-errors) explains their design.

## 📋 Prerequisites

- A Go installation with modules enabled and a terminal.
- Basic familiarity with packages, functions, interfaces, and returning `error` values.
- A new directory for the example. It uses only the standard library and does not require third-party dependencies.

## 🛠️ Step 1: Define Stable Error Categories

Start a module and create `catalog.go` in its root:

```bash
mkdir error-handling-demo
cd error-handling-demo
go mod init example.com/error-handling-demo
```

Declare sentinels for conditions callers may reasonably handle. Keep their meaning stable; callers should depend on the exported variable, not its display text.

```go filename="catalog.go"
package catalog

import (
	"context"
	"errors"
	"fmt"
)

var (
	ErrNotFound = errors.New("item not found")
	ErrInvalidID = errors.New("invalid item ID")
)

type Item struct {
	ID   string
	Name string
}

type Repository interface {
	FindByID(context.Context, string) (Item, error)
}

type ValidationError struct {
	Field  string
	Reason string
}

func (e *ValidationError) Error() string {
	return fmt.Sprintf("invalid %s: %s", e.Field, e.Reason)
}

func (e *ValidationError) Unwrap() error {
	return ErrInvalidID
}
```

`ErrNotFound` is a category that repository implementations can return and callers can recognize. `ValidationError` provides more detail, while `Unwrap` also associates it with the broader `ErrInvalidID` category. The error string is for people and logs; program logic will use the error APIs instead.

## 🛠️ Step 2: Wrap Errors at the Layer Boundary

Add the lookup operation to `catalog.go`. It validates the input, delegates storage to the interface, and adds operation context to repository failures:

```go filename="catalog.go"
func GetItem(ctx context.Context, repo Repository, id string) (Item, error) {
	if id == "" {
		return Item{}, &ValidationError{
			Field:  "id",
			Reason: "must not be empty",
		}
	}

	item, err := repo.FindByID(ctx, id)
	if err != nil {
		return Item{}, fmt.Errorf("get item %q: %w", id, err)
	}

	return item, nil
}
```

The `%w` verb makes the returned error wrap `err`; the message gains the operation and identifier, and the cause remains available for inspection. Each layer should add context that helps locate the failure, not repeat the same text. Wrapping is also an API decision: use `%w` when callers should be allowed to depend on the underlying error. If a storage-specific failure must remain private, translate it to a domain error at that boundary instead of exposing it through the chain.

Do not replace `%w` with `%v` when callers need to inspect the cause. `%v` formats the text but does not preserve the error relationship. Conversely, do not wrap an error merely to add the same message again.

## 🛠️ Step 3: Inspect Categories and Structured Details

At the call site, branch on a stable sentinel with `errors.Is` and extract typed information with `errors.As`. In a consuming package, import the module as `catalog` (for example, `import catalog "example.com/error-handling-demo"`); assume `ctx`, `repo`, and `id` are already in scope:

```go
item, err := catalog.GetItem(ctx, repo, id)
if err != nil {
	switch {
	case errors.Is(err, catalog.ErrNotFound):
		// Return the application's not-found response.
	case errors.Is(err, catalog.ErrInvalidID):
		// Return a client-validation response.
	default:
		// Log the full error and return a generic server response.
	}
	return
}

_ = item
```

For a validation response that needs the failing field, use `errors.As`:

```go
var validationErr *catalog.ValidationError
if errors.As(err, &validationErr) {
	log.Printf("invalid %s: %s", validationErr.Field, validationErr.Reason)
}
```

Both functions inspect the error chain, so these checks still work after `GetItem` adds its context. `errors.Is` matches a target error (including the sentinel reached through `Unwrap`); `errors.As` finds the first chain error assignable to the requested type and stores it in the target. The [standard `errors` package documentation](https://pkg.go.dev/errors) describes the chain and target rules.

Avoid `err == ErrNotFound` for errors that may be wrapped: direct equality only checks the returned value itself. Avoid matching `err.Error()` strings as well; wording can change without changing the error contract. Prefer a sentinel for a small stable set of categories and a typed error when callers need structured fields. A sentinel is not a substitute for every possible failure; use ordinary wrapped errors for unexpected details unless callers have a meaningful recovery action. Keep the public surface narrow so internal implementation details do not accidentally become compatibility promises.

## 🛠️ Step 4: Test the Error Contract

Create `catalog_test.go`. The fake repository returns a nested not-found error, which checks that both the repository and service context remain traversable. A second test checks the typed validation detail and its broader category.

```go filename="catalog_test.go"
package catalog

import (
	"context"
	"errors"
	"fmt"
	"testing"
)

type fakeRepository struct {
	item Item
	err  error
}

func (r fakeRepository) FindByID(context.Context, string) (Item, error) {
	return r.item, r.err
}

func TestGetItemPreservesNotFound(t *testing.T) {
	repoErr := fmt.Errorf("query items: %w", ErrNotFound)
	_, err := GetItem(context.Background(), fakeRepository{err: repoErr}, "42")
	if !errors.Is(err, ErrNotFound) {
		t.Fatalf("errors.Is(%v, ErrNotFound) = false", err)
	}
}

func TestGetItemReturnsItem(t *testing.T) {
	want := Item{ID: "42", Name: "Notebook"}
	got, err := GetItem(context.Background(), fakeRepository{item: want}, want.ID)
	if err != nil {
		t.Fatalf("GetItem() error = %v", err)
	}
	if got != want {
		t.Fatalf("GetItem() = %+v, want %+v", got, want)
	}
}

func TestGetItemReturnsTypedValidationError(t *testing.T) {
	_, err := GetItem(context.Background(), fakeRepository{}, "")

	var validationErr *ValidationError
	if !errors.As(err, &validationErr) {
		t.Fatalf("errors.As(%v, *ValidationError) = false", err)
	}
	if validationErr.Field != "id" {
		t.Fatalf("Field = %q, want %q", validationErr.Field, "id")
	}
	if !errors.Is(err, ErrInvalidID) {
		t.Fatalf("errors.Is(%v, ErrInvalidID) = false", err)
	}
}
```

Format and run the package checks:

```bash
gofmt -w catalog.go catalog_test.go
go test ./...
go vet ./...
```

The tests should pass. If the `ErrNotFound` assertion fails, a layer likely discarded the cause or used `%v` instead of `%w`. If the typed assertion fails, verify that the error is a `*ValidationError` and that the `errors.As` target is a pointer to a variable of that type. In application code, preserve context cancellation and other errors when they matter to callers; do not convert every failure into a generic sentinel.

---

## 🏁 Conclusion

Use sentinels for stable, actionable categories, typed errors for structured details, and `%w` only when exposing the underlying cause is part of the contract. The tests demonstrate that both classification and details survive multiple layers. Before production, review each package boundary for accidental exposure of database or infrastructure errors and translate those errors into the intended domain contract.
