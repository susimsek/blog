---
title: 'Go REST API İsteklerinde JSON Doğrulama'
publishedDate: '2026-10-28'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'JSON gövdesini sınırlayan, istek alanlarını doğrulayan ve geçersiz girdiler için öngörülebilir hatalar döndüren bir Go HTTP endpointi oluşturup test edin.'
thumbnail: '/images/go-json-request-validation-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

JSON verisini bir Go struct yapısına çözümlemek, isteği kabul etmenin yalnızca ilk adımıdır. İstemci çok büyük bir gövde, beklenmeyen bir alan, ikinci bir JSON değeri veya uygulama açısından anlamsız ama geçerli bir nesne gönderebilir. Bu yazıda her sınırı kontrol eden ve istemciye öngörülebilir yanıt veren küçük bir endpoint oluşturacağız.

## 🌟 Neler Oluşturacağız?

`POST /v1/orders`, ürün adı ve miktarı kabul edip doğrular ve normalize edilmiş değerleri geri döndürür. Yalnızca standart kütüphaneyi kullanır; sipariş oluşturmaz ve veritabanına bağlanmaz. Handler JSON hata yanıtları üretir: desteklenmeyen içerik türü için `415`, okuma 1 KiB sınırını aştığında `413`, geçersiz JSON veya yapı için `400`, alan doğrulama hataları için `422` döner. Daha önce oluşan bir hata, boyut sınırına ulaşılmadan okumayı durdurabilir. POST dışındaki istekler `405` ve `Allow` başlığı alır.

## 📋 Gereksinimler

- Go 1.22 veya üzeri, terminal ve `curl`; örnek Go 1.27.3 ile kontrol edilmiştir.
- Go struct yapıları, HTTP ve JSON hakkında temel bilgi. Harici paket veya servis gerekmez.

## 🛠️ Adım 1: Modülü Oluşturun

Yeni bir proje oluşturabileceğiniz bir dizinde şu komutları çalıştırın:

```bash
mkdir go-json-validation
cd go-json-validation
go mod init example.com/go-json-validation
```

## 🛠️ Adım 2: İsteği Çözümleyin ve Doğrulayın

Bu dizinde `main.go` dosyasını oluşturun:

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

[`http.MaxBytesReader`](https://pkg.go.dev/net/http#MaxBytesReader), güvenilir bir `Content-Length` olmasa bile okuma sırasında sınırı uygular; her iki çözümleme denemesinde de `*http.MaxBytesError` kontrol edilmelidir. `DisallowUnknownFields`, struct içinde tanımlanmayan alanları reddeder. İkinci `Decode` çağrısı `io.EOF` döndürmelidir; böylece sondaki boşluklara izin verilirken ikinci bir değer veya geçersiz veri reddedilir. İstek işaretçisi en üst düzeydeki `null` değerini nesneden ayırır; miktar işaretçisi ise eksik veya `null` miktarı geçersiz sayar. Ondalıklı miktar veya yanlış alan türü, alan doğrulama hatası olan `422` yerine `400` üretir.

Karakter sınırı, baştaki ve sondaki boşluklar temizlendikten sonra bayt veya görsel karakter kümelerini değil Unicode kod noktalarını sayar. Hata yanıtları çözümleyici hatalarını veya istek verisini bilerek geri yansıtmaz. [Go JSON belgelerinde](https://pkg.go.dev/encoding/json#Unmarshal) önemli sınırlar da açıklanır: struct anahtarları büyük/küçük harf duyarsız eşleşir, yinelenen anahtarlar sırayla işlenir ve geçersiz UTF-8 yerine Unicode değiştirme karakteri kullanılır. Bu örnek bu durumları reddetmez; sözleşmeniz gerektiriyorsa daha katı bir çözümleyici veya ek doğrulama kullanın. Parametreli `application/json` kabul edilir, ancak `application/problem+json` gibi diğer medya türleri kabul edilmez.

## ▶️ Adım 3: Endpointi Çalıştırın ve Deneyin

Modül dizininde sunucuyu başlatın:

```bash
go run .
```

Başka bir terminalde geçerli ve geçersiz bir istek gönderin:

```bash
curl -i -X POST http://127.0.0.1:8080/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"product":"  Keyboard  ","quantity":2}'
curl -i -X POST http://127.0.0.1:8080/v1/orders \
  -H 'Content-Type: application/json' \
  -d '{"product":" ","quantity":0}'
```

İlk yanıt `200 OK` ve `{"product":"Keyboard","quantity":2}` içeriğidir. İkinci yanıt `422 Unprocessable Entity` döndürür; yanıtta `error: "validation failed"` ve her iki alan için mesaj bulunur. İşiniz bittiğinde sunucuyu Ctrl+C ile durdurun.

## 🧪 Adım 4: Sözleşmeyi Test Edin

`main.go` ile aynı dizinde `main_test.go` dosyasını oluşturun:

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

`go test ./...` çalıştırın; tüm tablo testleri ağ portu açılmadan geçmelidir. Sondaki boşluk testi, boyut sınırının ilk JSON değerinden sonra da uygulandığını özellikle kontrol eder.

---

## 🏁 Sonuç

Endpoint artık HTTP, JSON yapısı ve uygulama doğrulamalarını ayırıyor; hata yolları da test ediliyor. Gerçek bir API'yi erişime açmadan önce kimlik doğrulama ve yetkilendirme, uygun TLS ve dağıtım sınırları ile kalıcı depolamaya özgü kontroller ekleyin; girdi doğrulama tek başına bu korumaları sağlamaz.
