---
title: 'Go’da Rate Limiting: net/http Middleware ve Token Bucket'
publishedDate: '2026-11-25'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'net/http middleware ile eşzamanlı isteklere dayanıklı, istemci başına token bucket oluşturun; burst ve yenilenme davranışını, HTTP 429 yanıtını ve proxy ile çoklu sunucu sınırlarını test edin.'
thumbnail: '/images/go-http-rate-limiting-token-bucket-thumbnail.webp'
readingTime: '10 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
---

Normal trafikte çalışan bir endpoint, tek bir istemci servisin işleyebileceğinden hızlı istek göndermeye başladığında güvenilirliğini kaybedebilir. Token bucket, sürdürülebilir istek hızını sınırlarken tanımlı büyüklükte kısa bir trafik patlamasına izin verir; middleware de bu politikayı handler’lardan ayrı tutar. Bu eğitimde standart kütüphaneyle istemci başına bir sınırlayıcı yazıp hem zamanlama hem HTTP davranışını doğrulayacağız.

## 🌟 Token Bucket Neden Kullanılır?

Kova belirli sayıda token ile başlar. Kabul edilen her istek bir token tüketir; token’lar, kova kapasitesine ulaşana kadar belirlenen hızda geri gelir. Örneğin saniyede beş token ve on token’lık burst kapasitesi, başlangıçta on isteğin hemen geçmesine izin verir; ardından saniyede beş token yeniler. Bu, her takvim saniyesinde sabit sayıda istek garantisi değildir: burst ve yenilenme, politikanın ayrı parçalarıdır.

Go [`net/http` Handler sözleşmesi](https://pkg.go.dev/net/http#Handler), middleware’i doğal bir seçim yapar: sarmalayıcı, sonraki handler’ı çağırabilir veya yanıt yazabilir. Go ekosistemindeki [`golang.org/x/time/rate`](https://pkg.go.dev/golang.org/x/time/rate) paketi, algoritmayı kendiniz öğretmeniz gerekmiyorsa bakımı yapılan bir seçenektir. Burada küçük bir uygulama kullanarak kova durumunu ve eşzamanlılık kontrolünü görünür kılacağız.

## 📋 Gereksinimler

- Go kurulu olmalı ve proje dizini oluşturma izni bulunan bir terminal kullanmalısınız.
- Go struct, interface ve HTTP durum kodları hakkında temel bilgi gerekir.
- Korumak istediğiniz bir HTTP handler bulunmalı. Örnek yalnızca Go standart kütüphanesini kullanır; harici modül gerekmez.

## 🛠️ Adım 1: Modülü Oluşturun

Örnek için ayrı bir modül oluşturun. Mevcut bir servise ekliyorsanız, servisin modülünü ve paket düzenini koruyun.

```bash
mkdir rate-limited-api
cd rate-limited-api
go mod init example.com/rate-limited-api
```

Komut `go.mod` dosyasını oluşturur. Aşağıdaki sınırlayıcı aynı paketteki `limiter.go` içinde veya sunucunun içe aktardığı bir pakette yer alabilir.

## 🛠️ Adım 2: Kovayı ve Middleware’i Uygulayın

`limiter.go` dosyasını oluşturun. Mutex hem map erişimini hem de kova güncellemelerini korur; böylece eşzamanlı iki istek aynı token’ı harcayamaz. Bir anahtar için gelen ilk istek dolu kovayla başlar. `allowAt`, testlerin bekleme yapmadan token yenilenmesini denetleyebilmesi için zamanı parametre alır; üretim middleware’i `time.Now` kullanır.

```go filename="limiter.go"
package main

import (
	"fmt"
	"math"
	"net"
	"net/http"
	"strconv"
	"sync"
	"time"
)

type bucket struct {
	tokens float64
	last   time.Time
}

type clientLimiter struct {
	mu      sync.Mutex
	buckets map[string]*bucket
	rate    float64 // saniyedeki token sayısı
	burst   float64
	now     func() time.Time
}

func newClientLimiter(tokensPerSecond float64, burst int) *clientLimiter {
	if tokensPerSecond <= 0 || math.IsNaN(tokensPerSecond) || math.IsInf(tokensPerSecond, 0) || burst < 1 {
		panic("rate sonlu ve pozitif, burst en az bir olmalı")
	}
	return &clientLimiter{
		buckets: make(map[string]*bucket),
		rate:    tokensPerSecond,
		burst:   float64(burst),
		now:     time.Now,
	}
}

func (l *clientLimiter) allow(key string) (bool, time.Duration) {
	return l.allowAt(key, l.now())
}

func (l *clientLimiter) allowAt(key string, now time.Time) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()

	b, ok := l.buckets[key]
	if !ok {
		b = &bucket{tokens: l.burst, last: now}
		l.buckets[key] = b
	}
	if elapsed := now.Sub(b.last).Seconds(); elapsed > 0 {
		b.tokens = math.Min(l.burst, b.tokens+elapsed*l.rate)
		b.last = now
	}
	if b.tokens >= 1 {
		b.tokens--
		return true, 0
	}

	seconds := (1 - b.tokens) / l.rate
	maxDuration := time.Duration(1<<63 - 1)
	if seconds >= float64(maxDuration)/float64(time.Second) {
		return false, maxDuration
	}
	return false, time.Duration(math.Ceil(seconds * float64(time.Second)))
}

func clientKey(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && host != "" {
		return host
	}
	return r.RemoteAddr
}

func (l *clientLimiter) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		allowed, wait := l.allow(clientKey(r))
		if !allowed {
			seconds := int64(math.Ceil(wait.Seconds()))
			if seconds < 1 {
				seconds = 1
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("Retry-After", strconv.FormatInt(seconds, 10))
			w.WriteHeader(http.StatusTooManyRequests)
			_, _ = fmt.Fprintln(w, `{"error":"rate limit exceeded"}`)
			return
		}
		next.ServeHTTP(w, r)
	})
}
```

Yeniden deneme süresi, `Retry-After` delta biçimi tam saniye kullandığı için yukarı yuvarlanır. Bu, bir token’ın ne zaman hazır olacağına dair ihtiyatlı bir işarettir; eşzamanlı başka bir istek o token’ı daha önce tüketebilir. Yanıt, rate limit aşımı için [RFC 6585 Bölüm 4’te](https://www.rfc-editor.org/rfc/rfc6585#section-4) tanımlanan `429 Too Many Requests` durumunu kullanır. İsteğe bağlı `Retry-After` alanı da [RFC 9110 Bölüm 10.2.3](https://www.rfc-editor.org/rfc/rfc9110#section-10.2.3) ile uyumludur.

## 🛠️ Adım 3: Rotaları Middleware ile Sarın

Önce normal mux’ınızı oluşturun, ardından sunucu sınırında bir kez sarın. Middleware’in hangi rotayı koruduğunu bilmesi gerekmez.

```go
package main

import (
	"log"
	"net/http"
	"time"
)

func main() {
mux := http.NewServeMux()
	mux.HandleFunc("/v1/reports", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})

limiter := newClientLimiter(5, 10)
server := &http.Server{
	Addr:              ":8080",
	Handler:           limiter.Middleware(mux),
	ReadHeaderTimeout: 5 * time.Second,
}
log.Fatal(server.ListenAndServe())
}
```

Sunucuyu `go run .` ile başlatın. Bu politikada bir istemci başlangıçtaki on token’lık burst kapasitesini kullanabilir. Sonraki istekler token’lar yenilendikçe kabul edilir. `curl` ile kısa sürede bir dizi istek gönderin: mevcut bütçe içindekiler `204` alır; fazlası `429`, JSON içerik türü ve `Retry-After` alır. Yenilenme için bekledikten sonra istekler yeniden kabul edilir. Rate limiter kimlik doğrulama, girdi doğrulama veya yetkilendirmenin yerine geçmez; bunları mevcut handler’larda uygulamaya devam edin.

## 🧪 Adım 4: Yenilenmeyi, Reddedilmeyi ve Eşzamanlılığı Test Edin

`limiter_test.go` dosyasını ekleyin. Sabit saat yenilenme kontrolünü kesin hale getirir; middleware testi de log çıktısına güvenmek yerine durum kodu ve yanıt başlığını doğrular.

```go filename="limiter_test.go"
package main

import (
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestBurstAndRefill(t *testing.T) {
	limiter := newClientLimiter(2, 2)
	now := time.Unix(0, 0)
	limiter.now = func() time.Time { return now }

	for i := 0; i < 2; i++ {
		if allowed, _ := limiter.allow("client"); !allowed {
			t.Fatal("başlangıç burst isteği reddedildi")
		}
	}
	if allowed, wait := limiter.allow("client"); allowed || wait != 500*time.Millisecond {
		t.Fatalf("üçüncü istek: allowed=%v wait=%v", allowed, wait)
	}
	now = now.Add(500 * time.Millisecond)
	if allowed, _ := limiter.allow("client"); !allowed {
		t.Fatal("bir token yenilendikten sonra istek reddedildi")
	}
}

func TestMiddlewareReturns429(t *testing.T) {
	limiter := newClientLimiter(1, 1)
	limiter.now = func() time.Time { return time.Unix(0, 0) }
	handler := limiter.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))

	for i, want := range []int{http.StatusNoContent, http.StatusTooManyRequests} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))
		if response.Code != want {
			t.Fatalf("istek %d: got %d, want %d", i+1, response.Code, want)
		}
		if i == 1 && response.Header().Get("Retry-After") != "1" {
			t.Fatalf("Retry-After = %q, want 1", response.Header().Get("Retry-After"))
		}
	}
}

func TestConcurrentRequestsRespectBurst(t *testing.T) {
	limiter := newClientLimiter(1, 10)
	now := time.Unix(0, 0)
	var accepted atomic.Int64
	var wg sync.WaitGroup
	for i := 0; i < 100; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if ok, _ := limiter.allowAt("same-client", now); ok {
				accepted.Add(1)
			}
		}()
	}
	wg.Wait()
	if got := accepted.Load(); got != 10 {
		t.Fatalf("%d istek kabul edildi; 10 bekleniyordu", got)
	}
}
```

Testleri race detector ile çalıştırın:

```bash
go test -race ./...
```

Yenilenme testi ilk iki isteği kabul etmeli, üçüncüyü yarım saniye bekleme ile reddetmeli ve bu süre sonunda bir isteği geçirmelidir. Middleware testi sırasıyla `204`, ardından `429` ve `Retry-After: 1` görmelidir; eşzamanlılık testi tam on isteği kabul etmelidir. `go test -race` veri yarışı bulmamalıdır.

## 🛠️ Adım 5: İstemci Kimliğini ve Dağıtım Sınırını Seçin

`RemoteAddr`, doğrudan TCP eşini tanımlar. Bir reverse proxy arkasında bu eş proxy olabilir; bu durumda tüm ziyaretçiler aynı kovayı paylaşır. İstemciler `X-Forwarded-For` değerini taklit edebileceğinden, güvenilir bir proxy başlığı temizleyip yeniden yazmadığı sürece bu değere doğrudan güvenmeyin. Güven proxy’sini edge katmanında yapılandırın veya kimliği doğrulanmış isteklerde doğrulanmış hesap ya da API anahtarı kimliğini kullanın. Giriş, sağlık kontrolü ve dahili rotalar için ayrı politikalar gerekip gerekmediğine de karar verin.

Bellek içi map’in iki bilinçli sınırı vardır. İlk olarak her anahtar süresiz saklanır; çok sayıda kaynak adresi gören herkese açık bir endpoint belleği sınırsız büyütebilir. Boşta kalan kayıtlar için süre sonu ve azami boyut ekleyin ya da sınırlı kapasiteli bir cache kullanın. İkinci olarak her süreç kendi kovalarını tutar; birden fazla replica etkin kotayı çarpar ve durumu paylaşmaz. Küresel kota için ortak bir depolama veya gateway seviyesinde limiter gerekir. Tek mutex tüm kova güncellemelerini de sıraya alır; bu basit tasarımı parçalamadan önce ölçüm yapın veya bakımı yapılan bir limiter kullanın.

---

## 🏁 Sonuç

Middleware artık açık bir politikayı uygular: anahtar başına burst kapasitesi, sürekli token yenilenmesi, eşzamanlı isteklere karşı güvenli tüketim ve retry ipucuyla standart `429` yanıtı. Üretime geçmeden önce sıradaki adım istemci durumunu sınırlayıp süresi dolan kayıtları temizlemek, ardından kimlik ve kota denetiminin güvenilir bir gateway’de mi yoksa ortak dağıtık bir depoda mı tutulacağını belirlemektir.
