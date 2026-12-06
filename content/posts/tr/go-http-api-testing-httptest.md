---
title: 'Go HTTP API Testleri: httptest Kullanımı'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Bir JSON endpointini yalnızca Go standart kütüphanesini kullanarak tablo odaklı handler testleri ve yerel HTTP sunucusuyla doğrulayın.'
thumbnail: '/images/go-http-api-testing-httptest-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

Bir HTTP endpointinin sözleşmesi başarılı yanıttan ibaret değildir: metotlar, başlıklar, hatalı girdiler ve hata yanıtları da önemlidir. Go standart kütüphanesi bu sözleşmeyi doğrudan test etmemizi, ardından ayrı bir uygulama başlatmadan gerçek bir yerel sunucuya istek göndermemizi sağlar.

## 🌟 Neleri Test Edeceğiz?

Küçük bir `POST /greetings` endpointi oluşturup iki şekilde doğrulayacağız. Alt testlerden oluşan bir tablo, handler'ı `httptest.NewRequest` ve `httptest.NewRecorder` ile çağıracak; ikinci test ise `httptest.NewServer` ve bir HTTP istemcisi kullanacak. İlki handler davranışını odaklı biçimde incelemek için, ikincisi ise yönlendiriciyi ve HTTP iletişimini yerel ağ arayüzü üzerinden sınamak için yararlıdır.

[httptest belgeleri](https://pkg.go.dev/net/http/httptest) bu yardımcıları açıklar. Bu yaklaşımların hiçbiri gerçek veritabanınıza, kimlik doğrulama sağlayıcınıza, ters vekil sunucunuza veya dağıtım ortamınıza yönelik testlerin yerini tutmaz.

## 📋 Gereksinimler

- Go 1.22 veya üstü; HTTP, JSON ve temel Go testleri hakkında bilgi. Örnek yalnızca standart kütüphaneyi kullanır; üçüncü taraf bağımlılık yoktur.
- Sunucu testi için yerel ağ arayüzünde bir dinleyici açma izni. Komutları yeni ve boş bir dizinde çalıştırın.

## 🛠️ Adım 1: Endpointi Oluşturun

Bir modül başlatın ve aşağıdaki iki dosyayı modülün kök dizinine yerleştirin:

```bash
go mod init example.com/greeting
```

`handler.go` dosyasını oluşturun. Endpoint, boş olmayan bir `name` içeren tek bir JSON nesnesi alır ve bir selamlama döndürür. Girdiyi 1 KiB ile sınırlar, bilinmeyen alanları ve ek JSON değerlerini reddeder; ayrıştırıcı hata ayrıntılarını istemciye göstermez.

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

Bu küçük örnekte kısa tutmak için yanıt yazma hataları göz ardı edilmiştir. Gerçek bir servis bağlantısı kesilen istemcileri hesaba katmalı ve kendi günlükleme ile girdi politikalarını uygulamalıdır. Bu endpointte kimlik doğrulama veya kalıcı veri saklama yoktur; olduğu gibi dağıtıma çıkarılması amaçlanmamıştır.

## 🧪 Adım 2: Tablo Odaklı Handler Testlerini Ekleyin

`handler_test.go` dosyasını oluşturun. Her satır yeni bir istek ve kaydediciyle başlar; böylece test senaryoları yanıt durumunu paylaşmaz. Gövde, biçim veya nesne anahtarlarının sırası karşılaştırılmak yerine JSON olarak ayrıştırılır.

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

`Result` metodunu yalnızca handler tamamlandıktan sonra çağırın; dönen yanıt başlıkların anlık görüntüsünü içerir. `httptest.NewRequest`, dışarı gönderilecek bir istemci isteği değil, sunucuya gelen bir istek oluşturur. Özel istemci istekleri için `http.NewRequest` ve `server.Client().Do` kullanın. Sunucu testi gerçek bir yerel dinleyici kullanır, yanıt gövdesini kapatır ve bir doğrulama başarısız olsa bile sunucunun kapatılmasını kaydeder. TLS testi için `httptest.NewTLSServer` ve o test sunucusunun sertifikasına güvenen `Client()` kullanılabilir; sertifika doğrulamasını genel olarak devre dışı bırakmayın.

## ▶️ Adım 3: Testleri Çalıştırın ve Sonuçları İnceleyin

```bash
go test -v ./...
go test -race ./...
go test -cover ./...
```

Ayrıntılı çalıştırmada `TestGreetingHandler`, adlandırılmış sekiz alt testi ve `TestGreetingOverHTTP` için `PASS` görülmelidir. Yarış durumu algılayıcısı desteklenen bir Go platformu ve çalışan bir C araç zinciri gerektirir. Kapsam raporu, hangi ifadelerin çalıştığını gösterir; ilgili her davranışın doğrulandığını garanti etmez. Yönlendirme hatalarını da kontrol etmek için `newRouter` üzerinden bilinmeyen bir yola istek ekleyin.

İleride `t.Parallel` kullanırsanız test verilerini birbirinden ayırın ve paylaşılan durumu eşzamanlayın. Birim testlerinde gerçek kimlik bilgileri ve ağ bağımlılıklarından kaçının; bu bağımlılıklar için sahte uygulamalar sağlayın ve entegrasyon sınırlarını ayrıca test edin. Test sunucusu temizlik işleviyle otomatik kapanır; örnek dizininin silinmesi modülü ve dosyaları kaldırır.

---

## 🏁 Sonuç

Tablo testleri endpointin yanıt sözleşmesini ağ dinleyicisi olmadan doğrularken yerel sunucu testi yönlendiriciyi ve HTTP istemci yolunu sınar. API'ye kimlik doğrulama ve veri saklama eklendiğinde aynı yaklaşımı bu bağımlılıkların testleriyle genişletebilirsiniz.
