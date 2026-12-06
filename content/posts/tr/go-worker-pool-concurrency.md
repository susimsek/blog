---
title: 'Go ile Sınırlı Worker Pool Oluşturma'
publishedDate: '2026-10-27'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'İş başına hataları, geri basıncı, iptali ve kapanışı yöneten bir worker pool ile Go uygulamasında eşzamanlı işleri ve kuyruğu sınırlayın.'
thumbnail: '/images/go-worker-pool-concurrency-thumbnail.webp'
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

Her öğe için bir goroutine başlatmak, bağımlı bir servise kaldırabileceğinden fazla yük bindirebilir. Sabit sayıda worker etkin çağrıları sınırlar; sınırlı bir channel ise kuyruk dolduğunda üreticiyi bekletir. Bu örnek sonlu bir iş kümesini işler ve her işin hatasını sonucuyla birlikte tutar.

## 🌟 Ne Oluşturacağız?

Pool, sabit sayıda worker başlatır, yapılandırılan üst sınıra kadar işi kuyruğa alır ve sonuçları tamamlandıkça toplar. Bir işin başarısız olması diğerlerini iptal etmez; çağıranın iptali ise yeni iş gönderimini durdurur ve devam eden işlerden durmalarını ister. Tamamlanma sırası garanti edilmediği için sonuçlarda girdi indeksi bulunur.

Bu bir toplu iş API'sidir, kalıcı bir iş sistemi değildir: girdiler ve biriken sonuçlar hâlâ iş kümesinin boyutuyla orantılı bellek kullanır. Akış işleyen bir serviste sonuçları artımlı tüketin ve gelen isteklere ayrıca sınır koyun. Channel sahipliği ve iptal örüntüleri için [Go pipelines yazısına](https://go.dev/blog/pipelines) bakın.

## 📋 Gereksinimler

- Go 1.20 veya üzeri, bir terminal ve fonksiyonlar, dilimler ve hatalar hakkında temel bilgi. Örnek Go 1.27.3 ile test edilmiştir.
- Harici bağımlılık veya servis gerekmez; Go standart kütüphanesi yeterlidir.
- Race detector, desteklenen bir platform ve C araç zinciri gerektirir; bkz. [race detector gereksinimleri](https://go.dev/doc/articles/race_detector).

Boş bir dizin oluşturup modülü başlatın:

```bash
mkdir worker-pool-demo
cd worker-pool-demo
go mod init example.com/worker-pool-demo
```

## 🛠️ Adım 1: Pool'u Uygulayın

Aşağıdaki programın tamamını `main.go` dosyasına yazın. `Run`, bir context, sonlu bir girdi dilimi, worker ve kuyruk sınırları ile çalıştırılacak fonksiyonu alır. Örnek fonksiyon, iptal edilebilir bir zamanlayıcıyla işi taklit eder ve negatif girdileri reddeder.

```go filename="main.go"
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sort"
	"sync"
	"time"
)

type job struct {
	index int
	value int
}

type Result struct {
	Index int
	Input int
	Value int
	Err   error
}

func Run(ctx context.Context, inputs []int, workers, queueSize int, work func(context.Context, int) (int, error)) ([]Result, error) {
	if workers < 1 || queueSize < 0 || work == nil {
		return nil, errors.New("workers must be positive, queue size nonnegative, and work non-nil")
	}
	jobs := make(chan job, queueSize)
	results := make(chan Result)
	var group sync.WaitGroup

	group.Add(workers + 1)
	go func() {
		defer group.Done()
		defer close(jobs)
		for index, value := range inputs {
			select {
			case <-ctx.Done():
				return
			case jobs <- job{index: index, value: value}:
			}
		}
	}()

	for i := 0; i < workers; i++ {
		go func() {
			defer group.Done()
			for {
				select {
				case <-ctx.Done():
					return
				case item, ok := <-jobs:
					if !ok {
						return
					}
					value, err := work(ctx, item.value)
					select {
					case results <- Result{Index: item.index, Input: item.value, Value: value, Err: err}:
					case <-ctx.Done():
						return
					}
				}
			}
		}()
	}

	go func() {
		group.Wait()
		close(results)
	}()

	collected := make([]Result, 0, len(inputs))
	for result := range results {
		collected = append(collected, result)
	}
	return collected, ctx.Err()
}

func double(ctx context.Context, value int) (int, error) {
	if value < 0 || value > int(^uint(0)>>1)/2 {
		return 0, fmt.Errorf("input outside safe range: %d", value)
	}
	timer := time.NewTimer(20 * time.Millisecond)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return 0, ctx.Err()
	case <-timer.C:
		return value * 2, nil
	}
}

func main() {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()

	results, err := Run(ctx, []int{1, -1, 3, 4}, 2, 2, double)
	if err != nil {
		log.Fatal(err)
	}
	sort.Slice(results, func(i, j int) bool { return results[i].Index < results[j].Index })
	for _, result := range results {
		if result.Err != nil {
			fmt.Printf("%d: error: %v\n", result.Input, result.Err)
			continue
		}
		fmt.Printf("%d: %d\n", result.Input, result.Value)
	}
}
```

`jobs` channel'ını yalnızca üretici kapatır; koordinatör ise üretici ve tüm worker'lar döndükten sonra `results` channel'ını kapatır. Toplayıcı, iptal sonrasında da `results` kapanana kadar okumaya devam eder. Kuyruk boyutu sıfırsa `jobs` arabelleksizdir. Aksi halde arabellek dolunca üretici bir worker'ı veya iptali bekler: bu, geri basınçtır. Aynı anda en fazla `workers` adet `work` çağrısı çalışır ve channel'da en fazla `queueSize` iş bekler; girdiler, sonuçlar ve `work` içindeki bellek kullanımı bu sınırlara dahil değildir.

`Run`, iş hatalarını kendi hatası olarak değil, `Result.Err` içinde döndürür. Geçersiz yapılandırmada hemen hata döner. İptalde `ctx.Err()` ile birlikte toplayıcıya ulaşmış sonuçlar döner; kuyruktaki işler ve hatta tamamlanmış bazı sonuçlar eksik olabilir. Birden fazla `select` durumu hazırsa iptal öncelikli değildir; bu nedenle iptalden kısa süre sonra iş başlayabilir. İptal iş birliğine dayanır: `work` context'e uymalı ve dönmelidir, aksi halde `Run` süresiz bekleyebilir. Gerçek HTTP veya veritabanı çağrılarında context destekleyen API'leri kullanın; yanıt gövdelerini ve diğer kaynakları gerektiğinde kapatın. İş loglarına gizli bilgi yazmayın.

## ▶️ Adım 2: İş Kümesini Çalıştırın

Modül dizininde çalıştırın:

```bash
go run .
```

Program yalnızca gösterim için sıralama yapar; pool sonuçları tamamlanma sırasıyla döndürür. Beklenen çıktı:

```text
1: 2
-1: error: input outside safe range: -1
3: 6
4: 8
```

Geçersiz bir girdi, kalan işlerin tamamlanmasını engellemez. Süre sınırı veya dışarıdan gelen iptal ise pool düzeyinde hata döndürür; kısmi sonuçlara ihtiyaç duyan çağıranlar hatayı işlemeden önce bunları incelemelidir. Örnek program kısmi sonuçları kullanmadığı için `log.Fatal` çağırır.

## 🧪 Adım 3: Sınırları ve İptali Test Edin

Aynı dizinde `main_test.go` oluşturun. Bekleyen iş fonksiyonu, uyku sürelerine dayanmadan kaç worker'ın eşzamanlı başladığını gözlemlemeyi sağlar.

```go filename="main_test.go"
package main

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestResultsAndJobErrors(t *testing.T) {
	results, err := Run(context.Background(), []int{2, -1, 3}, 2, 1, double)
	if err != nil || len(results) != 3 {
		t.Fatalf("results=%v, err=%v", results, err)
	}
	byIndex := make(map[int]Result)
	for _, result := range results {
		byIndex[result.Index] = result
	}
	if len(byIndex) != 3 || byIndex[0].Value != 4 || byIndex[1].Err == nil || byIndex[2].Value != 6 {
		t.Fatalf("unexpected results: %+v", byIndex)
	}
}

func TestWorkerLimit(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	started := make(chan struct{}, 4)
	release := make(chan struct{})
	var active, maximum atomic.Int32
	work := func(ctx context.Context, value int) (int, error) {
		n := active.Add(1)
		defer active.Add(-1)
		for old := maximum.Load(); n > old; old = maximum.Load() {
			if maximum.CompareAndSwap(old, n) {
				break
			}
		}
		started <- struct{}{}
		select {
		case <-release:
			return value, nil
		case <-ctx.Done():
			return 0, ctx.Err()
		}
	}
	done := make(chan error, 1)
	go func() {
		_, err := Run(ctx, []int{1, 2, 3, 4}, 2, 1, work)
		done <- err
	}()
	for i := 0; i < 2; i++ {
		select {
		case <-started:
		case <-ctx.Done():
			t.Fatal("workers did not start")
		}
	}
	close(release)
	if err := <-done; err != nil || maximum.Load() != 2 {
		t.Fatalf("err=%v, maximum=%d", err, maximum.Load())
	}
}

func TestCancellationAndValidation(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	started := make(chan struct{})
	done := make(chan error, 1)
	var once sync.Once
	go func() {
		_, err := Run(ctx, []int{1, 2, 3}, 1, 0, func(ctx context.Context, _ int) (int, error) {
			once.Do(func() { close(started) })
			<-ctx.Done()
			return 0, ctx.Err()
		})
		done <- err
	}()
	<-started
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatalf("expected cancellation, got %v", err)
		}
	case <-time.After(time.Second):
		t.Fatal("pool did not stop")
	}
	if _, err := Run(context.Background(), nil, 0, 0, double); err == nil {
		t.Fatal("expected invalid configuration error")
	}
	results, err := Run(context.Background(), nil, 1, 0, double)
	if err != nil || len(results) != 0 {
		t.Fatalf("empty batch: results=%v, err=%v", results, err)
	}
}
```

Testleri ve race detector'ı çalıştırın:

```bash
go test ./...
go test -race ./...
```

İki komut da `ok` bildirmelidir. Testler başarılı ve başarısız işleri, etkin worker üst sınırını, iptali, geçersiz yapılandırmayı ve boş iş kümesini kontrol eder. Race detector yalnızca çalıştırma sırasında karşılaşılan veri yarışlarını bulur; tüm zamanlamaların güvenli olduğunun kanıtı değildir. Sözleşmeler için [`sync.WaitGroup` belgelerine](https://pkg.go.dev/sync#WaitGroup) ve [`context` belgelerine](https://pkg.go.dev/context) bakın.

## 🛠️ Adım 4: İşletim Sınırlarını Belirleyin

Worker ve kuyruk sınırlarını evrensel bir formülden değil, bağımlı sistemin kapasitesinden ve ölçülen gecikmeden belirleyin. Daha büyük bir kuyruk kısa süreli yük artışlarını karşılar, ancak bekleme süresini ve tutulan belleği artırır; worker sınırı saniyedeki istek sayısını değil eşzamanlılığı sınırlar. Hız kotaları için ayrıca bir rate limiter ekleyin. İş kümesi boyutunu da sınırlayın; hassas yükleri loglamadan kuyruk beklemesini, çalışma gecikmesini, hataları ve iptalleri ölçün. Bu bellek içi pool yeniden deneme, kalıcılık, worker panic'inden kurtarma veya tam olarak bir kez çalıştırma garantisi sağlamaz; kritik işlere uyarlamadan önce bu politikaları belirleyin.

İşiniz bittiğinde artık gerekmiyorsa örnek dizinini kaldırın. Harici kaynak oluşturulmadı.

---

## 🏁 Sonuç

Channel sahipliği açıkça belirlenmiş, iş başına hata ve iş birliğine dayalı iptal desteği olan sınırlı bir toplu worker pool oluşturdunuz. Sınırsız akışlar için API'yi sonuçları akış halinde sunacak ve iç kuyruğa ek olarak iş kabulünü de sınırlayacak şekilde yeniden tasarlayın.
