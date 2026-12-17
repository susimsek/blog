---
title: 'Build a Go CLI with Flags, Subcommands, and Configuration'
publishedDate: '2026-10-08'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Build a small Go server CLI with independent subcommand flags, validated JSON configuration, environment overrides, and predictable precedence.'
thumbnail: '/images/go-cli-flags-subcommands-config-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
---

A command-line tool becomes hard to operate when every option is global and configuration sources silently override one another. Go's standard `flag` package can give each subcommand its own flags, while a small configuration loader can make precedence explicit. We will build a `blogctl serve` command with JSON, environment, and command-line settings.

## 🌟 Make Configuration Precedence Visible

The example uses this order: built-in defaults, JSON file, environment variables, then nonempty flags. The final value is validated once before the server starts. Keeping that policy in one function makes local runs and deployments behave consistently.

```mermaid
flowchart LR
  accTitle: Configuration precedence
  accDescr: Configuration is applied in order from defaults to JSON file, environment, and nonempty flags, then validated.
  A[Defaults] --> B[JSON file] --> C[Environment] --> D[Nonempty flags] --> E[Validate]
```

The standard `flag` package does not create subcommands automatically. The program selects a command from the first argument and parses the remaining arguments with that command's `flag.FlagSet`.

## 📋 Prerequisites

- Go installed and a terminal available.
- A new module created with `go mod init example.com/blogctl`.
- Basic familiarity with JSON and environment variables.

## 🛠️ Step 1: Load and Validate Configuration

The file stores a duration as a human-readable string such as `3s`, then the program converts it to `time.Duration`. Unknown JSON fields are rejected to catch typos like `readHeaderTimout` instead of silently ignoring them.

```go filename="main.go"
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
)

type serverConfig struct {
	Address           string
	ReadHeaderTimeout time.Duration
}

type fileConfig struct {
	Address           string `json:"address"`
	ReadHeaderTimeout string `json:"readHeaderTimeout"`
}

func loadConfig(path, addressFlag, timeoutFlag string) (serverConfig, error) {
	cfg := serverConfig{Address: ":8080", ReadHeaderTimeout: 5 * time.Second}

	if path != "" {
		file, err := os.Open(path)
		if err != nil {
			return serverConfig{}, fmt.Errorf("open config: %w", err)
		}
		defer file.Close()

		decoder := json.NewDecoder(file)
		decoder.DisallowUnknownFields()
		var values *fileConfig
		if err := decoder.Decode(&values); err != nil {
			return serverConfig{}, fmt.Errorf("decode config: %w", err)
		}
		if values == nil {
			return serverConfig{}, errors.New("config must be a JSON object")
		}
		var extra any
		if err := decoder.Decode(&extra); err != io.EOF {
			if err == nil {
				return serverConfig{}, errors.New("config must contain one JSON object")
			}
			return serverConfig{}, fmt.Errorf("read config trailer: %w", err)
		}
		if values.Address != "" {
			cfg.Address = values.Address
		}
		if values.ReadHeaderTimeout != "" {
			parsed, err := time.ParseDuration(values.ReadHeaderTimeout)
			if err != nil {
				return serverConfig{}, fmt.Errorf("parse readHeaderTimeout: %w", err)
			}
			cfg.ReadHeaderTimeout = parsed
		}
	}

	if value, ok := os.LookupEnv("BLOG_ADDRESS"); ok {
		cfg.Address = value
	}
	if value, ok := os.LookupEnv("BLOG_READ_HEADER_TIMEOUT"); ok {
		parsed, err := time.ParseDuration(value)
		if err != nil {
			return serverConfig{}, fmt.Errorf("parse BLOG_READ_HEADER_TIMEOUT: %w", err)
		}
		cfg.ReadHeaderTimeout = parsed
	}
	if addressFlag != "" {
		cfg.Address = addressFlag
	}
	if timeoutFlag != "" {
		parsed, err := time.ParseDuration(timeoutFlag)
		if err != nil {
			return serverConfig{}, fmt.Errorf("parse -read-header-timeout: %w", err)
		}
		cfg.ReadHeaderTimeout = parsed
	}

	if strings.TrimSpace(cfg.Address) == "" {
		return serverConfig{}, errors.New("address must not be empty")
	}
	if cfg.ReadHeaderTimeout <= 0 {
		return serverConfig{}, errors.New("read header timeout must be positive")
	}
	return cfg, nil
}
```

This first part of `main.go` defines the configuration loader. Empty JSON and flag values leave the previous layer unchanged. A present environment variable overrides the previous layer even when empty: an empty address fails final validation unless a nonempty flag replaces it, while an empty or invalid timeout fails immediately during parsing. Unknown JSON fields and a `null` document also stop startup.

## 🛠️ Step 2: Add Independent Subcommands

Each command gets a separate `FlagSet`. The `serve` command starts an HTTP server, while `version` demonstrates a command that needs no flags. Extra positional arguments are rejected rather than ignored.

```go filename="main.go"
func run(args []string) error {
	if len(args) == 0 {
		return errors.New("usage: blogctl <serve|version>")
	}

	switch args[0] {
	case "version":
		if len(args) != 1 {
			return errors.New("usage: blogctl version")
		}
		fmt.Println("blogctl dev")
		return nil
	case "serve":
		flags := flag.NewFlagSet("serve", flag.ContinueOnError)
		flags.SetOutput(os.Stderr)
		configPath := flags.String("config", "", "path to a JSON config file")
		address := flags.String("addr", "", "listen address override")
		timeout := flags.String("read-header-timeout", "", "header timeout override, such as 3s")
		if err := flags.Parse(args[1:]); err != nil {
			if errors.Is(err, flag.ErrHelp) {
				return nil
			}
			return err
		}
		if flags.NArg() != 0 {
			return fmt.Errorf("unexpected arguments: %s", strings.Join(flags.Args(), " "))
		}

		cfg, err := loadConfig(*configPath, *address, *timeout)
		if err != nil {
			return err
		}
		mux := http.NewServeMux()
		mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = io.WriteString(w, "ok\n")
		})

		server := &http.Server{
			Addr:              cfg.Address,
			Handler:           mux,
			ReadHeaderTimeout: cfg.ReadHeaderTimeout,
		}
		log.Printf("listening address=%s read_header_timeout=%s", cfg.Address, cfg.ReadHeaderTimeout)
		if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	default:
		return fmt.Errorf("unknown command %q; use serve or version", args[0])
	}
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(2)
	}
}
```

This continues the same `main.go` file. The server uses `ReadHeaderTimeout` to bound how long it waits for request headers; it does not replace a context deadline for downstream work inside a handler.

## 🛠️ Step 3: Supply File, Environment, and Flag Values

Create a small JSON file. Command-line settings override the file and environment, so a one-off local port change does not require editing deployment configuration.

```json filename="server.json"
{
  "address": ":8080",
  "readHeaderTimeout": "3s"
}
```

Start the server with `go run . serve -config server.json -addr :9090`. The startup log should show `address=:9090 read_header_timeout=3s`; `curl -i http://localhost:9090/healthz` should return `200` and `ok`. An environment override such as `BLOG_ADDRESS=:7070` takes precedence over the JSON file but is still overridden by `-addr`.

Run `go run . version` to print `blogctl dev`. To verify the program's own exit status, build and run the binary:

```bash
go build -o blogctl .
./blogctl serve -read-header-timeout invalid
echo $?
```

The program reports a duration parsing error and exits with status `2`. With `go run`, the Go command itself reports the program's failure and exits with status `1`.

## 🛠️ Step 4: Keep the Command Testable

Because command dispatch is a `run(args)` function, unit tests can supply arguments directly without replacing the process-wide `os.Args`. Keep `loadConfig` separate so precedence and validation can also be tested independently.

```go filename="main_test.go"
func TestLoadConfigPrecedence(t *testing.T) {
	path := filepath.Join(t.TempDir(), "server.json")
	contents := `{"address":":8081","readHeaderTimeout":"4s"}`
	if err := os.WriteFile(path, []byte(contents), 0o600); err != nil {
		t.Fatal(err)
	}

	t.Setenv("BLOG_ADDRESS", ":7070")
	t.Setenv("BLOG_READ_HEADER_TIMEOUT", "7s")
	cfg, err := loadConfig(path, ":9090", "2s")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Address != ":9090" || cfg.ReadHeaderTimeout != 2*time.Second {
		t.Fatalf("config = %+v, want CLI values", cfg)
	}
}
```

Add `os`, `path/filepath`, `testing`, and `time` to the test imports. Add this test to the same file to check the JSON root:

```go filename="main_test.go"
func TestLoadConfigRejectsNull(t *testing.T) {
	path := filepath.Join(t.TempDir(), "server.json")
	if err := os.WriteFile(path, []byte("null"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadConfig(path, "", ""); err == nil {
		t.Fatal("expected null configuration to be rejected")
	}
}
```

Run `go test ./...`; both tests should pass.

---

## 🏁 Conclusion

This CLI has separate command-specific flags, one explicit configuration precedence, and validation before opening a listener. Before production, add graceful signal-driven shutdown, redact secret configuration from logs, and test malformed files and environment values as part of the release pipeline.
