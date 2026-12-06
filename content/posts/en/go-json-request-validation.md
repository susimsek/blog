---
title: 'Validate JSON Requests in Go REST APIs'
publishedDate: '2026-10-28'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
summary: 'Build and test a Go HTTP endpoint that limits JSON bodies, checks request fields, and returns predictable errors for invalid input.'
thumbnail: '/images/go-json-request-validation-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
  - id: 'security'
    name: 'Security'
    color: 'yellow'
---

Decoding JSON into a Go struct is only the first step in accepting a request. A client can send an oversized body, an unexpected field, a second JSON value, or a valid object that makes no sense to the application. This tutorial builds a small endpoint that checks each boundary and gives clients a predictable response.

## 🌟 What You'll Build

`POST /v1/orders` accepts a product name and quantity, validates them, and echoes the normalized values. It uses only the standard library and does not create an order or connect to a database. The handler returns JSON errors: `415` for an unsupported content type, `413` when reading exceeds 1 KiB, `400` for invalid JSON or shape, and `422` for field validation failures. An earlier error can stop reading before the size limit is reached. A non-POST request receives `405` and an `Allow` header.

## 📋 Prerequisites

- Go 1.22 or later, a terminal, and `curl`; the example was checked with Go 1.27.3.
- Familiarity with Go structs, HTTP, and JSON. No external packages or services are required.

## 🛠️ Step 1: Create a Module

Run these commands in a directory where you can create a new project:

```bash
mkdir go-json-validation
cd go-json-validation
go mod init example.com/go-json-validation
```

## 🛠️ Step 2: Decode and Validate the Request

Create `main.go` in that directory:

```go filename="main.go"
package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"
)

const maxBodyBytes = 1024

type orderRequest struct {
	Product  string `json:"product"`
	Quantity *int   `json:"quantity"`
}

type orderResponse struct {
	Product  string `json:"product"`
	Quantity int    `json:"quantity"`
}

type errorResponse struct {
	Error  string            `json:"error"`
	Fields map[string]string `json:"fields,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("write response: %v", err)
	}
}

func decodeError(w http.ResponseWriter, err error) {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		writeJSON(w, http.StatusRequestEntityTooLarge, errorResponse{Error: "body too large"})
		return
	}
	writeJSON(w, http.StatusBadRequest, errorResponse{Error: "invalid JSON body"})
}

func orderHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		writeJSON(w, http.StatusMethodNotAllowed, errorResponse{Error: "method not allowed"})
		return
	}
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "application/json" {
		writeJSON(w, http.StatusUnsupportedMediaType, errorResponse{Error: "content type must be application/json"})
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	defer r.Body.Close()
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var request *orderRequest
	if err := decoder.Decode(&request); err != nil {
		decodeError(w, err)
		return
	}
	if request == nil {
		writeJSON(w, http.StatusBadRequest, errorResponse{Error: "expected a JSON object"})
		return
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		decodeError(w, err)
		return
	}

	request.Product = strings.TrimSpace(request.Product)
	fields := make(map[string]string)
	if n := utf8.RuneCountInString(request.Product); n < 1 || n > 100 {
		fields["product"] = "must contain 1 to 100 characters"
	}
	if request.Quantity == nil || *request.Quantity < 1 || *request.Quantity > 100 {
		fields["quantity"] = "must be an integer from 1 to 100"
	}
	if len(fields) != 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorResponse{Error: "validation failed", Fields: fields})
		return
	}
	writeJSON(w, http.StatusOK, orderResponse{Product: request.Product, Quantity: *request.Quantity})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/v1/orders", orderHandler)
	server := &http.Server{
		Addr:              "127.0.0.1:8080",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	log.Fatal(server.ListenAndServe())
}
```

[`http.MaxBytesReader`](https://pkg.go.dev/net/http#MaxBytesReader) enforces the limit while reading, even without a trustworthy `Content-Length`; both decode attempts must check `*http.MaxBytesError`. `DisallowUnknownFields` rejects unknown struct fields. A second `Decode` must return `io.EOF`, allowing trailing whitespace but rejecting another value or garbage. The pointer to the request distinguishes top-level `null` from an object, while the quantity pointer treats a missing or `null` quantity as invalid. A fractional quantity or wrong field type is a `400`, not a field-validation `422`.

The character limit counts Unicode code points after trimming, not bytes or visual grapheme clusters. Error responses deliberately avoid echoing parser errors or request data. [Go's JSON documentation](https://pkg.go.dev/encoding/json#Unmarshal) also describes important limits: struct keys match case-insensitively, duplicate keys are processed in order, and invalid UTF-8 is replaced with the Unicode replacement character. This example does not reject those cases; use an explicitly stricter parser or additional validation when your contract requires it. It accepts `application/json` with parameters, but not other media types such as `application/problem+json`.

## ▶️ Step 3: Run and Exercise the Endpoint

Start the server in the module directory:

```bash
go run .
```

In another terminal, send a valid and an invalid request:

```bash
curl -i -X POST http://127.0.0.1:8080/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"product":"  Keyboard  ","quantity":2}'
curl -i -X POST http://127.0.0.1:8080/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"product":" ","quantity":0}'
```

The first response is `200 OK` with `{"product":"Keyboard","quantity":2}`. The second is `422 Unprocessable Entity` with `error: "validation failed"` and messages for both fields. Stop the server with Ctrl+C when finished.

## 🧪 Step 4: Test the Contract

Create `main_test.go` beside `main.go`:

```go filename="main_test.go"
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestOrderHandler(t *testing.T) {
	tests := []struct {
		name, method, contentType, body string
		status                          int
	}{
		{"valid", "POST", "application/json; charset=utf-8", `{"product":"  Keyboard  ","quantity":2}`, 200},
		{"method", "GET", "application/json", `{}`, 405},
		{"content type", "POST", "text/plain", `{}`, 415},
		{"empty", "POST", "application/json", ``, 400},
		{"malformed", "POST", "application/json", `{"product":`, 400},
		{"unknown field", "POST", "application/json", `{"product":"A","quantity":1,"admin":true}`, 400},
		{"wrong type", "POST", "application/json", `{"product":"A","quantity":"1"}`, 400},
		{"null object", "POST", "application/json", `null`, 400},
		{"array", "POST", "application/json", `[]`, 400},
		{"two values", "POST", "application/json", `{"product":"A","quantity":1} {}`, 400},
		{"trailing garbage", "POST", "application/json", `{"product":"A","quantity":1} x`, 400},
		{"missing quantity", "POST", "application/json", `{"product":"A"}`, 422},
		{"null quantity", "POST", "application/json", `{"product":"A","quantity":null}`, 422},
		{"invalid fields", "POST", "application/json", `{"product":" ","quantity":0}`, 422},
		{"oversized", "POST", "application/json", `{"product":"` + strings.Repeat("a", 1024) + `","quantity":1}`, 413},
		{"oversized trailing whitespace", "POST", "application/json", `{"product":"A","quantity":1}` + strings.Repeat(" ", 1024), 413},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest(tt.method, "/v1/orders", strings.NewReader(tt.body))
			r.Header.Set("Content-Type", tt.contentType)
			w := httptest.NewRecorder()
			orderHandler(w, r)
			if w.Code != tt.status {
				t.Fatalf("status = %d, want %d; body = %s", w.Code, tt.status, w.Body.String())
			}
			if got := w.Header().Get("Content-Type"); got != "application/json; charset=utf-8" {
				t.Fatalf("Content-Type = %q", got)
			}
			if tt.status == http.StatusMethodNotAllowed && w.Header().Get("Allow") != "POST" {
				t.Fatal("missing Allow: POST")
			}
			if tt.name == "valid" {
				var got orderResponse
				if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || got.Product != "Keyboard" || got.Quantity != 2 {
					t.Fatalf("unexpected response: %+v, error: %v", got, err)
				}
			} else {
				var got errorResponse
				if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || got.Error == "" {
					t.Fatalf("unexpected error response: %+v, error: %v", got, err)
				}
				if tt.name == "invalid fields" && (got.Fields["product"] == "" || got.Fields["quantity"] == "") {
					t.Fatalf("missing field errors: %+v", got.Fields)
				}
			}
		})
	}
}
```

Run `go test ./...`; all table cases should pass without opening a network port. The trailing-whitespace case specifically checks that the size limit also applies after the first JSON value.

---

## 🏁 Conclusion

The endpoint now separates transport, JSON shape, and application validation, with tests for the failure paths. Before exposing a real API, add authentication and authorization, appropriate TLS and deployment limits, and persistence-specific checks; input validation alone does not provide those protections.
