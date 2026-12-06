---
title: 'Go File Operations: Reading, Writing, and JSON'
publishedDate: '2026-11-22'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Read and write text files, encode and validate JSON, and handle file errors and cleanup using the Go standard library.'
thumbnail: '/images/go-file-operations-json-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
---

Configuration files and small data exports often start as plain text or JSON. Go's standard library can write and read both, but correct error handling, input limits, and cleanup matter as much as encoding. This tutorial builds a runnable program that exercises those decisions in a temporary directory.

## 🌟 What You Will Build

The program writes a text file and a JSON configuration, reads them back, and validates the decoded fields. It also supports invalid-input scenarios so you can see errors instead of silently accepting malformed configuration. All paths are created inside a private temporary directory and removed when the program returns.

## 📋 Prerequisites

- Go installed; the example uses only the standard library and needs no third-party dependencies.
- A terminal and permission to create a temporary directory. Commands below assume a POSIX shell.
- Basic familiarity with Go structs, errors, and the `go run` command.

## 🛠️ Step 1: Create a Standalone Program

Create an empty working directory and put the following complete program in `main.go`. It does not need a `go.mod` file when run as shown.

```go filename="main.go"
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const maxJSONBytes = 4096

type Config struct {
	Name    string `json:"name"`
	Retries *int   `json:"retries"`
}

func readConfig(path string) (cfg Config, err error) {
	f, err := os.Open(path)
	if err != nil {
		return cfg, fmt.Errorf("open config: %w", err)
	}
	defer func() { err = errors.Join(err, f.Close()) }()

	data, err := io.ReadAll(io.LimitReader(f, maxJSONBytes+1))
	if err != nil {
		return cfg, fmt.Errorf("read config: %w", err)
	}
	if len(data) > maxJSONBytes {
		return cfg, fmt.Errorf("config exceeds %d bytes", maxJSONBytes)
	}

	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&cfg); err != nil {
		return cfg, fmt.Errorf("decode config: %w", err)
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return cfg, errors.New("config must contain exactly one JSON value")
	}
	if strings.TrimSpace(cfg.Name) == "" || cfg.Retries == nil || *cfg.Retries < 0 || *cfg.Retries > 10 {
		return cfg, errors.New("name is required and retries must be between 0 and 10")
	}
	return cfg, nil
}

func run(mode string) (err error) {
	dir, err := os.MkdirTemp("", "go-files-*")
	if err != nil {
		return fmt.Errorf("create temporary directory: %w", err)
	}
	defer func() { err = errors.Join(err, os.RemoveAll(dir)) }()

	textPath := filepath.Join(dir, "notes.txt")
	if err := os.WriteFile(textPath, []byte("Hello, Go!\n"), 0600); err != nil {
		return fmt.Errorf("write text: %w", err)
	}
	text, err := os.ReadFile(textPath)
	if err != nil {
		return fmt.Errorf("read text: %w", err)
	}
	fmt.Printf("Text: %s", text)

	retries := 3
	data, err := json.MarshalIndent(Config{Name: "demo", Retries: &retries}, "", "  ")
	if err != nil {
		return fmt.Errorf("encode config: %w", err)
	}
	switch mode {
	case "valid":
	case "unknown":
		data = []byte(`{"name":"demo","retries":3,"extra":true}`)
	case "trailing":
		data = []byte(`{"name":"demo","retries":3} {}`)
	case "missing":
		data = []byte(`{"name":"demo"}`)
	case "large":
		data = bytes.Repeat([]byte(" "), maxJSONBytes+1)
	default:
		return fmt.Errorf("unknown mode %q", mode)
	}
	jsonPath := filepath.Join(dir, "config.json")
	if err := os.WriteFile(jsonPath, data, 0600); err != nil {
		return fmt.Errorf("write config: %w", err)
	}
	cfg, err := readConfig(jsonPath)
	if err != nil {
		return err
	}
	fmt.Printf("Config: name=%s retries=%d\n", cfg.Name, *cfg.Retries)
	return nil
}

func main() {
	mode := "valid"
	if len(os.Args) > 2 {
		fmt.Fprintln(os.Stderr, "usage: go run main.go [valid|unknown|trailing|missing|large]")
		os.Exit(2)
	}
	if len(os.Args) == 2 {
		mode = os.Args[1]
	}
	if err := run(mode); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
```

`filepath.Join` builds paths for the host operating system. `os.WriteFile` creates or truncates a file and closes it; `0600` requests owner-only access for a newly created file, subject to platform permissions and the process umask. It does not change the permissions of an existing file. `os.ReadFile` loads the whole text file into memory, which is suitable here because the program wrote this small file itself; bound or stream untrusted or large input instead.

## 🛠️ Step 2: Understand JSON and Error Handling

`json.MarshalIndent` turns exported struct fields into readable JSON using their `json` tags. `readConfig` opens the file and reads at most one byte beyond the 4096-byte limit, so an oversized file is detected without loading it all. The deferred close error is joined with any earlier error. The outer `run` function similarly removes the temporary directory before `main` exits, including on failure.

The decoder rejects unknown object fields and a second decode requires end-of-file, allowing whitespace but rejecting trailing values or malformed trailing bytes. The pointer distinguishes a missing or `null` `retries` from an explicit zero; validation also checks a nonblank name and a range of 0 through 10. JSON decoding alone does not enforce these business rules. The standard decoder may accept duplicate keys and match field names case-insensitively; use stricter parsing if your format requires rejecting those cases.

## 🧪 Step 3: Run and Verify

In the directory containing `main.go`, run:

```bash
go run main.go
```

Expected output:

```text
Text: Hello, Go!
Config: name=demo retries=3
```

Try each failure independently; each command should print an error and exit nonzero after cleanup:

```bash
go run main.go unknown
go run main.go trailing
go run main.go missing
go run main.go large
```

The examples respectively reject an unknown field, extra JSON, a missing required value, and a file over the limit. The temporary directory path varies by run and is removed automatically; your `main.go` remains in the working directory.

## 🛠️ Step 4: Adapt the Pattern Safely

For persistent data, choose a trusted application-owned directory and manage its lifecycle separately. Never join an untrusted path and assume it stays inside a base directory: traversal and symbolic links require an explicit containment strategy. Do not log secrets or place sensitive data in broadly accessible files. `os.WriteFile` is not an atomic replacement and a failed write can leave partial data; where consistency matters, write a temporary file in the destination directory, check write and close errors, and use an appropriate rename strategy for the target platform. Durability after a crash can additionally require syncing the file and directory; concurrent writers need coordination.

For large text files, consider `bufio.Scanner` or a buffered reader instead of `os.ReadFile`; check iteration errors and account for Scanner's token-size limit. For JSON, streaming can help with collections, but impose explicit size limits on untrusted input. See the official [`os`](https://pkg.go.dev/os), [`encoding/json`](https://pkg.go.dev/encoding/json), and [`bufio`](https://pkg.go.dev/bufio) documentation for the relevant API contracts.

---

## 🏁 Conclusion

You wrote and read text and JSON, validated a bounded configuration, and cleaned up temporary files even when an operation failed. Adapt the storage location, permissions, validation rules, and replacement strategy to the data and operating environment of your application.
