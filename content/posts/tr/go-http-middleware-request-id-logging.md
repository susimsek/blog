---
title: 'Go HTTP Middleware: Request ID, Logging ve Panic Recovery'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Doğrulanmış request ID, yapılandırılmış erişim logu ve güvenli panic recovery için net/http middleware’lerini birleştirin; 500 yanıtını test edin.'
thumbnail: '/images/go-http-middleware-request-id-logging-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

HTTP handler’ları genellikle aynı ortak davranışlara ihtiyaç duyar: isteği tanımlamak, sonucunu kaydetmek ve tek bir handler panic’inin sunucuyu sonlandırmasını önlemek. Go’da middleware, sıradan bir `http.Handler` sarmalayıcısıdır. Üç küçük sarmalayıcıyı birleştirip yanıtı ve ilişkilendirme başlığını test edeceğiz.

## 🌟 Küçük Bir Middleware Zincirini Anlamak Daha Kolaydır

Her middleware’in tek bir görevi ve zincirde net bir yeri olmalıdır. Request ID sarmalayıcısı kimliği istek context’ine ve yanıt başlığına ekler. Recovery sarmalayıcısı, henüz yanıt yazılmadıysa handler panic’ini genel bir 500 yanıtına çevirir. Erişim logu ise son durum kodunu ve geçen süreyi kaydeder.

Sıralama önemlidir: request ID hem recovery hem loglama katmanlarına ulaşmalı, loglama da recovery’nin yazdığı 500 yanıtını görmelidir. Recovery yalnızca `ServeHTTP` ile aynı goroutine’deki panic’leri yakalar; arka plan goroutine’lerindeki panic’leri yakalamaz.

## 📋 Gereksinimler

- `log/slog` için Go 1.21 veya üzeri kurulu olmalı ve `net/http` handler’ları tanınmalı.
- `go mod init example.com/http-middleware` komutuyla bir Go modülü oluşturulmalı.
- Yapılandırılmış loglar ve HTTP durum kodları hakkında temel bilgi olmalı.

## 🛠️ Adım 1: Request ID Oluşturun ve Doğrulayın

Bu dosyayı modül kökünde `middleware/middleware.go` konumuna yerleştirin. `X-Request-ID` başlığından yalnızca kısa ve kısıtlı ASCII değerleri kabul edin. Başlık eksik veya bozuksa rastgele bir kimlik üretin. Doğrulama, kontrol karakterlerinin ve çok uzun değerlerin loglara girmesini önler; başlığı bir kimlik doğrulama bilgisine dönüştürmez.

```go filename="middleware.go"
package middleware

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
)

type requestIDKey struct{}

func RequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-ID")
		if !validRequestID(id) {
			var err error
			id, err = newRequestID()
			if err != nil {
				http.Error(w, "request unavailable", http.StatusInternalServerError)
				return
			}
		}

		w.Header().Set("X-Request-ID", id)
		ctx := context.WithValue(r.Context(), requestIDKey{}, id)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func RequestIDFromContext(ctx context.Context) string {
	id, _ := ctx.Value(requestIDKey{}).(string)
	return id
}

func validRequestID(id string) bool {
	if len(id) == 0 || len(id) > 64 {
		return false
	}
	for i := 0; i < len(id); i++ {
		c := id[i]
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') || c == '-' || c == '_') {
			return false
		}
	}
	return true
}

func newRequestID() (string, error) {
	var raw [16]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(raw[:]), nil
}
```

Bu dosyanın import listesine `context` ekleyin; tam liste `context`, `crypto/rand`, `encoding/hex` ve `net/http` olur. Güvenilir bir gateway arkasındaki dağıtımlarda ID üretiminin gateway’e mi uygulamaya mı ait olacağını belirleyin. Geçerli biçimdeki bir ID’yi güvenilmeyen istemci de seçebilir.

## 🛠️ Adım 2: Durum Kodunu ve İstek Süresini Kaydedin

Nihai durum kodunu yakalamak için `ResponseWriter`’ı sarın; ara bilgilendirme yanıtlarını nihai saymadan iletin. Nihai durumu ancak alttaki `WriteHeader` döndükten sonra kaydedin: geçersiz durum yanıt başlamadan panic oluşturabilir ve recovery bu durumda 500 döndürebilmelidir. `FlushError`, `http.ResponseController` asıl writer üzerinde flush yapmadan önce örtük `200` durumunu kaydeder. Bu örnek doğrudan `http.Flusher` veya `http.Hijacker` tür kontrollerini korumaz; handler'larınız bu arayüzlere ihtiyaç duyuyorsa bakımı yapılan bir adaptör kullanın.

```go filename="middleware.go"
type statusWriter struct {
	http.ResponseWriter
	status int
}

func (w *statusWriter) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	if status >= 100 && status <= 199 && status != http.StatusSwitchingProtocols {
		w.ResponseWriter.WriteHeader(status)
		return
	}
	w.ResponseWriter.WriteHeader(status)
	w.status = status
}

func (w *statusWriter) Write(body []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(body)
}

func (w *statusWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

func (w *statusWriter) FlushError() error {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	return http.NewResponseController(w.ResponseWriter).Flush()
}

func AccessLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		recorder := &statusWriter{ResponseWriter: w}
		next.ServeHTTP(recorder, r)

		status := recorder.status
		if status == 0 {
			status = http.StatusOK
		}
		slog.Info("http request completed",
			"method", r.Method,
			"path", r.URL.Path,
			"status", status,
			"duration", time.Since(start),
			"request_id", RequestIDFromContext(r.Context()),
		)
	})
}
```

Bu kod `middleware.go` dosyasının devamıdır; import’lara `log/slog`, `time` ve `net/http` ekleyin. Kimlik bilgisi veya kişisel veri içerebileceğinden sorgu dizelerini ya da istek gövdelerini varsayılan olarak loglamayın. Yalnızca gecikme ve hataları incelemek için ekibinizin ihtiyaç duyduğu alanları ekleyin.

## 🛠️ Adım 3: Yanıt Tamamlanmadan Önce Panic’i Yakalayın

Panic değerini veya stack trace’i istemciye göndermeyin. İlişkilendirme için request ID ve panic değerinin türünü kaydedin; yalnızca handler henüz nihai yanıtı yazmadıysa genel bir yanıt döndürün. Yanıt başladıktan sonra temiz bir 500 yazılamaz; eksik gövdenin tamamlanmış görünmemesi için `http.ErrAbortHandler` ile yanıtı kesin. Zaten bu değerle oluşan panic'i de koruyun; aşağıdaki erişim logu kesilen yanıtlar için tamamlanmış istek kaydı üretmez.

```go filename="middleware.go"
func Recover(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		recorder, ok := w.(*statusWriter)
		if !ok {
			recorder = &statusWriter{ResponseWriter: w}
			w = recorder
		}

		defer func() {
			if recovered := recover(); recovered != nil {
				if recovered == http.ErrAbortHandler {
					panic(recovered)
				}
				slog.Error("http handler panicked",
					"request_id", RequestIDFromContext(r.Context()),
					"panic_type", fmt.Sprintf("%T", recovered),
				)
				if recorder.status == 0 {
					http.Error(w, "internal server error", http.StatusInternalServerError)
					return
				}
				panic(http.ErrAbortHandler)
			}
		}()

		next.ServeHTTP(w, r)
	})
}
```

Örneklerin tamamı için import listesi `context`, `crypto/rand`, `encoding/hex`, `fmt`, `log/slog`, `net/http` ve `time` olur. Recovery’yi doğrudan handler çağrısının çevresinde tutun. Handler’ın başlattığı goroutine kendi panic’ini ve yaşam döngüsünü yönetmelidir.

## 🛠️ Adım 4: Zinciri Birleştirip Çalıştırın

Request ID middleware’ini dışarıya koyun; böylece context tüm iç sarmalayıcılara ulaşır. Erişim logu recovery’yi sarmalar ve panic sonrasında yazılan 500 durumunu kaydeder.

```go filename="main.go"
package main

import (
	"io"
	"log"
	"net/http"
	"time"

	"example.com/http-middleware/middleware"
)

func main() {
mux := http.NewServeMux()
mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, "ok\n")
})
mux.HandleFunc("/panic", func(http.ResponseWriter, *http.Request) {
	panic("demonstration only")
})

handler := middleware.RequestID(
	middleware.AccessLog(
		middleware.Recover(mux),
	),
)

server := &http.Server{
	Addr:              ":8080",
	Handler:           handler,
	ReadHeaderTimeout: 5 * time.Second,
}
log.Fatal(server.ListenAndServe())
}
```

`main.go` dosyasını modül kökünde `go.mod` yanına yerleştirin ve orada `go run .` çalıştırın. Ardından `curl -i http://localhost:8080/panic` isteğini gönderin. Yanıt `500`, genel bir gövde ve `X-Request-ID` başlığı içermelidir. Sunucu logunda aynı ID ve durum görünür. `/healthz` isteği `200` ve `ok` döndürmelidir.

## 🧪 Adım 5: Panic Yanıtını Test Edin

Log biçimine bağımlı olmak yerine gözlemlenebilir sözleşmeyi test edin. Bu test, middleware’in genel bir 500 döndürdüğünü ve geçerli request ID’yi koruduğunu doğrular.

```go filename="middleware_test.go"
func TestRecoverReturnsGenericError(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/panic", func(http.ResponseWriter, *http.Request) {
		panic("secret detail")
	})
	handler := RequestID(AccessLog(Recover(mux)))

	req := httptest.NewRequest(http.MethodGet, "/panic", nil)
	req.Header.Set("X-Request-ID", "trace-42")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, req)

	if response.Code != http.StatusInternalServerError {
		t.Fatalf("durum = %d, %d olmalı", response.Code, http.StatusInternalServerError)
	}
	if response.Header().Get("X-Request-ID") != "trace-42" {
		t.Fatalf("request ID = %q, trace-42 olmalı", response.Header().Get("X-Request-ID"))
	}
	if strings.Contains(response.Body.String(), "secret detail") {
		t.Fatal("panic ayrıntısı yanıta sızdı")
	}
}
```

Testi `middleware/middleware_test.go` konumuna yerleştirin, `package middleware` bildirin ve `net/http`, `net/http/httptest`, `strings` ve `testing` paketlerini import edin. Modül kökünde `go test ./...` komutu geçmeli; panic ayrıntısı istemci yanıtında görünmemelidir.

Ara bilgilendirme yanıtını, flush işlemini, geçersiz durum kodunu ve yanıt başladıktan sonraki panic'i kontrol etmek için aynı dosyaya bu testleri ekleyin:

```go filename="middleware_test.go"
func TestInformationalResponseDoesNotCommitFinalStatus(t *testing.T) {
	recorder := &statusWriter{ResponseWriter: httptest.NewRecorder()}
	recorder.WriteHeader(http.StatusEarlyHints)
	if recorder.status != 0 {
		t.Fatalf("informational status committed response: %d", recorder.status)
	}
	recorder.WriteHeader(http.StatusNoContent)
	if recorder.status != http.StatusNoContent {
		t.Fatalf("final status = %d, want 204", recorder.status)
	}
}

func TestFlushCommitsResponse(t *testing.T) {
	recorder := &statusWriter{ResponseWriter: httptest.NewRecorder()}
	if err := http.NewResponseController(recorder).Flush(); err != nil {
		t.Fatal(err)
	}
	if recorder.status != http.StatusOK {
		t.Fatalf("status = %d, want 200", recorder.status)
	}
}

func TestRecoverInvalidStatusReturns500(t *testing.T) {
	handler := Recover(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(99)
	}))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))
	if response.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", response.Code)
	}
}

func TestRecoverAbortsCommittedResponse(t *testing.T) {
	handler := Recover(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte("partial"))
		panic("failure")
	}))
	defer func() {
		if got := recover(); got != http.ErrAbortHandler {
			t.Fatalf("panic = %v, want http.ErrAbortHandler", got)
		}
	}()
	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, "/", nil))
}
```

Testleri tekrar çalıştırdığınızda hepsi geçmelidir. `httptest.ResponseRecorder` ağ bağlantısının kesilmesini taklit etmez; kesilen yanıtı bir entegrasyon testinde gerçek HTTP sunucusuyla da sınayın.

---

## 🏁 Sonuç

Bu zincir her isteğe doğrulanmış bir ilişkilendirme kimliği verir, tamamlanan yanıtları kaydeder ve yanıtın başlayıp başlamadığına göre panic'i ele alır. Üretime geçmeden önce kesilen yanıtları gerçek bağlantı üzerinden test edin, gereken writer arayüzlerini koruyun ve request ID sağlayabilecek güvenilir proxy’leri belirleyin.
