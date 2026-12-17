---
title: 'Go Servislerinde Graceful Shutdown ve Health Check'
publishedDate: '2026-08-01'
updatedDate: '2026-11-30'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Go HTTP servisinde liveness ve readiness kontrollerini ayırın; SIGINT veya SIGTERM geldiğinde açık istekleri süre sınırı içinde tamamlayıp servisi düzenli kapatın.'
thumbnail: '/images/go-graceful-shutdown-health-checks-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'microservice'
    name: 'Mikroservis'
    color: 'orange'
  - id: 'reliability'
    name: 'Güvenilirlik'
    color: 'green'
---

Bir Go servisi yeniden başlatılırken yeni istekleri kabul etmeyi bırakmalı, ancak başlamış olanları yarıda kesmemelidir. Health check’ler yük dengeleyicinin bu geçişi yönetmesine yardımcı olur; bunun için liveness ile readiness farklı koşulları anlatmalıdır. Bu rehberde söz konusu kontrolleri süre sınırı olan bir HTTP kapatma akışına bağlayacak ve dağıtımdan önce davranışı nasıl sınayacağınızı göreceksiniz.

## 🌟 Health Check ve Düzenli Kapatma Neden Birlikte Ele Alınmalı?

Liveness, sürecin çalışabilir durumda olup olmadığını; readiness ise yeni trafik alıp almaması gerektiğini bildirir. Bu kontrolleri ayırmak, geçici bir bağımlılık arızasının sağlıklı süreçleri tekrar tekrar başlatmasına engel olur. Başlangıçta, bağımlılıklar toparlanırken veya kapatma sırasında servis `/livez` için başarılı bir durum kodu, `/readyz` için `503` döndürebilir.

Sonlandırma sinyali alındığında servis önce kendisini hazır değil olarak işaretler. Yönlendirme katmanının bu değişikliği görmesi için kısa bir süre tanır, ardından `http.Server` üzerinden normal isteklerin tamamlanmasını bekler. Bekleme süresine sınır koymak önemlidir; takılı kalan bir handler, sürecin çalışma ortamının sonlandırma süresini aşmasına neden olmamalıdır.

```mermaid
flowchart LR
  accTitle: Kontrollü kapanış sırası
  accDescr: Sonlandırma sinyali readiness durumunu false yapar, drain süresini bekler ve zaman aşımlı kapanışı başlatır. Başarıyla tamamlanırsa çıkılır; hata veya zaman aşımında aktif bağlantılar kapatılır.
  A[Sonlandırma sinyali] --> B[Readiness kapalı] --> C[Boşaltma beklemesi] --> D[Zaman sınırlı Shutdown]
  D -->|Tamamlandı| E[Çıkış]
  D -->|Hata veya zaman aşımı| F[Aktif bağlantıları kapat]
```

## 📋 Gereksinimler

- `sync/atomic.Bool` kullanıldığı için Go 1.19 veya üzeri.
- `SIGTERM` sinyalini servis sürecine ileten POSIX benzeri bir çalışma ortamı; container platformları genellikle bu sinyali kullanır.
- HTTP kontrolleri için `curl`. Sunucu yalnızca Go standart kütüphanesini kullanır.

Komutları Go modülünün kök dizininde çalıştırın. Aşağıdaki kök handler yalnızca örnek amaçlıdır; kendi servis handler’larınızı bu noktaya ekleyin.

## 🛠️ Adım 1: Health Check Sözleşmesini Belirleyin

`/livez` kontrolünü veritabanı veya aşağı akış servislerinin durumundan bağımsız tutun. Liveness kontrolü geçici bir bağımlılık sorununda başarısız olursa düzenleyici tüm replikaları aynı anda yeniden başlatabilir ve zaten sorunlu olan bağımlılığa daha fazla yük bindirebilir. Readiness ise gerekli başlangıç işlemlerinin tamamlanıp tamamlanmadığını ve servisin iş kabul edip etmediğini gösterebilir.

Handler’lar ile kapatma akışının paylaşacağı readiness durumu için küçük bir atomik bayrak kullanın. Health yanıtları hızlı olmalı, kararlı kalmalı ve içerideki bağımlılıklara ait ayrıntıları açığa çıkarmamalıdır. Her probe isteğinde pahalı bir bağımlılık sorgusu çalıştırmak yerine readiness’i uygulamanın kendi durumuna göre güncelleyin.

## 🛠️ Adım 2: Sinyalleri Sınırlandırılmış HTTP Kapatmasına Bağlayın

Aşağıdaki içeriği `main.go` olarak kaydedin. Örnekte harici bağımlılık olmadığı için servis başlangıçta hazırdır; gerçek bir uygulamada readiness’i gerekli başlatma adımları tamamlandıktan sonra açın. Kapatma sırasında bayrak önce indirilir, kısa bir beklemenin ardından `Shutdown` zaman aşımıyla çağrılır; süre dolarsa `Close` kalan bağlantıları keser.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"sync/atomic"
	"syscall"
	"time"
)

const (
	drainDelay      = 2 * time.Second
	shutdownTimeout = 20 * time.Second
)

func main() {
	if err := run(); err != nil {
		log.Printf("sunucu hatayla kapandı: %v", err)
		os.Exit(1)
	}
}

func run() error {
	var ready atomic.Bool
	defer ready.Store(false)

	mux := http.NewServeMux()
	registerHealthChecks(mux, &ready)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	server := &http.Server{
		Addr:              ":8080",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	signalCtx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	listener, err := net.Listen("tcp", server.Addr)
	if err != nil {
		return fmt.Errorf("%s adresinde dinleme başlatılamadı: %w", server.Addr, err)
	}

	serveErr := make(chan error, 1)
	ready.Store(true)
	go func() {
		serveErr <- server.Serve(listener)
	}()

	select {
	case err := <-serveErr:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return fmt.Errorf("HTTP sunucusu çalıştırılamadı: %w", err)
	case <-signalCtx.Done():
		log.Print("kapatma sinyali alındı; readiness kapatılıyor")
	}

	// Sinyal yönlendirmesini bırak; yeni bir kesme sinyali varsayılan davranışı kullanabilsin.
	stop()
	ready.Store(false)
	time.Sleep(drainDelay)

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("düzenli kapatma tamamlanamadı: %v; açık bağlantılar kapatılıyor", err)
		if closeErr := server.Close(); closeErr != nil {
			return fmt.Errorf("kapatma başarısız: %v; zorla kapatma da başarısız: %w", err, closeErr)
		}
		return fmt.Errorf("kapatma süresi aşıldı: %w", err)
	}

	if err := <-serveErr; err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("HTTP sunucusu çalıştırılamadı: %w", err)
	}
	log.Print("sunucu düzenli biçimde kapandı")
	return nil
}

func registerHealthChecks(mux *http.ServeMux, ready *atomic.Bool) {
	mux.HandleFunc("/livez", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("/readyz", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if !ready.Load() {
			http.Error(w, "not ready", http.StatusServiceUnavailable)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
}
```

`signal.NotifyContext`, kesme veya sonlandırma sinyalini context iptaline dönüştürür. Sinyal yönetimi sona erdiğinde dönen `stop` fonksiyonunu çağırın. Burada bu çağrı bekleme aralığından önce yapılır; böylece ikinci bir kesme sinyali kapatma context’ine yutulmaz. Ayrıntılar için [`os/signal` belgelerine](https://pkg.go.dev/os/signal) bakın.

Zaten iptal edilmiş olan `signalCtx` context’ini `Shutdown` metoduna vermeyin; bu durumda açık istekleri tamamlama fırsatı kalmaz. `Server.Shutdown`, dinleyicileri ve boşta bağlantıları kapatır, ardından aktif HTTP isteklerinin tamamlanmasını verilen context’in süresi dolana kadar bekler. Ayrı timeout ve `Close` yedeği beklemeyi sınırlar ve zorla kapatma davranışını açık hâle getirir. Ayrıntılar [`http.Server.Shutdown` belgesinde](https://pkg.go.dev/net/http#Server.Shutdown) yer alır.

## 🛠️ Adım 3: Probe’ları ve Çalışma Ortamının Süresini Eşleştirin

Trafik yönlendirmesi için `/readyz`, süreç canlılığı için `/livez` kullanın. Başlangıç işlemleri uzunsa ayrı bir startup probe tanımlayabilirsiniz. Bu probe `/readyz` adresini denetlerken uygulama hazır olduğunu bildirene kadar başarısız yanıt alır.

Aşağıdaki Kubernetes pod şablonu parçası, sürece kapanması için toplam 30 saniye tanır. Örnek kod yönlendirme değişikliklerinin yayılması için en fazla iki, istekleri boşaltmak için yirmi saniye kullanır; geriye süreç ek yükü için zaman kalır. Değerleri platforma, istek sürelerine ve uygulamanın temizleme işlemlerine göre ayarlayın.

```yaml
spec:
  terminationGracePeriodSeconds: 30
  containers:
    - name: api
      ports:
        - name: http
          containerPort: 8080
      startupProbe:
        httpGet:
          path: /readyz
          port: http
        periodSeconds: 5
        failureThreshold: 24
      readinessProbe:
        httpGet:
          path: /readyz
          port: http
        periodSeconds: 5
        timeoutSeconds: 2
        failureThreshold: 3
      livenessProbe:
        httpGet:
          path: /livez
          port: http
        periodSeconds: 10
        timeoutSeconds: 2
        failureThreshold: 3
```

Sinyal işlenince readiness hemen yerel olarak kapanır; ancak yönlendirme katmanının değişikliği görmesi biraz sürebilir. `drainDelay` değerini her ortamda aynı varsaymak yerine gerçek yayılma süresini gözlemleyerek belirleyin. Çalışma ortamının toplam sonlandırma süresi; bu beklemeyi, `Shutdown` timeout’unu ve uygulamanın kendi temizleme süresini karşılamalıdır.

## 🧪 Adım 4: Health Yanıtlarını ve Kapatmayı Doğrulayın

Aşağıdaki testi `main_test.go` dosyasına ekleyin. Test, servis hazır değilken liveness yanıtının olumlu kaldığını; readiness’in ise uygulama durumu değiştiğinde güncellendiğini doğrular.

```go filename="main_test.go"
package main

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestHealthEndpoints(t *testing.T) {
	var ready atomic.Bool
	mux := http.NewServeMux()
	registerHealthChecks(mux, &ready)

	checkStatus := func(path string, want int) {
		t.Helper()
		request := httptest.NewRequest(http.MethodGet, path, nil)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != want {
			t.Fatalf("GET %s status = %d, want %d", path, response.Code, want)
		}
	}

	checkStatus("/livez", http.StatusNoContent)
	checkStatus("/readyz", http.StatusServiceUnavailable)
	ready.Store(true)
	checkStatus("/readyz", http.StatusNoContent)
}
```

Testleri çalıştırıp sunucuyu başlatın; başka bir terminalden endpoint’leri kontrol edin:

```sh
go test ./...
go run .
```

```sh
curl -i http://127.0.0.1:8080/livez
curl -i http://127.0.0.1:8080/readyz
```

Servis hazırken iki istek de `204 No Content` döndürmelidir. `Ctrl+C` ile kesme sinyali gönderin veya çalıştırılabilir dosyaya `SIGTERM` iletin: readiness kapanır, servis boşaltma aralığını bekler ve aktif istekler bitince çıkar. Boşaltmayı sınamak için birkaç saniye süren gerçek bir isteği başlatın, istek sürerken sinyal gönderin ve istemcinin yanıtı süreç kapanmadan aldığını doğrulayın. Bir istek 20 saniyelik kapatma sınırını aşarsa süresiz beklenmez; açık bağlantı `Close` yedeğiyle kesilir.

## 🛠️ Adım 5: Normal HTTP Akışının Dışındaki Bağlantıları Yönetin

`Shutdown` tüm bağlantı türlerini yöneten bir süreç koordinatörü değildir. WebSocket gibi HTTP tarafından devralınmış bağlantıları kapatmaz veya bitmelerini beklemez. Böyle bağlantılar kullanan uygulamalar, bağlantı yöneticisine kapatma sinyali vermeli ve oturumların tamamlandığını ayrıca izlemelidir. Arka plan worker’ları için de açık bir durdurma sinyali ve süreç dönmeden önce bir bekleme adımı gerekir.

Diğer sık hatalar arasında `Shutdown` çağrısından sonra readiness’i kapatmak, shutdown için iptal edilmiş sinyal context’ini kullanmak ve her `http.ErrServerClosed` sonucunu uygulama hatası saymak bulunur. Health endpoint’lerinde secret veya pahalı kontroller bulundurmayın; normal sunucu kapanışını gerçek `Serve` hatalarından ayırın ve düzenleyicinin sonlandırma süresini tüm kapatma bütçesini karşılayacak şekilde belirleyin.

---

## 🏁 Sonuç

Servis artık liveness’i readiness’den bağımsız bildiriyor, kapanmadan önce trafiğe hazır olmadığını söylüyor ve normal isteklerin tamamlanması için sınırlı bir süre tanıyor. Üretim için sonraki adım, readiness’i gerçek bağımlılık ve worker durumuna bağlamak; ardından gerçek çalışma ortamındaki sonlandırma sınırını yavaş bir istekle sınamaktır.
