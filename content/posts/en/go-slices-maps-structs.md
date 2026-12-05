---
title: 'Go Slices, Maps, and Structs: Build a Small Contact Book'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Learn how Go arrays, slices, and maps differ, then build and test a small contact book with structs, safe map initialization, and predictable output.'
thumbnail: '/images/go-slices-maps-structs-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

Arrays, slices, maps, and structs are enough to model many everyday Go programs. This tutorial compares their behavior and uses them to build a small contact book whose output and tests are predictable.

## 🌟 Choose the right Go data structure

An array has a fixed length that is part of its type. A slice is a flexible view over an array, while a map stores values by key. A struct groups related fields into one named value. Knowing these differences helps prevent accidental slice sharing and writes to an uninitialized map.

We will build a contact book keyed by email, normalize input, reject duplicate addresses, and return contacts in a stable order. The complete example uses only the Go standard library.

## 📋 Prerequisites

- Go 1.20 or later installed and available as `go` in your terminal.
- A terminal where you can create a project directory and run Go commands.
- Basic familiarity with variables, functions, and `if` statements. No third-party packages are needed.

The [Go language specification](https://go.dev/ref/spec) is the authoritative reference for arrays, slices, maps, and structs. The [Go slices introduction](https://go.dev/blog/slices-intro) is also useful for understanding how a slice describes a segment of an underlying array.

## 🛠️ Step 1: Create a module and compare arrays with slices

Create a project directory and initialize a Go module. The module path below is local to this tutorial; replace it with your repository path if you publish the project.

```bash
mkdir go-slices-maps
cd go-slices-maps
go mod init example.com/go-slices-maps
```

Expected result: Go creates a `go.mod` file and reports `creating new go.mod: module example.com/go-slices-maps`.

An array declaration includes its length, so `[3]string` and `[4]string` are different types. A slice has a length and a capacity, and its zero value is `nil`. You can append to a nil slice without initializing it first:

```go
var tasks []string
tasks = append(tasks, "write", "review")
fmt.Println(len(tasks)) // 2
```

`len` reports the number of elements available through the slice. `cap` reports how many elements fit in its underlying array starting from the first slice element. With `make([]int, 2, 4)`, the initial length is 2 and capacity is 4; the two existing elements contain the integer zero value. See the specification's sections on [array types](https://go.dev/ref/spec#Array_types) and [slice types](https://go.dev/ref/spec#Slice_types).

## 🛠️ Step 2: Use `append`, `copy`, and slice capacity deliberately

Appending returns a slice, so assign the result back. If capacity is available, `append` may reuse the existing array; if it is not, Go allocates a new underlying array. Code should rely on the returned slice, not on a particular growth factor.

Slicing does not copy elements. A shorter slice can still have spare capacity that reaches later elements of the original array. In the complete program, changing an element through `firstTwo` changes `colors`; appending one value also reuses the remaining capacity and changes the original array. This behavior is specified by Go's rules for [slice expressions](https://go.dev/ref/spec#Slice_expressions) and [appending and copying slices](https://go.dev/ref/spec#Appending_and_copying_slices).

Use `copy` when you need an independent slice:

```go
independent := make([]string, len(colors))
copy(independent, colors)
independent[0] = "navy" // colors[0] is unchanged
```

The destination must have the length you want to copy into. `copy` returns the number of elements copied, which is the smaller of the source and destination lengths. It does not make a deep copy of nested maps, slices, or pointers inside the elements.

## 🛠️ Step 3: Model contacts with a struct and a map

The contact book uses a `Contact` struct to keep a name and email together. Its `ContactBook` struct owns a map from normalized email addresses to contacts. Maps are reference-like values: their zero value is `nil`, and assigning an entry to a nil map panics. A lookup on a nil map is safe and returns the element type's zero value plus `false` when using the comma-ok form.

Add this file as `contacts.go`. `Add` initializes the map on first use, so even a zero-value `ContactBook` can accept a contact. Email keys are case-insensitive in this example; the original trimmed email is kept for display.

```go filename="contacts.go"
package main

import (
	"errors"
	"fmt"
	"sort"
	"strings"
)

var (
	ErrInvalidContact = errors.New("contact name and email are required")
	ErrDuplicateEmail = errors.New("contact email already exists")
)

type Contact struct {
	Name  string
	Email string
}

type ContactBook struct {
	byEmail map[string]Contact
}

func NewContactBook() ContactBook {
	return ContactBook{byEmail: make(map[string]Contact)}
}

func (book *ContactBook) Add(contact Contact) error {
	contact.Name = strings.TrimSpace(contact.Name)
	contact.Email = strings.TrimSpace(contact.Email)
	if contact.Name == "" || contact.Email == "" {
		return ErrInvalidContact
	}

	if book.byEmail == nil {
		book.byEmail = make(map[string]Contact)
	}

	key := strings.ToLower(contact.Email)
	if _, exists := book.byEmail[key]; exists {
		return fmt.Errorf("%w: %s", ErrDuplicateEmail, contact.Email)
	}
	book.byEmail[key] = contact
	return nil
}

func (book ContactBook) Find(email string) (Contact, bool) {
	key := strings.ToLower(strings.TrimSpace(email))
	contact, exists := book.byEmail[key]
	return contact, exists
}

func (book ContactBook) All() []Contact {
	contacts := make([]Contact, 0, len(book.byEmail))
	for _, contact := range book.byEmail {
		contacts = append(contacts, contact)
	}

	sort.Slice(contacts, func(i, j int) bool {
		if contacts[i].Name == contacts[j].Name {
			return contacts[i].Email < contacts[j].Email
		}
		return contacts[i].Name < contacts[j].Name
	})
	return contacts
}
```

Map iteration order is unspecified, so `All` sorts its result before returning it. That keeps presentation and tests stable without pretending the map itself is ordered. The [map types](https://go.dev/ref/spec#Map_types) and [struct types](https://go.dev/ref/spec#Struct_types) sections describe these underlying language rules.

## ▶️ Step 4: Run the contact book and data-structure examples

Save the following as `main.go`. It demonstrates an array, a nil slice, slice capacity and sharing, a copied slice, deterministic map output, and the contact book. The map keys are collected and sorted before printing because ranging over a map does not guarantee an order.

```go filename="main.go"
package main

import (
	"fmt"
	"sort"
)

func main() {
	weekdays := [3]string{"Mon", "Tue", "Wed"}
	fmt.Printf("Array: %v\n", weekdays)

	var tasks []string
	fmt.Printf("Nil slice: len=%d cap=%d\n", len(tasks), cap(tasks))
	tasks = append(tasks, "write", "review")
	fmt.Printf("Slice after append: %v len=%d\n", tasks, len(tasks))

	numbers := make([]int, 2, 4)
	numbers = append(numbers, 99)
	fmt.Printf("make slice: %v len=%d cap=%d\n", numbers, len(numbers), cap(numbers))

	colors := []string{"red", "green", "blue"}
	firstTwo := colors[:2]
	firstTwo[1] = "lime"
	fmt.Printf("Shared slice: base=%v view=%v len=%d cap=%d\n",
		colors, firstTwo, len(firstTwo), cap(firstTwo))

	extended := append(firstTwo, "gold")
	fmt.Printf("Append with remaining capacity: base=%v extended=%v\n", colors, extended)

	independent := make([]string, len(colors))
	copied := copy(independent, colors)
	independent[0] = "navy"
	fmt.Printf("Copied slice: original=%v copy=%v count=%d\n", colors, independent, copied)

	var nilCounts map[string]int
	fmt.Printf("Nil map lookup: %d\n", nilCounts["Go"])

	languageCounts := map[string]int{"Go": 2, "Kotlin": 1}
	languages := make([]string, 0, len(languageCounts))
	for language := range languageCounts {
		languages = append(languages, language)
	}
	sort.Strings(languages)
	for _, language := range languages {
		fmt.Printf("Map entry: %s=%d\n", language, languageCounts[language])
	}

	book := NewContactBook()
	for _, contact := range []Contact{
		{Name: "Grace Hopper", Email: "grace@example.com"},
		{Name: "Ada Lovelace", Email: "ada@example.com"},
	} {
		if err := book.Add(contact); err != nil {
			fmt.Printf("add contact: %v\n", err)
			return
		}
	}

	fmt.Println("Contacts:")
	for _, contact := range book.All() {
		fmt.Printf("- %s <%s>\n", contact.Name, contact.Email)
	}
}
```

Run the example from the module directory:

```bash
go run .
```

Expected output:

```text
Array: [Mon Tue Wed]
Nil slice: len=0 cap=0
Slice after append: [write review] len=2
make slice: [0 0 99] len=3 cap=4
Shared slice: base=[red lime blue] view=[red lime] len=2 cap=3
Append with remaining capacity: base=[red lime gold] extended=[red lime gold]
Copied slice: original=[red lime gold] copy=[navy lime gold] count=3
Nil map lookup: 0
Map entry: Go=2
Map entry: Kotlin=1
Contacts:
- Ada Lovelace <ada@example.com>
- Grace Hopper <grace@example.com>
```

The `gold` value appears in `colors` because `firstTwo` had capacity for one more element. The copied slice changes independently. A nil map lookup returns `0`, but writing `nilCounts["Go"] = 1` would panic; initialize a map with `make` or a map literal before storing values.

## 🧪 Step 5: Test initialization, lookup, duplicates, and ordering

Focused tests protect the behaviors that are easy to miss: a zero-value book initializes its map, email lookup ignores case, duplicate addresses are rejected, and returned contacts have a stable order. Save these tests as `contacts_test.go`.

```go filename="contacts_test.go"
package main

import (
	"errors"
	"reflect"
	"testing"
)

func TestContactBookAddInitializesZeroValue(t *testing.T) {
	var book ContactBook
	if err := book.Add(Contact{Name: " Ada Lovelace ", Email: " Ada@Example.com "}); err != nil {
		t.Fatalf("Add() error = %v", err)
	}

	got, exists := book.Find("ada@example.com")
	if !exists {
		t.Fatal("Find() did not find the added contact")
	}
	want := Contact{Name: "Ada Lovelace", Email: "Ada@Example.com"}
	if got != want {
		t.Fatalf("Find() = %#v, want %#v", got, want)
	}
}

func TestContactBookRejectsDuplicateEmailIgnoringCase(t *testing.T) {
	book := NewContactBook()
	if err := book.Add(Contact{Name: "Ada", Email: "ada@example.com"}); err != nil {
		t.Fatalf("first Add() error = %v", err)
	}

	err := book.Add(Contact{Name: "Another Ada", Email: "ADA@example.com"})
	if !errors.Is(err, ErrDuplicateEmail) {
		t.Fatalf("second Add() error = %v, want ErrDuplicateEmail", err)
	}
}

func TestContactBookRejectsIncompleteContact(t *testing.T) {
	book := NewContactBook()
	err := book.Add(Contact{Name: "No email"})
	if !errors.Is(err, ErrInvalidContact) {
		t.Fatalf("Add() error = %v, want ErrInvalidContact", err)
	}
}

func TestContactBookAllSortsByName(t *testing.T) {
	book := NewContactBook()
	for _, contact := range []Contact{
		{Name: "Grace Hopper", Email: "grace@example.com"},
		{Name: "Ada Lovelace", Email: "ada@example.com"},
	} {
		if err := book.Add(contact); err != nil {
			t.Fatalf("Add() error = %v", err)
		}
	}

	want := []Contact{
		{Name: "Ada Lovelace", Email: "ada@example.com"},
		{Name: "Grace Hopper", Email: "grace@example.com"},
	}
	if got := book.All(); !reflect.DeepEqual(got, want) {
		t.Fatalf("All() = %#v, want %#v", got, want)
	}
}
```

Run the tests and then format all three Go files:

```bash
go test ./...
gofmt -w main.go contacts.go contacts_test.go
```

Expected result: `go test ./...` reports `ok example.com/go-slices-maps` and all four tests pass. `gofmt` produces no terminal output when formatting succeeds. Run the tests again after formatting; the result should remain `ok`.

---

## 🏁 Conclusion

Arrays have fixed lengths, slices provide flexible views over arrays, maps associate keys with values, and structs keep related fields together. The contact book combines these tools while making map initialization, duplicate handling, and output ordering explicit. Before using this design for persistent contacts, add input validation appropriate to your application and enforce email uniqueness in the database as well; an in-memory map only protects one process.
