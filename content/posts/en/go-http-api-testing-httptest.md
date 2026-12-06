---
title: 'Testing Go HTTP APIs with httptest'
publishedDate: '2026-10-29'
category:
  id: programming
  name: Programming
updatedDate: '2026-12-06'
summary: 'Test a JSON endpoint with table-driven handler cases and a local HTTP server using only the Go standard library.'
thumbnail: '/images/go-http-api-testing-httptest-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
  - id: 'testing'
    name: 'Testing'
    color: 'orange'
---

An HTTP endpoint has a contract beyond its successful response: methods, headers, malformed input, and error responses matter too. Go's standard library lets us exercise that contract directly, then send a request through a real local server without starting a separate application.

## 🌟 What We Will Test

We will build a small `POST /greetings` endpoint and check it in two ways. A table of subtests calls the handler with `httptest.NewRequest` and `httptest.NewRecorder`; a second test uses `httptest.NewServer` and an HTTP client. The first is useful for focused handler behavior, while the second also exercises the router and HTTP transport on loopback.

The [httptest documentation](https://pkg.go.dev/net/http/httptest) describes these helpers. Neither approach replaces tests against your actual database, authentication provider, reverse proxy, or deployment.

## 📋 Prerequisites

- Go 1.22 or later and familiarity with HTTP, JSON, and basic Go tests. The example uses only the standard library; there are no third-party dependencies.
- Permission to open a local loopback listener for the server test. Run commands from a new, empty directory.

## 🛠️ Step 1: Create the Endpoint

Initialize a module and put both files below in its root:

```bash
go mod init example.com/greeting
```

Create `handler.go`. The endpoint accepts one JSON object containing a nonblank `name` and responds with a greeting. It limits input to 1 KiB, rejects unknown fields and extra JSON values, and never returns decoder details to the caller.

```go filename="handler.go"
package greeting

import (
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"strings"
)

type response struct {
	Message string `json:"message,omitempty"`
	Error   string `json:"error,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, body response) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func greetingHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		writeJSON(w, http.StatusMethodNotAllowed, response{Error: "method not allowed"})
		return
	}
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		writeJSON(w, http.StatusUnsupportedMediaType, response{Error: "expected application/json"})
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 1024)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var input struct {
		Name string `json:"name"`
	}
	if err := decoder.Decode(&input); err != nil {
		writeJSON(w, http.StatusBadRequest, response{Error: "invalid JSON"})
		return
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		writeJSON(w, http.StatusBadRequest, response{Error: "invalid JSON"})
		return
	}
	name := strings.TrimSpace(input.Name)
	if name == "" {
		writeJSON(w, http.StatusBadRequest, response{Error: "name required"})
		return
	}
	writeJSON(w, http.StatusOK, response{Message: "Hello, " + name + "!"})
}

func newRouter() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/greetings", greetingHandler)
	return mux
}
```

For brevity, response-write errors are ignored in this small example. A real service should account for disconnected clients and apply its own logging and input policies. This endpoint has no authentication or persistence and is not intended to be deployed as-is.

## 🧪 Step 2: Add Table-Driven Handler Tests

Create `handler_test.go`. Each row starts with a fresh request and recorder, so cases do not share response state. The body is decoded as JSON instead of comparing formatting or object key order.

```go filename="handler_test.go"
package greeting

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGreetingHandler(t *testing.T) {
	tests := []struct {
		name, method, contentType, body string
		status                         int
		want                           response
		allow                          string
	}{
		{"valid", "POST", "application/json; charset=utf-8", `{"name":" Ada "}`, 200, response{Message: "Hello, Ada!"}, ""},
		{"wrong method", "GET", "", "", 405, response{Error: "method not allowed"}, "POST"},
		{"wrong content type", "POST", "text/plain", `{}`, 415, response{Error: "expected application/json"}, ""},
		{"malformed JSON", "POST", "application/json", `{`, 400, response{Error: "invalid JSON"}, ""},
		{"unknown field", "POST", "application/json", `{"name":"Ada","admin":true}`, 400, response{Error: "invalid JSON"}, ""},
		{"extra value", "POST", "application/json", `{"name":"Ada"} {}`, 400, response{Error: "invalid JSON"}, ""},
		{"blank name", "POST", "application/json", `{"name":"  "}`, 400, response{Error: "name required"}, ""},
		{"oversized body", "POST", "application/json", `{"name":"` + strings.Repeat("a", 1024) + `"}`, 400, response{Error: "invalid JSON"}, ""},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, "/greetings", strings.NewReader(tc.body))
			req.Header.Set("Content-Type", tc.contentType)
			recorder := httptest.NewRecorder()
			greetingHandler(recorder, req)
			res := recorder.Result()
			defer res.Body.Close()

			if res.StatusCode != tc.status {
				t.Fatalf("status = %d, want %d", res.StatusCode, tc.status)
			}
			if got := res.Header.Get("Content-Type"); got != "application/json" {
				t.Errorf("Content-Type = %q", got)
			}
			if got := res.Header.Get("Allow"); got != tc.allow {
				t.Errorf("Allow = %q, want %q", got, tc.allow)
			}
			var got response
			if err := json.NewDecoder(res.Body).Decode(&got); err != nil {
				t.Fatalf("decode response: %v", err)
			}
			if got != tc.want {
				t.Errorf("body = %+v, want %+v", got, tc.want)
			}
		})
	}
}

func TestGreetingOverHTTP(t *testing.T) {
	server := httptest.NewServer(newRouter())
	t.Cleanup(server.Close)

	res, err := server.Client().Post(server.URL+"/greetings", "application/json", strings.NewReader(`{"name":"Ada"}`))
	if err != nil {
		t.Fatalf("POST: %v", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want %d", res.StatusCode, http.StatusOK)
	}
	var got response
	if err := json.NewDecoder(res.Body).Decode(&got); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if got.Message != "Hello, Ada!" {
		t.Errorf("message = %q", got.Message)
	}
}
```

Call `Result` only after the handler finishes; it gives a response with a snapshot of the headers. `httptest.NewRequest` constructs an incoming server request, not an outgoing client request. For custom client requests, use `http.NewRequest` and `server.Client().Do`. The server test uses a real loopback listener, closes the response body, and registers server cleanup even if an assertion fails. A TLS test can use `httptest.NewTLSServer` and its `Client()`, which trusts that test server's certificate; do not disable certificate verification globally.

## ▶️ Step 3: Run and Interpret the Tests

```bash
go test -v ./...
go test -race ./...
go test -cover ./...
```

The verbose run should report `PASS` for `TestGreetingHandler`, its eight named subtests, and `TestGreetingOverHTTP`. The race detector needs a supported Go platform and a working C toolchain. Coverage reports which statements ran, not whether every relevant behavior was asserted. To check routing failures as well, add a request to an unknown path through `newRouter`.

If you later use `t.Parallel`, keep test fixtures isolated and synchronize shared state. Avoid real credentials and network dependencies in unit tests; inject fakes for those dependencies and separately test integration boundaries. The test server closes automatically through cleanup, and deleting the example directory removes the module and files.

---

## 🏁 Conclusion

The table tests cover the endpoint's response contract without a network listener, and the local server test verifies the router and HTTP client path. Extend the same pattern with authentication and storage tests when those dependencies become part of the API.
