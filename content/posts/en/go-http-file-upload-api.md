---
title: 'Build a File Upload API with Go'
publishedDate: '2026-11-27'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programming
summary: 'Build and test a local multipart upload endpoint with request and file size limits, generated filenames, and cleanup on failure.'
thumbnail: '/images/go-http-file-upload-api-thumbnail.webp'
topics:
  - id: go
    name: Go
    color: brown
---

An upload endpoint accepts data from an untrusted client and writes it to disk. This tutorial builds a small local API that bounds its input, ignores the supplied filename, and cleans up incomplete files.

## 🌟 What You Will Build

The endpoint accepts one `multipart/form-data` file under the `file` field. It stores the bytes in `./uploads` with a generated name and returns that name and the byte count as JSON. The request limit is 6 MiB including multipart overhead; the file limit is 5 MiB.

## 📋 Prerequisites

- Go 1.27.x and `curl`; the example uses only the Go standard library and has no third-party dependencies.
- macOS or Linux, a terminal, and a writable, private working directory. The server listens on `127.0.0.1:18080`; the cleanup test uses `TMPDIR`.

## 🛠️ Step 1: Implement the Endpoint

Create an empty directory and initialize a module with `go mod init example.com/upload`. Save the following as `main.go` in that directory:

```go filename="main.go"
package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const (
	maxRequest = 6 << 20
	maxFile    = 5 << 20
)

func uploadHandler(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			w.Header().Set("Allow", http.MethodPost)
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxRequest)
		err := r.ParseMultipartForm(1 << 20)
		if r.MultipartForm != nil {
			defer r.MultipartForm.RemoveAll()
		}
		if err == nil {
			_, err = io.Copy(io.Discard, r.Body)
		}
		if err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				http.Error(w, "request too large", http.StatusRequestEntityTooLarge)
			} else {
				http.Error(w, "invalid multipart request", http.StatusBadRequest)
			}
			return
		}

		files := r.MultipartForm.File["file"]
		if len(r.MultipartForm.Value) != 0 || len(r.MultipartForm.File) != 1 || len(files) != 1 {
			http.Error(w, "provide exactly one file field", http.StatusBadRequest)
			return
		}
		if files[0].Size > maxFile {
			http.Error(w, "file too large", http.StatusRequestEntityTooLarge)
			return
		}
		src, err := files[0].Open()
		if err != nil {
			http.Error(w, "unable to read upload", http.StatusInternalServerError)
			return
		}
		defer src.Close()

		dst, err := os.CreateTemp(dir, "upload-*")
		if err != nil {
			http.Error(w, "unable to store upload", http.StatusInternalServerError)
			return
		}
		name := dst.Name()
		keep := false
		defer func() {
			if !keep {
				os.Remove(name)
			}
		}()

		n, copyErr := io.Copy(dst, io.LimitReader(src, maxFile+1))
		closeErr := dst.Close()
		if copyErr != nil || closeErr != nil {
			http.Error(w, "unable to store upload", http.StatusInternalServerError)
			return
		}
		if n > maxFile {
			http.Error(w, "file too large", http.StatusRequestEntityTooLarge)
			return
		}
		keep = true
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(struct {
			Name string `json:"name"`
			Size int64  `json:"size"`
		}{filepath.Base(name), n})
	}
}

func main() {
	const dir = "./uploads"
	if err := os.MkdirAll(dir, 0700); err != nil {
		log.Fatal("cannot create upload directory")
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/upload", uploadHandler(dir))
	server := &http.Server{
		Addr:              "127.0.0.1:18080",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	log.Print("listening on 127.0.0.1:18080")
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("server stopped")
	}
}
```

`MaxBytesReader` limits the complete body, not just the file. `ParseMultipartForm` uses up to 1 MiB of memory for file parts and can spill the rest to temporary files; `RemoveAll` removes those temporary files. A larger file is rejected before copying, and the bounded copy provides another size check. The client filename is never used as a path: `CreateTemp` makes a unique file inside the configured directory. Failed copies and closes remove that file. A successful upload remains until an operator deletes it; a lost response can leave a successful file behind.

## 🧪 Step 2: Add Tests

Save `main_test.go` alongside `main.go`:

```go filename="main_test.go"
package main

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func request(t *testing.T, filename string, data []byte) *http.Request {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("file", filename)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest(http.MethodPost, "/upload", &body)
	r.Header.Set("Content-Type", form.FormDataContentType())
	return r
}

func TestUpload(t *testing.T) {
	dir := t.TempDir()
	w := httptest.NewRecorder()
	uploadHandler(dir).ServeHTTP(w, request(t, "../../outside.txt", []byte("hello")))
	if w.Code != http.StatusCreated {
		t.Fatalf("status = %d", w.Code)
	}
	var result struct {
		Name string `json:"name"`
		Size int64  `json:"size"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(result.Name, "upload-") || filepath.Base(result.Name) != result.Name || result.Size != 5 {
		t.Fatalf("unexpected result: %+v", result)
	}
	data, err := os.ReadFile(filepath.Join(dir, result.Name))
	if err != nil || string(data) != "hello" {
		t.Fatalf("stored data = %q, error = %v", data, err)
	}
}

func TestErrors(t *testing.T) {
	tests := []struct {
		name        string
		makeRequest func(*testing.T) *http.Request
		status      int
		missingDir  bool
	}{
		{"method", func(t *testing.T) *http.Request { return httptest.NewRequest(http.MethodGet, "/upload", nil) }, 405, false},
		{"malformed", func(t *testing.T) *http.Request {
			return httptest.NewRequest(http.MethodPost, "/upload", strings.NewReader("bad"))
		}, 400, false},
		{"file limit", func(t *testing.T) *http.Request { return request(t, "x", bytes.Repeat([]byte("a"), maxFile+1)) }, 413, false},
		{"body limit", func(t *testing.T) *http.Request { return request(t, "x", bytes.Repeat([]byte("a"), maxRequest+1)) }, 413, false},
		{"trailing body limit", func(t *testing.T) *http.Request {
			r := request(t, "x", []byte("a"))
			r.Body = io.NopCloser(io.MultiReader(r.Body, bytes.NewReader(bytes.Repeat([]byte("a"), maxRequest+1))))
			return r
		}, 413, false},
		{"storage", func(t *testing.T) *http.Request { return request(t, "x", []byte("a")) }, 500, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			target := dir
			if tc.missingDir {
				target = filepath.Join(dir, "missing")
			}
			w := httptest.NewRecorder()
			uploadHandler(target).ServeHTTP(w, tc.makeRequest(t))
			if w.Code != tc.status {
				t.Fatalf("status = %d, body = %s", w.Code, w.Body.String())
			}
			entries, err := os.ReadDir(dir)
			if err != nil {
				t.Fatal(err)
			}
			if len(entries) != 0 {
				t.Fatalf("unexpected files: %v", entries)
			}
		})
	}
}

func TestMissingFile(t *testing.T) {
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest(http.MethodPost, "/upload", &body)
	r.Header.Set("Content-Type", form.FormDataContentType())
	w := httptest.NewRecorder()
	uploadHandler(t.TempDir()).ServeHTTP(w, r)
	if w.Code != 400 {
		t.Fatalf("status = %d", w.Code)
	}
	_, _ = io.Copy(io.Discard, w.Result().Body)
	_ = w.Result().Body.Close()
}

func TestMultipartTemporaryFilesRemoved(t *testing.T) {
	temp := t.TempDir()
	dir := t.TempDir()
	t.Setenv("TMPDIR", temp)
	w := httptest.NewRecorder()
	uploadHandler(dir).ServeHTTP(w, request(t, "x", bytes.Repeat([]byte("a"), maxFile+1)))
	if w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d", w.Code)
	}
	entries, err := os.ReadDir(temp)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("temporary files remain: %v", entries)
	}
}
```

Run `go test -v ./...`. The tests cover a traversal-shaped filename, invalid input, both size limits, temporary-file cleanup, and a storage error. The example does not simulate disk-full, failed close or removal, interrupted connections, or concurrent load; exercise these separately for a real deployment.

## ▶️ Step 3: Run and Verify

Start the server with `go run .`. In another terminal, create a sample and upload it:

```bash
printf 'hello' > sample.txt
curl -i -F 'file=@sample.txt' http://127.0.0.1:18080/upload
```

Expect `HTTP/1.1 201 Created` and JSON such as `{"name":"upload-123456789","size":5}`; the generated suffix varies. The file is stored in `./uploads`. A malformed request or missing field returns `400`, an unsupported method `405`, either size limit `413`, and a storage failure `500`.

Stop the server with Ctrl+C, then remove the test data with `rm -rf uploads sample.txt` from the example directory. This permanently deletes that directory and file, so check your location first.

### Security and Operations

This is a localhost demonstration, not an Internet-facing service. Use a private upload directory that untrusted local users cannot replace or write to; `MkdirAll` does not tighten permissions of an existing directory. The example does not authenticate, authorize, scan content, validate file types, enforce quotas or rate limits, provide TLS, or safely serve uploaded content. Add those controls appropriate to your deployment, isolate storage outside any web root, and avoid logging request bodies, filenames, or other untrusted content. Cleanup can fail, and a process crash can leave files behind; monitor and reconcile storage and temporary files. Request and file limits do not bound total disk consumption across requests.

The Go documentation describes [`MaxBytesReader`](https://pkg.go.dev/net/http#MaxBytesReader), [`ParseMultipartForm`](https://pkg.go.dev/net/http#Request.ParseMultipartForm), and [`CreateTemp`](https://pkg.go.dev/os#CreateTemp).

---

## 🏁 Conclusion

You built and tested a local upload API with bounded requests and generated storage names. Before exposing it, add the missing access, content, and operational controls for your environment.
