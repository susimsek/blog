---
title: 'Goroutine ve Channel ile Go’da Eşzamanlılık'
publishedDate: '2026-07-15'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Goroutine ve channel kullanarak sınırlı bir Go iş havuzu kurun; context ile zaman sınırını ve iptali taşıyıp sıralama, hata ve kapanış davranışını test edin.'
thumbnail: '/images/go-concurrency-goroutines-channels-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'concurrency'
    name: 'Eşzamanlılık'
    color: 'purple'
  - id: 'async-tasks'
    name: 'Asenkron Görevler'
    color: 'blue'
---

Go’da eşzamanlı iş başlatmak kolaydır; ancak işin tamamlandığından emin olmak ve iptal geldiğinde goroutine’leri çalışmaya devam eder durumda bırakmamak daha fazla özen ister. Bu yazıda paralel iş sayısını sınırlayan, sonuçları giriş sırasına göre döndüren ve çağıran iptal ettiğinde kapanan küçük bir iş havuzu kuracağız.

## 🌟 Bu Örnekte Neler Kuracağız?

Örnek, bir tamsayı listesini sabit sayıda goroutine ile işler. `jobs` channel’ı üreticiyle worker’lar arasında geri basınç sağlar; `results` channel’ındaki sonuçları tek bir toplayıcı ele alır; `context` ise çağıranın hattı durdurmasına imkân verir. Bu yaklaşım bağımsız API çağrılarına ve dosya işlerine uyarlanabilir, ancak gerçekten paylaşılan değişkenleri eşzamanlamak için ayrıca senkronizasyon gerekebilir. Goroutine ve channel modelinin genel çerçevesi için [Effective Go eşzamanlılık bölümüne](https://go.dev/doc/effective_go#concurrency) bakabilirsiniz.

```mermaid
flowchart LR
  accTitle: Eşzamanlı worker hattı
  accDescr: Producer işleri worker'lara gönderir; worker'lar sonuçları collector'a iletir. Context iptali producer ve worker'ları durdurabilir.
  P[Üretici] -->|jobs| W[Worker'lar]
  W -->|results| C[Toplayıcı]
  X[Context] -. iptal .-> P
  X -. iptal .-> W
```

## 📋 Gereksinimler

- Go kurulumu ve Go modülü başlatılmış bir çalışma dizini.
- Fonksiyonlar, slice’lar, hatalar ve standart kütüphane paketlerini içe aktarma bilgisi.
- Örnek yalnızca standart kütüphaneyi kullanır; yeni bir Go dil özelliğine bağlı değildir.

## 🛠️ Adım 1: İptal Edilebilir İşi Tanımlayın

Bir goroutine, çalıştırdığı fonksiyon dönene kadar bağımsız biçimde çalışır. `context.Context` goroutine’i zorla sonlandırmaz; iş kodunun `Done` kanalını dinlemesi ya da context’i dikkate alan bir işlemi çağırması gerekir. Standart [`context` paketi](https://pkg.go.dev/context), iptal ve zaman sınırı bilgisini API sınırları boyunca taşımak için tasarlanmıştır. Context’i uzun ömürlü bir struct içinde saklamak yerine açıkça, ilk parametre olarak iletin.

Aşağıdaki `transform`, zaman alabilen bir işlemi temsil ediyor. Girdiye göre değişen kısa bekleme, işlerin farklı sırada tamamlanmasını sağlar ve iptali de sınamaya imkân verir. Gerçek bir HTTP isteğinde `http.NewRequestWithContext`, veritabanı veya başka bir istemci çağrısında ise istemcinin context alan API’sini kullanın.

```go
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sync"
	"time"
)

func transform(ctx context.Context, value int) (int, error) {
	select {
	case <-ctx.Done():
		return 0, ctx.Err()
	default:
	}

	if value < 0 {
		return 0, fmt.Errorf("value must not be negative: %d", value)
	}
	maxInt := int(^uint(0) >> 1)
	if value != 0 && value > maxInt/value {
		return 0, fmt.Errorf("square overflows int: %d", value)
	}

	timer := time.NewTimer(time.Duration(4-value%4) * 10 * time.Millisecond)
	defer timer.Stop()

	select {
	case <-ctx.Done():
		return 0, ctx.Err()
	case <-timer.C:
		return value * value, nil
	}
}
```

İlk kontrol, zaten iptal edilmiş işin başlamasını önler. İş beklerken iptal gelebileceğinden ikinci `select` de gereklidir. Context kontrolü, işe başlamayı atomik hâle getirmez: birden çok `select` seçeneği hazırsa Go hazır seçeneklerden herhangi birini seçebilir.

## 🛠️ Adım 2: İş Havuzunun Boyutunu Sınırlayın

Aşağıdaki tipleri ve `Map` fonksiyonunu `transform` ile aynı dosyaya ekleyin. Worker’lar indeksli işleri alıp sonuçları tek bir toplayıcıya yollar. Sonuç slice’ına yalnızca toplayıcı yazdığı için worker’lar ortak sonuç durumunu eşzamanlama gerektirmeden değiştirmez.

```go
type job struct {
	index int
	value int
}

type result struct {
	index int
	value int
	err   error
}

func Map(ctx context.Context, inputs []int, workers int) ([]int, error) {
	if workers < 1 {
		return nil, errors.New("workers must be greater than zero")
	}
	if len(inputs) == 0 {
		return []int{}, nil
	}
	if workers > len(inputs) {
		workers = len(inputs)
	}

	workCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	jobs := make(chan job)
	results := make(chan result)
	var group sync.WaitGroup

	group.Add(workers + 1)
	for i := 0; i < workers; i++ {
		go func() {
			defer group.Done()
			for {
				select {
				case <-workCtx.Done():
					return
				case item, ok := <-jobs:
					if !ok {
						return
					}

					value, err := transform(workCtx, item.value)
					completed := result{index: item.index, value: value, err: err}
					select {
					case results <- completed:
					case <-workCtx.Done():
						return
					}
					if err != nil {
						return
					}
				}
			}
		}()
	}

	go func() {
		defer group.Done()
		defer close(jobs)
		for index, value := range inputs {
			select {
			case <-workCtx.Done():
				return
			case jobs <- job{index: index, value: value}:
			}
		}
	}()

	go func() {
		group.Wait()
		close(results)
	}()

	output := make([]int, len(inputs))
	var firstErr error
	for completed := range results {
		if completed.err != nil {
			if firstErr == nil {
				firstErr = completed.err
				cancel()
			}
			continue
		}
		output[completed.index] = completed.value
	}

	if firstErr != nil {
		return nil, firstErr
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return output, nil
}
```

Çalışan worker sayısı `workers` değerini aşmaz; girdi sayısı daha azsa havuz da küçültülür. İki channel da tamponlanmamıştır. Böylece üretici ve worker’lar ancak karşı tarafta alıcı hazır olduğunda ilerler; sınırsız büyüyen bir kuyruk yerine doğal bir geri basınç oluşur. Dönüşüm negatif değerleri ve platformun `int` türüne sığmayacak kareleri de reddeder.

Channel’ların kapanma sorumluluğu da açıktır: `jobs` kanalına yalnızca üretici gönderdiği için onu üretici kapatır; tüm worker’ların bittiğini gören bekleyici ise `results` kanalını kapatır. Alıcı, tamamlanmayı bildirmek için kanalı kapatmamalı; birden fazla gönderici de kanalı kapatmak için yarışmamalıdır. İptal veya hata oluşsa bile çağıran `results` kapanana kadar okumayı sürdürür. Böylece `Map` dönmeden önce bütün worker’lar sonlanır.

## 🛠️ Adım 3: Zaman Sınırıyla Çalıştırın

İş havuzunu denemek için bu `main` fonksiyonunu aynı dosyaya koyun. `WithTimeout`, türetilmiş context ile birlikte bir iptal fonksiyonu döndürür. İş erken bitse dahi bu fonksiyonu çağırın; context’e bağlı kaynakların serbest bırakılmasını sağlar.

```go
func main() {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	values, err := Map(ctx, []int{2, 4, 6, 8}, 3)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println(values) // [4 16 36 64]
}
```

Bir HTTP handler içinde `context.Background()` yerine `r.Context()` üzerinden zaman sınırı türetin. Böylece istemci bağlantıyı kapattığında veya üst çağrı iptal edildiğinde bu bilgi worker’lara ulaşır:

```go
ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
defer cancel()

values, err := Map(ctx, inputs, 4)
```

`Map` kısmi sonuç slice’ı döndürmez: gözlemlediği ilk iş hatasını, yoksa çağıranın iptal ya da zaman sınırı hatasını döndürür. İptal, daha önce tamamlanmış yan etkileri geri almaz. Her iş harici bir sisteme yazıyorsa idempotentlik sağlayın veya kısmi tamamlanmanın nasıl uzlaştırılacağını belirleyin.

## 🛠️ Adım 4: Sıralama ve İptali Test Edin

Goroutine’lerin hangi sırada çalıştığını varsaymak yerine davranışı doğrulayın. İlk test, worker’lar farklı zamanlarda tamamlansa bile indeksli sonuçların giriş sırasını koruduğunu; ikincisi iş hatasının kısmi sonuç olmadan döndüğünü; üçüncüsü ise zaman sınırının hattı durdurup çağırana iletildiğini kontrol eder.

```go
package main

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"
)

func TestMapPreservesInputOrder(t *testing.T) {
	got, err := Map(context.Background(), []int{1, 3, 2}, 2)
	if err != nil {
		t.Fatal(err)
	}
	want := []int{1, 9, 4}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("Map() = %v, want %v", got, want)
	}
}

func TestMapStopsAfterWorkError(t *testing.T) {
	got, err := Map(context.Background(), []int{1, -1, 3, 4}, 2)
	if err == nil {
		t.Fatal("Map() error = nil, want validation error")
	}
	if got != nil {
		t.Fatalf("Map() results = %v, want nil after an error", got)
	}
}

func TestMapStopsAtDeadline(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Millisecond)
	defer cancel()

	_, err := Map(ctx, []int{1, 2, 3, 4}, 2)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Map() error = %v, want context deadline exceeded", err)
	}
}
```

Paket testlerini ve veri yarışı denetleyicisini (race detector) çalıştırın:

```bash
go test ./...
go test -race ./...
```

Hata testi boş olmayan bir hata ve kısmi olmayan sonuç dönmeli; zaman sınırı testi `context.DeadlineExceeded` ile bitmeli; başarılı test ise `[1 9 4]` vermelidir. Veri yarışı denetleyicisi yalnızca testlerin çalıştırdığı yolları inceler; paylaşılan verinin kime ait olduğunu gözden geçirmenin yerini tutmaz. Takılı kalan işler için her channel gönderme ve alma noktasını kontrol edin: engellenebilecek her yolun karşısında alıcı, kanal kapanışı ya da işlemi açacak bir iptal seçeneği bulunmalıdır.

---

## 🏁 Sonuç

Bu iş havuzu, sınırlandırılmış paralel çalışma için goroutine’leri, iş ve sonuç akışıyla geri basınç için channel’ları, işbirlikçi kapanış için `context` kullanır. Üretime taşımadan önce gerçek işlemin iptal davranışına yönelik testler ekleyin ve eşzamanlı iş sayısını alt sistemin kapasitesine göre ölçerek belirleyin.
