---
title: 'net/http ve ServeMux ile Güvenilir HTTP Sunucuları'
publishedDate: '2026-11-26'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Standart Go kütüphanesiyle yöntem duyarlı ServeMux rotaları, sunucu zaman aşımı sınırları, kontrollü kapanış ve httptest kontrolleri içeren küçük bir HTTP API kurun.'
thumbnail: '/images/go-http-server-net-http-servemux-thumbnail.webp'
readingTime: '9 dk okuma'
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

Güvenilir bir HTTP servisi için yanıt veren bir handler tek başına yeterli değildir; rotalar açıkça tanımlanmalı, yavaş bağlantılar kaynakları süresiz tüketmemeli ve dağıtım sırasında devam eden istekler tamamlanabilmelidir. Bu yazıda Go standart kütüphanesiyle bu temeli kurup ağ portu açmadan yönlendirme davranışını test edeceğiz.

## 🌟 Bu Sunucuda Neler Olacak?

Ortaya sağlık kontrolü ve parametreli bir selamlama rotası sunan küçük bir JSON servisi çıkacak. Açıkça oluşturulan `ServeMux` yöntem davranışını görünür kılacak; `http.Server` ayarları ve sinyalle tetiklenen kapanış da bağlantıların ve süreç sonlandırmanın öngörülebilir olmasını sağlayacak.

## 📋 Gereksinimler

- Go 1.22 veya üzeri. Örnek, Go 1.22 ile gelen yönteme duyarlı ServeMux kalıplarını ve `Request.PathValue` özelliğini kullanıyor ([Go 1.22 sürüm notları](https://go.dev/doc/go1.22)).
- Bir terminal ve metin düzenleyici.
- Go fonksiyonları, struct yapıları ve modüller hakkında temel bilgi.

## 🛠️ Adım 1: Modülü Oluşturun

Başlangıç için üçüncü taraf yönlendiriciye veya sunucu bağımlılığına ihtiyaç yok.

```bash
mkdir reliable-http
cd reliable-http
go mod init example.com/reliable-http
```

## 🛠️ Adım 2: Rotaları ve Handler'ları Ekleyin

`main.go` dosyasını oluşturun. Rotanın başındaki `GET`, yalnızca bu yönteme izin verir; `HEAD` istekleri de `GET` kalıbıyla eşleşir. `{name}` değişkenine handler içinden `r.PathValue("name")` ile erişilir. Kalıp söz dizimi ve eşleşme kurallarının tamamı [`net/http` ServeMux belgelerinde](https://pkg.go.dev/net/http#ServeMux) açıklanıyor.

```go filename="main.go"
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

type greetingResponse struct {
	Message string `json:"message"`
}

func newMux() *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /v1/greetings/{name}", greetingHandler)
	return mux
}

func greetingHandler(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if name == "" || len(name) > 128 {
		http.Error(w, "Geçersiz ad", http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if err := json.NewEncoder(w).Encode(greetingResponse{Message: "Merhaba, " + name}); err != nil {
		log.Printf("selamlama yanıtı yazılamadı: %v", err)
	}
}

func main() {
	if err := run(); err != nil {
		log.Printf("sunucu hatayla durdu: %v", err)
		os.Exit(1)
	}
}

func run() error {
	server := &http.Server{
		Addr:              ":8080",
		Handler:           newMux(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    1 << 20,
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	serverErr := make(chan error, 1)
	go func() {
		serverErr <- server.ListenAndServe()
	}()
	log.Printf("%s adresinde dinleniyor", server.Addr)

	select {
	case err := <-serverErr:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return fmt.Errorf("dinleme hatası: %w", err)
	case <-ctx.Done():
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		if closeErr := server.Close(); closeErr != nil {
			log.Printf("sunucu zorla kapatılamadı: %v", closeErr)
		}
		return fmt.Errorf("kontrollü kapanış başarısız: %w", err)
	}

	if err := <-serverErr; !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("sunucu beklenmedik biçimde durdu: %w", err)
	}
	return nil
}
```

Açık mux, rota tablosunun doğrudan testlere verilmesini de kolaylaştırır. Bilinen bir yola yanlış yöntemle yapılan istek `405 Method Not Allowed` ve `Allow` başlığı alır; tanımsız bir yol ise `404 Not Found` döndürür.

## ▶️ Adım 3: Sunucuyu Çalıştırın

Modül dizininde servisi başlatın:

```bash
go run .
```

Başka bir terminalden iki rotayı ve yöntem uyuşmazlığını kontrol edin:

```bash
curl -i http://localhost:8080/healthz
curl -i http://localhost:8080/v1/greetings/Ada
curl -i -X POST http://localhost:8080/v1/greetings/Ada
```

`/healthz` için `204 No Content`, selamlama rotası için `{"message":"Merhaba, Ada"}` gövdeli JSON `200 OK`, `POST` isteği içinse `405 Method Not Allowed` bekleyin. Son yanıttaki `Allow` başlığı bu yolun kabul ettiği yöntemleri gösterir.

## 🧪 Adım 4: Ağ Dinleyicisi Açmadan Rotaları Test Edin

`httptest.NewRecorder`, mux isteği işlerken yanıtı bellekte tutar. Aşağıdaki kodu `main_test.go` dosyasına ekleyin; yalnızca handler'ın yanıt verip vermediğini değil, istemcilerin dayandığı sözleşmeyi de denetler.

```go filename="main_test.go"
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGreetingRoute(t *testing.T) {
	mux := newMux()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/v1/greetings/Ada", nil)
	mux.ServeHTTP(recorder, request)

	response := recorder.Result()
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		t.Fatalf("durum kodu = %d, beklenen %d", response.StatusCode, http.StatusOK)
	}
	if got := response.Header.Get("Content-Type"); got != "application/json; charset=utf-8" {
		t.Fatalf("Content-Type = %q", got)
	}

	var body greetingResponse
	if err := json.NewDecoder(response.Body).Decode(&body); err != nil {
		t.Fatalf("yanıt çözümlenemedi: %v", err)
	}
	if body.Message != "Merhaba, Ada" {
		t.Fatalf("mesaj = %q, beklenen %q", body.Message, "Merhaba, Ada")
	}
}

func TestGreetingRejectsOtherMethods(t *testing.T) {
	mux := newMux()
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/v1/greetings/Ada", nil)
	mux.ServeHTTP(recorder, request)

	response := recorder.Result()
	defer response.Body.Close()
	if response.StatusCode != http.StatusMethodNotAllowed {
		t.Fatalf("durum kodu = %d, beklenen %d", response.StatusCode, http.StatusMethodNotAllowed)
	}
	if !strings.Contains(response.Header.Get("Allow"), "GET") {
		t.Fatalf("Allow = %q, GET yöntemini içermeli", response.Header.Get("Allow"))
	}
}
```

Testleri çalıştırın:

```bash
go test ./...
```

Her iki test de geçmelidir. İlki JSON yanıt biçimini ve içerik türünü, ikincisi ise desteklenmeyen yöntemle bulunmayan rota arasındaki farkı korur.

## 🛠️ Adım 5: Sınırları Belirleyip Dağıtım Ayarlarını Gözden Geçirin

[`http.Server` alanları](https://pkg.go.dev/net/http#Server), başlıkların ve isteklerin okunma, yanıtların yazılma ve boşta kalan bağlantıların açık tutulma sürelerini sınırlar. `MaxHeaderBytes` gövde boyutunu değil başlıkları sınırlar; gövde kabul eden endpoint'lerde `http.MaxBytesReader` ile ayrıca boyut limiti uygulayın, içerik türünü ve çözümlenen girdiyi doğrulayın. Buradaki `ReadTimeout` ve `WriteTimeout` değerleri küçük bir API için seçildi; dosya yükleme veya akış yanıtları için her zaman uygun değildir.

Sinyal geldiğinde kod, devam eden isteklerin tamamlanmasına süre tanımak için [`Server.Shutdown`](https://pkg.go.dev/net/http#Server.Shutdown) metodunu son tarihli bir context ile çağırır. Süre dolarsa bağlantılar zorla kapatılır ve kapanış hatası raporlanır. Örnek, 8080 portunda şifresiz HTTP sunar; üretimde yalnızca güvenilir bir ağda ya da doğru yapılandırılmış TLS sonlandıran bir proxy arkasında erişilebilir olmalıdır. İstemci veya şema bilgisini taşıyan yönlendirme başlıklarına her kaynaktan güvenmeyin.

Handler'ların çalışma süresini de sınırlayın: alt servislere çağrılarda `r.Context()` kullanın, yanıt başlıkları veya gövde baytları gönderildikten sonra ikinci bir yanıt yazmayın. Yazma hatasını kayda geçirin; gönderilmiş bir durum kodunu sonradan değiştirmek mümkün değildir. Uzun süreli akış endpoint'leri farklı bir sunucu yapılandırması gerektirebileceğinden `WriteTimeout` değerini dikkatle belirleyin.

---

## 🏁 Sonuç

Açık bir `ServeMux`, sınırlandırılmış `http.Server`, sinyalle kontrollü kapanış ve `httptest` kontrolleri; HTTP davranışını bir framework arkasına saklamadan güvenilir bir standart kütüphane temeli sağlar. Üretime geçmeden önce atılacak bir sonraki adım, çalışacağı ortamın TLS sınırını tanımlayıp doğrulamaktır.
