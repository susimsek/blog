---
title: 'Go’da Bağımlılık Enjeksiyonu ve Arayüzlerle Test'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Küçük bir arayüzle Go servisine bağımlılık enjekte edin; bellek içi adaptör ve sahte nesneyle doğrulama, hata ve iptali test edin.'
thumbnail: '/images/go-dependency-injection-interface-testing-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

Bir servis kendi veritabanı istemcisini oluşturduğunda, yalnızca iş kurallarını sınamak isteyen testler bile bu istemciyle ilgilenmek zorunda kalır. Bağımlılığı servise dışarıdan vermek sınırı görünür kılar ve testte küçük bir sahte uygulama kullanmayı sağlar.

## 🌟 Neler Geliştireceksiniz?

Bu rehberde bir profil sorgulama servisi, bellek içi uygulama ve başarılı sorgu, girdi doğrulama, bağımlılık hatası ve iptal için testler geliştireceksiniz. Örnek, kurucu üzerinden enjeksiyon ve yalnızca Go standart kütüphanesini kullanır. Bu yerel bir gösterimdir; veritabanı veya kimlik doğrulama sistemi değildir.

Go'da arayüzler örtük olarak uygulanır: Bir türün metot kümesi arayüzle eşleştiğinde ayrıca bildirim yapması gerekmez. Küçük arayüzü onu kullanan tarafta tanımlayın; her somut tür için arayüz eklemeyin. [Go arayüz turuna](https://go.dev/tour/methods/9) ve [testing paketi belgelerine](https://pkg.go.dev/testing) bakabilirsiniz.

## 📋 Gereksinimler

- Go 1.22 veya üzeri, bir terminal ve paketler, metotlar ve hatalar hakkında temel bilgi.
- Bu deponun dışında boş bir çalışma dizini. Harici modül veya çalışan servis gerekmez.

Modülü ve komut dizinini oluşturun:

```bash
mkdir go-di-example
cd go-di-example
go mod init example.com/go-di-example
mkdir -p cmd/demo
```

Kalan komutları `go-di-example` dizininden çalıştırın. Kaynaktaki modül yolu, `go mod init` komutuna verilen yolla eşleşmelidir.

## 🛠️ Adım 1: Tüketiciyi ve Bağımlılığını Tanımlayın

Modül kökünde `service.go` dosyasını oluşturun:

```go filename="service.go"
package profile

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

var ErrInvalidID = errors.New("invalid profile ID")

type Profile struct {
	ID   string
	Name string
}

type Reader interface {
	Find(ctx context.Context, id string) (Profile, error)
}

type Service struct {
	reader Reader
}

func NewService(reader Reader) (*Service, error) {
	if reader == nil {
		return nil, errors.New("profile reader is required")
	}
	return &Service{reader: reader}, nil
}

func (s *Service) Get(ctx context.Context, id string) (Profile, error) {
	id = strings.TrimSpace(id)
	if id == "" {
		return Profile{}, ErrInvalidID
	}
	profile, err := s.reader.Find(ctx, id)
	if err != nil {
		return Profile{}, fmt.Errorf("find profile: %w", err)
	}
	return profile, nil
}
```

`NewService` bağımlılığı alır, kendisi oluşturmaz. `Get`, okuyucuyu çağırmadan önce boş ID'yi reddeder, istek bağlamını iletir ve okuyucu hatalarını `%w` ile sarar; böylece çağıranlar [`errors.Is`](https://pkg.go.dev/errors#Is) kullanabilir. Kurucu nil arayüzü yakalar, ancak tür bilgisi taşıyan nil işaretçi içeren arayüzü yakalamaz: çağıranlar kullanılabilir bir uygulama vermelidir.

## 🛠️ Adım 2: Somut Adaptörü Bağlayın

`cmd/demo/main.go` dosyasını oluşturun. Main paketi, adaptörü seçip servise veren birleştirme noktasıdır. Adaptör yerel map'e erişmeden önce iptali kontrol eder.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"

	profile "example.com/go-di-example"
)

var errNotFound = errors.New("profile not found")

type memoryReader struct {
	profiles map[string]profile.Profile
}

func (r memoryReader) Find(ctx context.Context, id string) (profile.Profile, error) {
	if err := ctx.Err(); err != nil {
		return profile.Profile{}, err
	}
	result, ok := r.profiles[id]
	if !ok {
		return profile.Profile{}, errNotFound
	}
	return result, nil
}

func main() {
	reader := memoryReader{profiles: map[string]profile.Profile{
		"42": {ID: "42", Name: "Ada"},
	}}
	service, err := profile.NewService(reader)
	if err != nil {
		log.Fatal(err)
	}
	result, err := service.Get(context.Background(), " 42 ")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("%s: %s\n", result.ID, result.Name)
}
```

`memoryReader`, `Find` metodu sayesinde `Reader` arayüzünü karşılar. Map oluşturulduktan sonra yalnızca okunur; eşzamanlı yazmalar senkronizasyon gerektirir. Gerçek bir veritabanı adaptörü bağlam iptaline uymalı ve bilinçli bir bulunamadı sözleşmesi sunmalıdır. Kaynak sahibi adaptörler, hata durumları dahil, onları oluşturan kod tarafından kapatılmalıdır; bu bellek içi adaptörde kapatılacak kaynak yoktur.

## 🧪 Adım 3: Sınırı Sahte Uygulamayla Test Edin

Modül kökünde `service_test.go` dosyasını oluşturun. Sahte okuyucu çağrıları kaydeder ve yapılandırılmış sonucu veya hatayı döndürür; örnek adaptör gibi iptali de kontrol eder.

```go filename="service_test.go"
package profile

import (
	"context"
	"errors"
	"testing"
)

type fakeReader struct {
	result Profile
	err    error
	calls  int
	gotID  string
}

func (f *fakeReader) Find(ctx context.Context, id string) (Profile, error) {
	f.calls++
	f.gotID = id
	if err := ctx.Err(); err != nil {
		return Profile{}, err
	}
	return f.result, f.err
}

func TestNewServiceRejectsNil(t *testing.T) {
	if _, err := NewService(nil); err == nil {
		t.Fatal("expected an error for a nil reader")
	}
}

func TestServiceGet(t *testing.T) {
	backendErr := errors.New("backend unavailable")
	canceled, cancel := context.WithCancel(context.Background())
	cancel()

	tests := []struct {
		name      string
		ctx       context.Context
		id        string
		fake      fakeReader
		want      Profile
		wantErr   error
		wantCalls int
		wantID    string
	}{
		{name: "success", ctx: context.Background(), id: " 42 ",
			fake: fakeReader{result: Profile{ID: "42", Name: "Ada"}},
			want: Profile{ID: "42", Name: "Ada"}, wantCalls: 1, wantID: "42"},
		{name: "invalid", ctx: context.Background(), id: "  ", wantErr: ErrInvalidID},
		{name: "reader error", ctx: context.Background(), id: "42",
			fake: fakeReader{err: backendErr}, wantErr: backendErr, wantCalls: 1, wantID: "42"},
		{name: "canceled", ctx: canceled, id: "42",
			wantErr: context.Canceled, wantCalls: 1, wantID: "42"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			service, err := NewService(&tc.fake)
			if err != nil {
				t.Fatal(err)
			}
			got, err := service.Get(tc.ctx, tc.id)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("error = %v, want %v", err, tc.wantErr)
			}
			if got != tc.want {
				t.Errorf("profile = %#v, want %#v", got, tc.want)
			}
			if tc.fake.calls != tc.wantCalls || tc.fake.gotID != tc.wantID {
				t.Errorf("reader calls = %d, ID = %q; want %d, %q",
					tc.fake.calls, tc.fake.gotID, tc.wantCalls, tc.wantID)
			}
		})
	}
}
```

Geçersiz girdi durumu okuyucunun hiç çağrılmadığını doğrular. Hata ve iptal durumları, sarılmış hatayı metnine göre değil `errors.Is` ile doğrular. Sahte uygulama gerçek adaptörün saklama davranışını değil, servis davranışını test eder; veritabanı adaptörü eklendiğinde ayrıca entegrasyon testleri yazın. Her alt test kendi sahte uygulamasına sahiptir; bu değiştirilebilir sahte uygulama eşzamanlı kullanım için tasarlanmamıştır.

## ▶️ Adım 4: Çalıştırın ve Temizleyin

Testleri, yarış durumu algılayıcısını ve örneği çalıştırın:

```bash
go test ./...
go test -race ./...
go run ./cmd/demo
```

Testler başarılı olmalı ve komut `42: Ada` yazdırmalıdır. Yarış durumu algılayıcısı desteklenen bir platform ve C araç zinciri gerektirir; [gereksinimlere](https://go.dev/doc/articles/race_detector) bakın. İşiniz bittiğinde dizinden çıkın ve artık gerekmiyorsa yalnızca oluşturduğunuz örnek dizinini silin; sunucu veya harici kaynak başlatılmadı.

Gerçek bir serviste kimlikleri alana uygun doğrulayın, profili döndürmeden önce kimlik doğrulama ve yetkilendirme yapın, kimlik bilgilerini koruyun ve iç hataları istemcilere açmayın. Yalnızca boşlukları temizlemek bir güvenlik sınırı değildir. Adaptör davranışını, temizliği ve iptali gerçek altyapıyla da test edin.

---

## 🏁 Sonuç

Servis artık tüketicinin sahip olduğu tek bir arayüze bağlı; birleştirme noktası somut okuyucuyu, testler ise sahte uygulamayı sağlıyor. Bu yaklaşım servis kararlarını yalıtır, ancak sahte uygulama testleri entegrasyon veya güvenlik testlerinin yerini almaz.
