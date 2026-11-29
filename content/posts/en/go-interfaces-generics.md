---
title: 'Go Interfaces and Generics: Design Reusable APIs'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Learn when Go interfaces or generics fit an API, then build a typed batch validator and duplicate-safe index with tests, context cancellation, and clear error contracts.'
thumbnail: '/images/go-interfaces-generics-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'generics'
    name: 'Generics'
    color: 'pink'
  - id: 'clean-coding'
    name: 'Clean Coding'
    color: 'orange'
---

Reusable APIs in Go do not need to hide their types behind `any` or grow a large abstraction framework. Interfaces are useful when callers need to swap behavior; generics help when the same operation should preserve different concrete types. We will combine the two in a small product-validation package and test its failure contracts.

## 🌟 Start with behavior, generalize the algorithm

An interface describes an operation a value can perform. A type parameter describes a type that an algorithm can carry through without knowing its concrete form. That distinction is more useful than treating interfaces and generics as competing ways to achieve reuse.

For example, a batch validator may need different rules for products, users, or import rows, while its loop and error handling stay the same. The validator is behavior, so make it an interface; the item type varies without changing the algorithm, so make it a type parameter. The Go team's [guidance on when to use generics](https://go.dev/blog/when-generics) recommends starting with concrete code and adding type parameters when a genuinely type-independent operation emerges.

## 📋 Prerequisites

- Go 1.18 or later, because this article uses type parameters.
- Familiarity with methods, interfaces, slices, maps, and `errors.Is`.
- A module directory where you can add the three example files and run `go test ./...`.

The code uses only the standard library. The [official Go generics tutorial](https://go.dev/doc/tutorial/generics) is a useful companion for type inference, constraints, and the mechanics of declaring type parameters.

## 🛠️ Step 1: Define a small behavioral contract

Place the reusable API in a package such as `catalog`. A generic interface lets each implementation validate one concrete item type while the caller remains statically typed.

```go
// validator.go
package catalog

import (
	"context"
	"errors"
	"fmt"
)

type Validator[T any] interface {
	Validate(context.Context, T) error
}

var ErrDuplicateKey = errors.New("duplicate key")

func ValidateAll[T any](ctx context.Context, validator Validator[T], items []T) error {
	for i, item := range items {
		if err := ctx.Err(); err != nil {
			return fmt.Errorf("validate item %d: %w", i, err)
		}
		if err := validator.Validate(ctx, item); err != nil {
			return fmt.Errorf("validate item %d: %w", i, err)
		}
	}
	return nil
}
```

`ValidateAll` does not know product rules. It accepts any implementation of `Validator[T]`, checks cancellation before each call, and stops at the first failure. Wrapping with `%w` keeps the item position in the message while allowing callers to inspect the underlying cause with `errors.Is` or `errors.As`.

The generic interface is justified when callers need named, interchangeable validators, such as a production implementation and a test double. If the only customization is one local operation, a function parameter like `func(context.Context, T) error` may be simpler; define the narrowest contract the package actually needs.

## 🛠️ Step 2: Generalize a type-independent operation

An index builder has the same logic for products, accounts, or any other slice element. Only the item and key types vary. Since map keys must be comparable, constrain `K` accordingly; `T` needs no further constraint.

```go
func IndexBy[T any, K comparable](items []T, key func(T) K) (map[K]T, error) {
	if key == nil {
		return nil, errors.New("key function is nil")
	}

	indexed := make(map[K]T, len(items))
	for i, item := range items {
		k := key(item)
		if _, exists := indexed[k]; exists {
			return nil, fmt.Errorf("%w at item %d: %v", ErrDuplicateKey, i, k)
		}
		indexed[k] = item
	}
	return indexed, nil
}
```

This function rejects a collision instead of silently overwriting an earlier item. Its error wraps `ErrDuplicateKey`, so callers can branch on the error without parsing text. The returned map has no iteration-order guarantee, just like any Go map. Using a key function rather than requiring a `Key` method also lets callers index third-party or built-in types without changing those types.

## 🛠️ Step 3: Implement validation for a concrete type

Keep domain checks specific and make the generic contract do only the repetition. Storing prices as integer cents also avoids binary floating-point rounding in this example.

```go
// product.go
package catalog

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

type Product struct {
	SKU        string
	PriceCents int64
}

var ErrInvalidProduct = errors.New("invalid product")

type ProductValidator struct{}

func (ProductValidator) Validate(ctx context.Context, product Product) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if strings.TrimSpace(product.SKU) == "" {
		return fmt.Errorf("%w: SKU is required", ErrInvalidProduct)
	}
	if product.PriceCents < 0 {
		return fmt.Errorf("%w: price cannot be negative", ErrInvalidProduct)
	}
	return nil
}
```

`ProductValidator` satisfies `Validator[Product]` implicitly; Go requires no `implements` declaration. A database-backed or policy-based validator can satisfy the same contract while the batch loop remains unchanged. Implementations that perform I/O should honor the supplied context in their own operations, not only rely on the outer loop's cancellation check.

## 🧪 Step 4: Connect the API and test its guarantees

The call site gets type inference from `[]Product`, so there is no cast or explicit type argument. Validate before indexing, then handle duplicate SKUs as a distinct domain failure.

```go
products := []Product{
	{SKU: "BK-101", PriceCents: 1299},
	{SKU: "BK-205", PriceCents: 2499},
}

if err := ValidateAll(ctx, ProductValidator{}, products); err != nil {
	return err
}

bySKU, err := IndexBy(products, func(product Product) string {
	return product.SKU
})
if err != nil {
	return err
}
```

Tests should check both the useful error context and the stable error identity. For example, put the following in `validator_test.go` in the same package:

```go
package catalog

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestValidateAllWrapsItemAndCause(t *testing.T) {
	products := []Product{
		{SKU: "BK-101", PriceCents: 1299},
		{SKU: " ", PriceCents: 500},
	}

	err := ValidateAll(context.Background(), ProductValidator{}, products)
	if !errors.Is(err, ErrInvalidProduct) {
		t.Fatalf("ValidateAll() error = %v, want ErrInvalidProduct", err)
	}
	if !strings.Contains(err.Error(), "item 1") {
		t.Fatalf("ValidateAll() error = %v, want item index", err)
	}
}

func TestIndexByRejectsDuplicateKeys(t *testing.T) {
	products := []Product{{SKU: "BK-101"}, {SKU: "BK-101"}}
	_, err := IndexBy(products, func(product Product) string { return product.SKU })
	if !errors.Is(err, ErrDuplicateKey) {
		t.Fatalf("IndexBy() error = %v, want ErrDuplicateKey", err)
	}
}

func TestValidateAllHonorsCanceledContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	err := ValidateAll(ctx, ProductValidator{}, []Product{{SKU: "BK-101"}})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("ValidateAll() error = %v, want context.Canceled", err)
	}
}
```

Run `go test ./...` from the module root. All three tests should pass. A common mistake is to accept `any` and recover the real type with assertions; that moves type errors from compile time to runtime and weakens this API. Also remember that `comparable` is a language constraint, not a promise of useful business-key semantics: for example, floating-point `NaN` values do not compare equal, so they are poor map keys when callers expect reliable lookup or duplicate detection.

---

## 🏁 Conclusion

The validator interface isolates behavior, while type parameters let one batch algorithm and one indexing helper preserve each caller's concrete types. The API reports cancellation and duplicate keys explicitly, with wrapped errors that remain inspectable. Before using this pattern for persisted data, add storage-level uniqueness constraints and tests for concurrent writes; an in-memory check alone cannot prevent races between requests.
