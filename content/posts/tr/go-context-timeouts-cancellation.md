---
title: 'Go’da context.Context: Timeout ve İptal Edilebilir İşlemler'
publishedDate: '2026-10-10'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Go servislerinde istek zaman aşımını katmanlar arasında taşıyın, alt HTTP çağrılarını iptal edin ve timeout davranışını sızıntı oluşturmadan test edin.'
thumbnail: '/images/go-context-timeouts-cancellation-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
---

İsteği başlatan istemci ayrıldıktan sonra işlem devam ediyorsa kaynaklar gereksiz yere tüketilebilir. Go’daki `context.Context`, çağrı zinciri boyunca iptal sinyalini ve son tarihi taşır. Bu öğreticide küçük bir HTTP istemci fonksiyonu yazacak, süre sınırı koyacak ve isteğin iptal edildiğini doğrulayacağız.

## 🌟 Context Her Katmana Neden Ulaşmalı?

Context bir sinyaldir; çalışan bir goroutine’i kendiliğinden durdurmaz. Son tarih dolduğunda kod, bu sinyali izleyen bir API’ye context’i aktarmalı veya `ctx.Done()` kanalını kendisi kontrol etmelidir. Giden bir HTTP isteğinde `http.NewRequestWithContext`, context iptal edildiğinde taşımanın beklemeyi bırakmasını sağlar. Çağıran taraf yine de dönen hatayı ele almalı ve sahip olduğu diğer işleri durdurmalıdır.

Gelen bir sunucu isteğinin context’i zaten vardır. İstemci bağlantıyı kapattığında, istek iptal edildiğinde veya handler döndüğünde bu context iptal edilir. Bu isteğin türevi olan bir timeout, üst context’teki iptal sinyalini koruyarak servisin işlem bütçesini sınırlar.

## 📋 Gereksinimler

- Go kurulu olmalı; fonksiyon, hata ve HTTP isteği temelleri bilinmeli.
- Örnekler için `go mod init example.com/context-demo` komutuyla bir Go modülü oluşturulmalı.
- `net/http` hakkında temel bilgi yeterlidir; örneklerde yalnızca Go standart kütüphanesi kullanılır.

## 🛠️ Adım 1: Context’i Alt İsteğe Aktarın

Context’i fonksiyonun ilk parametresi yapın ve istek oluşturucusuna iletin. Çağıran iptal ettiğinde veya son tarih dolduğunda fonksiyon istek hatasıyla hızlıca döner.

```go filename="report.go" {10-11,16}
package report

import (
	"context"
	"fmt"
	"io"
	"net/http"
)

func Fetch(ctx context.Context, client *http.Client, endpoint string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", fmt.Errorf("rapor isteği oluşturulamadı: %w", err)
	}

	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("rapor alınamadı: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("rapor alınamadı: beklenmeyen durum %s", resp.Status)
	}

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return "", fmt.Errorf("rapor yanıtı okunamadı: %w", err)
	}
	return string(body), nil
}
```

Fonksiyon her çağrıda yeni istemci oluşturmak yerine `client` alır; böylece çağıran taraf bağlantı havuzunu tekrar kullanabilir ve taşıma politikasını yapılandırabilir. Üretimde güvenilmeyen yanıtları okurken boyutu sınırlayın ve her yanıt gövdesini kapatın.

## 🛠️ Adım 2: İşlem Sınırında Son Tarih Belirleyin

Kullanıcıya gösterilen süre bütçesini bilen katman timeout’u oluşturmalıdır. İstek erken başarılı olsa bile timer ve üst-alt context kaynaklarını serbest bırakmak için dönen iptal fonksiyonunu çağırın.

```go filename="main.go" {1-2,5,7}
ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
defer cancel()

client := &http.Client{}
body, err := report.Fetch(ctx, client, "http://127.0.0.1:8081/report")
if err != nil {
	if errors.Is(err, context.DeadlineExceeded) {
		log.Printf("rapor iki saniyelik bütçeyi aştı: %v", err)
		return
	}
	log.Printf("rapor alınamadı: %v", err)
	return
}

fmt.Println(body)
```

Bu kod, `return` kullanabilen bir fonksiyonun içine yerleştirilmelidir; import listesine `context`, `errors`, `fmt`, `log`, `net/http`, `time` ve yerel `report` paketi eklenir. `http.Client.Timeout` tüm isteği sınırlayabilir; ancak tek işlem birkaç alt çağrıdan oluşuyorsa context bu bütçeyi daha kolay taşır.

## 🛠️ Adım 3: HTTP Handler İçinde Daha Kısa Bir Bütçe Kullanın

`context.Background()` yerine `r.Context()` ile başlayın. Alt son tarih, istemcinin kalan süresinden daha kısa olabilir; istemciden gelen iptal sinyali de alt context’e aktarılır.

```go filename="handler.go" {2-3,5,7,11}
func (h *Handler) ServeReport(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 800*time.Millisecond)
	defer cancel()

	body, err := h.reports.Fetch(ctx, r.URL.Query().Get("source"))
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			http.Error(w, "rapor zaman aşımına uğradı", http.StatusGatewayTimeout)
			return
		}
		if errors.Is(err, context.Canceled) {
			return
		}
		http.Error(w, "rapor kullanılamıyor", http.StatusBadGateway)
		return
	}

	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = io.WriteString(w, body)
}
```

Gerçek handler’da `source` değerini kullanmadan önce doğrulayın. Her hatayı timeout yanıtına çevirmeyin: iptal edilmiş istemci isteği, upstream son tarihinden farklıdır; diğer upstream hataları da ayrı durum kodu ve log kaydı gerektirir.

## 🧪 Adım 4: Son Tarihin İsteği İptal Ettiğini Doğrulayın

`httptest` sunucusu, istek context’i sona erene kadar bekleyebilir. Aşağıdaki test istemciye kısa bir son tarih verir ve hata metinlerini karşılaştırmak yerine sarmalanmış hatayı `errors.Is` ile denetler.

```go filename="report_test.go" {14,18-19,21-22}
package report

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestFetchHonorsDeadline(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	}))
	defer server.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()

	_, err := Fetch(ctx, server.Client(), server.URL)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Fetch() hatası = %v, context deadline exceeded olmalı", err)
	}
}
```

`go test ./...` komutunu çalıştırın. Test kısa sürede geçmeli; sunucu handler’ı ilgisiz işleri tamamlamayı beklemek yerine iptal edilmiş isteği görür.

---

## 🏁 Sonuç

Context, isteğin süre bütçesini ve iptalini servis sınırları boyunca taşır; ancak her katman context’i aktarmalı ve iptale yanıt vermelidir. Üretime geçmeden önce yanıt gövdesi okumalarını sınırlandırın, servis bütçelerini ölçümlere göre belirleyin ve işlemin kullandığı her alt istemci için iptal testi ekleyin.
