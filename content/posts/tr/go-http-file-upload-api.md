---
title: 'Go ile Dosya Yükleme API’si Geliştirme'
publishedDate: '2026-11-27'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'İstek ve dosya boyutu sınırları, üretilen dosya adları ve hata temizliği içeren yerel bir multipart yükleme API’si geliştirin ve test edin.'
thumbnail: '/images/go-http-file-upload-api-thumbnail.webp'
topics:
  - id: go
    name: Go
    color: brown
---

Dosya yükleme uç noktası, güvenilmeyen bir istemciden veri alıp diske yazar. Bu yazıda girdiyi sınırlayan, istemcinin dosya adını kullanmayan ve yarım kalan dosyaları temizleyen küçük bir yerel API geliştireceğiz.

## 🌟 Neler Geliştireceğiz?

Uç nokta, `multipart/form-data` biçiminde `file` alanı altında tek bir dosya kabul eder. Baytları üretilen bir adla `./uploads` dizinine kaydeder ve adıyla boyutunu JSON olarak döndürür. İstek sınırı multipart ek yükü dahil 6 MiB, dosya sınırı ise 5 MiB'tır.

## 📋 Gereksinimler

- Go 1.27.x ve `curl`; örnek yalnızca Go standart kütüphanesini kullanır, üçüncü taraf bağımlılığı yoktur.
- macOS veya Linux, bir terminal ve yazılabilir, özel bir çalışma dizini. Sunucu `127.0.0.1:18080` adresini dinler; temizleme testi `TMPDIR` kullanır.

## 🛠️ Adım 1: Uç Noktayı Geliştirin

Boş bir dizin oluşturun ve `go mod init example.com/upload` komutuyla modülü başlatın. Aşağıdakini bu dizinde `main.go` olarak kaydedin:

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

`MaxBytesReader` yalnızca dosyayı değil, tüm istek gövdesini sınırlar. `ParseMultipartForm` dosya parçaları için 1 MiB'a kadar bellek kullanır ve kalanını geçici dosyalara yazabilir; `RemoveAll` bu geçici dosyaları siler. Büyük dosyalar kopyalamadan önce reddedilir ve sınırlı kopyalama ek bir boyut kontrolü sağlar. İstemcinin dosya adı hiçbir zaman yol olarak kullanılmaz: `CreateTemp` yapılandırılan dizinde benzersiz bir dosya oluşturur. Kopyalama veya kapatma başarısız olursa dosya silinir. Başarılı yükleme, bir operatör silene kadar kalır; yanıtın kaybolması da başarılı bir dosyayı geride bırakabilir.

## 🧪 Adım 2: Testleri Ekleyin

`main_test.go` dosyasını `main.go` ile aynı dizine kaydedin:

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

`go test -v ./...` komutunu çalıştırın. Testler dizin geçişi içeren bir dosya adını, geçersiz girdiyi, iki boyut sınırını, geçici dosyaların temizlenmesini ve depolama hatasını kapsar. Örnek disk dolması, başarısız kapatma veya silme, kesilen bağlantılar ve eşzamanlı yükü simüle etmez; gerçek bir dağıtım için bunları ayrıca sınayın.

## ▶️ Adım 3: Çalıştırın ve Doğrulayın

Sunucuyu `go run .` ile başlatın. Başka bir terminalde örnek dosyayı oluşturup yükleyin:

```bash
printf 'hello' > sample.txt
curl -i -F 'file=@sample.txt' http://127.0.0.1:18080/upload
```

`HTTP/1.1 201 Created` ve `{"name":"upload-123456789","size":5}` gibi bir JSON yanıtı bekleyin; üretilen son ek değişir. Dosya `./uploads` dizinine kaydedilir. Bozuk istek veya eksik alan `400`, desteklenmeyen metot `405`, boyut sınırlarından birinin aşılması `413`, depolama hatası ise `500` döndürür.

Sunucuyu Ctrl+C ile durdurun, ardından örnek dizininde `rm -rf uploads sample.txt` komutuyla test verilerini silin. Bu işlem dizini ve dosyayı kalıcı olarak siler; önce bulunduğunuz konumu kontrol edin.

### Güvenlik ve İşletim

Bu örnek yalnızca localhost içindir; internete açık bir servis değildir. Güvenilmeyen yerel kullanıcıların değiştiremeyeceği veya içine yazamayacağı özel bir yükleme dizini kullanın; `MkdirAll` mevcut dizinin izinlerini sıkılaştırmaz. Örnekte kimlik doğrulama, yetkilendirme, içerik taraması, dosya türü doğrulaması, kota veya hız sınırı, TLS ve yüklenen içeriğin güvenli sunumu yoktur. Dağıtımınıza uygun kontrolleri ekleyin, depolamayı web kökünün dışında tutun ve istek gövdesi, dosya adı veya diğer güvenilmeyen içerikleri günlüğe yazmayın. Temizleme başarısız olabilir ve süreç çökerse dosyalar kalabilir; depolama ve geçici dosyaları izleyip düzenli olarak temizleyin. İstek ve dosya sınırları, birden fazla isteğin toplam disk tüketimini sınırlamaz.

Go belgelerinde [`MaxBytesReader`](https://pkg.go.dev/net/http#MaxBytesReader), [`ParseMultipartForm`](https://pkg.go.dev/net/http#Request.ParseMultipartForm) ve [`CreateTemp`](https://pkg.go.dev/os#CreateTemp) açıklanmaktadır.

---

## 🏁 Sonuç

Sınırlandırılmış istekler ve üretilen depolama adları kullanan yerel bir yükleme API'si geliştirip test ettiniz. Servisi dışarı açmadan önce ortamınıza uygun erişim, içerik ve işletim kontrollerini ekleyin.
