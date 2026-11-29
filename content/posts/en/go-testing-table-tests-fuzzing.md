---
title: 'Test Go Code: Table Tests, Subtests, Coverage, and Fuzzing'
publishedDate: '2026-11-27'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Build a reliable Go test suite with named table cases, meaningful coverage reports, and a native fuzz target that checks parser invariants.'
thumbnail: '/images/go-testing-table-tests-fuzzing-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
  - id: 'fuzz-testing'
    name: 'Fuzz Testing'
    color: 'cyan'
---

A useful test suite does more than confirm a few happy paths: it makes edge cases easy to see, explains failures, and probes inputs a person would not think to type. This walkthrough builds that workflow around one small Go parser, from a table of named examples to coverage inspection and fuzzing.

## 🌟 What This Workflow Gives You

Table tests make input/output contracts visible in one place; subtests give each case a useful name and let you run it on its own. Coverage helps locate code paths that tests have not exercised, while fuzzing explores mutations of seed inputs and checks properties that should hold for a much wider input space. These techniques complement one another: a high coverage percentage cannot replace a clear assertion, and fuzzing is only as useful as the properties its target checks.

## 📋 Prerequisites

- A Go toolchain and a directory inside a Go module. If you are starting from an empty directory, create one with `go mod init example.com/color`.
- Familiarity with packages, functions, and returning errors in Go.
- A terminal for running `go test` from the module directory.

## 🛠️ Step 1: Implement a Small Parser

Create `color.go` in a package named `color`. The parser accepts exactly a hash followed by six hexadecimal digits; it returns a sentinel error for malformed input and never exposes a partial color.

```go
package color

import (
	"encoding/hex"
	"errors"
	"fmt"
)

var ErrInvalidHexColor = errors.New("invalid hex color")

type RGB struct {
	R uint8
	G uint8
	B uint8
}

func ParseHexColor(s string) (RGB, error) {
	if len(s) != 7 || s[0] != '#' {
		return RGB{}, fmt.Errorf("%w: expected #RRGGBB", ErrInvalidHexColor)
	}

	decoded, err := hex.DecodeString(s[1:])
	if err != nil {
		return RGB{}, fmt.Errorf("%w: %v", ErrInvalidHexColor, err)
	}

	return RGB{R: decoded[0], G: decoded[1], B: decoded[2]}, nil
}
```

The length check runs before indexing `s[0]`, so empty and short inputs are safe. `hex.DecodeString` validates the six remaining characters; only after it succeeds do we read the three decoded bytes. Wrapping `ErrInvalidHexColor` lets callers and tests classify the error with `errors.Is` without coupling themselves to its wording.

## 🧪 Step 2: Add Table Tests and Named Subtests

Put the test in `color_test.go`. A table lets each example state its input and expected result, including malformed input. `t.Run` names each case in the test output and makes focused execution possible; this is the standard testing package pattern documented for [`testing.T`](https://pkg.go.dev/testing).

```go
package color

import (
	"errors"
	"testing"
)

func TestParseHexColor(t *testing.T) {
	tests := []struct {
		name    string
		input   string
		want    RGB
		wantErr bool
	}{
		{name: "black", input: "#000000", want: RGB{}},
		{name: "mixed-case", input: "#aBcD09", want: RGB{R: 0xAB, G: 0xCD, B: 0x09}},
		{name: "short", input: "#fff", wantErr: true},
		{name: "missing-prefix", input: "FFFFFF", wantErr: true},
		{name: "malformed-hex", input: "#12G456", wantErr: true},
		{name: "empty", input: "", wantErr: true},
	}

	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			got, err := ParseHexColor(tc.input)
			if tc.wantErr {
				if !errors.Is(err, ErrInvalidHexColor) {
					t.Fatalf("ParseHexColor(%q) error = %v, want ErrInvalidHexColor", tc.input, err)
				}
				if got != (RGB{}) {
				t.Fatalf("ParseHexColor(%q) returned partial color %#v on error", tc.input, got)
				}
				return
			}

			if err != nil {
				t.Fatalf("ParseHexColor(%q) unexpected error: %v", tc.input, err)
			}
			if got != tc.want {
				t.Errorf("ParseHexColor(%q) = %#v, want %#v", tc.input, got, tc.want)
			}
		})
	}
}
```

The short-circuit check is important: checking only `err != nil` would let a parser that returns the wrong error pass, while checking only the color would miss accidental partial results on failure. Use `t.Fatalf` when the rest of that case cannot be meaningfully checked; use `t.Errorf` when independent assertions can continue.

Run the suite and then a single case:

```sh
go test ./...
go test -run 'TestParseHexColor/malformed-hex' -v
```

The first command should pass all package tests. The second should show only the named malformed-hex subtest. Keep names stable and descriptive; avoid putting raw user input in subtest names, since names are also used as selectors.

## 🧪 Step 3: Read Coverage as a Map, Not a Score

Coverage is useful when it points you to an untested branch, but the percentage alone cannot tell whether assertions are meaningful. Go's `-cover` option reports statement coverage; it does not prove that every behavior or boundary is correct. The [`testing` package and `go test` documentation](https://pkg.go.dev/testing) describe the test APIs and their command-line integration.

From the module root, collect a package summary and a reusable profile:

```sh
go test -cover ./...
go test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
go tool cover -html=coverage.out -o coverage.html
```

The summary should include the package coverage percentage. The function report helps find statements without execution, and the HTML view shows their locations. Use those gaps to add cases for behavior the API promises, such as the exact prefix rule or boundary length; do not add assertions merely to make the number rise. `coverage.out` and `coverage.html` are generated artifacts, so keep them out of source control unless your project explicitly stores reports.

## 🛠️ Step 4: Fuzz the Parser's Contract

Fuzzing is most effective when the target checks a property, not when it simply hopes random input matches one expected output. Here, any accepted value must be a valid `#RRGGBB` representation of the returned channels, and re-parsing its canonical representation must preserve the color. The Go fuzzing tutorial explains seed corpora, the `f.Fuzz` callback, and running a target with `go test -fuzz` ([official tutorial](https://go.dev/doc/tutorial/fuzz)).

Add this target to `color_test.go` and extend the existing imports with `fmt`, `strings`, and `testing` if they are not already present. Keep `errors` for checking the parser's error contract.

```go
func FuzzParseHexColor(f *testing.F) {
	for _, input := range []string{
		"#000000",
		"#aBcD09",
		"#FFFFFF",
		"#12G456",
		"#fff",
		"",
	} {
		f.Add(input)
	}

	f.Fuzz(func(t *testing.T, input string) {
		got, err := ParseHexColor(input)
		if err != nil {
			if !errors.Is(err, ErrInvalidHexColor) {
				t.Fatalf("ParseHexColor(%q) returned unexpected error: %v", input, err)
			}
			return
		}

		canonical := fmt.Sprintf("#%02X%02X%02X", got.R, got.G, got.B)
		if !strings.EqualFold(input, canonical) {
			t.Fatalf("ParseHexColor(%q) = %#v, canonical form is %q", input, got, canonical)
		}

		again, err := ParseHexColor(canonical)
		if err != nil || again != got {
			t.Fatalf("parsing canonical form %q = %#v, %v; want %#v, nil", canonical, again, err, got)
		}
	})
}
```

The seeds cover valid lowercase and uppercase digits as well as common invalid shapes. Ordinary `go test` runs the seed inputs, so CI gets a quick deterministic check; mutation-based exploration is an explicit, time-bounded command:

```sh
go test -fuzz='^FuzzParseHexColor$' -fuzztime=30s
```

The target should be fast, deterministic, and isolated from network calls, clocks, shared mutable state, or external services. When fuzzing finds a failure, Go records a reproducing input under `testdata/fuzz/FuzzParseHexColor` (when the package directory is writable); fix the bug and keep the regression input so the regular test run exercises it again. The Go tutorial also shows how to rerun a failing corpus entry while debugging.

## 🧪 Step 5: Validate the Whole Test Path

Run the regular tests first, inspect coverage second, and spend a bounded fuzzing window on inputs that are hard to enumerate. In a real parser, add seeds around every contract boundary and decide whether malformed input should return a typed/sentinel error, be rejected by validation, or be handled another way. Avoid asserting exact error strings unless those strings are themselves part of the public API; prefer `errors.Is` or `errors.As` for stable classification.

```sh
go test ./...
go test -cover ./...
go test -fuzz='^FuzzParseHexColor$' -fuzztime=30s
```

If the first command fails, fix that regression before reading a percentage. If fuzzing fails, preserve the failing case and make it pass under plain `go test` before considering the exploration complete. Longer fuzz sessions belong in a scheduled or CI job with an explicit time budget, not in every fast local edit loop.

---

## 🏁 Conclusion

Named table subtests make expected behavior reviewable, coverage identifies where execution is missing, and fuzz properties explore combinations beyond hand-picked examples. For production hardening, add parser-specific boundary and adversarial seeds, then run the fuzz target for a controlled duration in CI and retain every minimized failure as a regression case.
