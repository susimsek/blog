---
title: 'Go Uygulamalarında Profil ve Performans Ölçümü'
publishedDate: '2026-07-23'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Tekrarlanabilir benchmark ölçümleri alın, CPU ve bellek profillerini inceleyin, pprof erişimini güvenli biçimde sınırlandırın.'
thumbnail: '/images/go-performance-benchmarks-pprof-thumbnail.webp'
readingTime: '12 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'performance'
    name: 'Performans'
    color: 'purple'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

Performans çalışmasına kodu yeniden yazarak değil, bir soruyla başlayın: Hangi işlem, hangi iş yükünde yavaş? Go'nun benchmark ve profiling araçları önce belirli bir fonksiyonu ölçmenizi, ardından CPU zamanının ve belleğin nerede kullanıldığını incelemenizi sağlar. Bu rehberde küçük bir metin birleştirme örneğini doğruluk testinden, değişikliği yönlendirecek profillere kadar takip edeceğiz.

## 🌟 Bu rehberde neler var?

Sonucu derleyici tarafından elenmeyecek bir benchmark yazacak, birden fazla ölçümü karşılaştıracak ve hem testlerden hem çalışan bir HTTP servisinden CPU ve bellek profili alacağız. Amaç, optimizasyon öncesinde kanıt toplamak ve daha hızlı bir uygulamanın aynı sonucu verdiğini doğrulamaktır. Mikrobenchmark bir fonksiyonu yalıtıp incelemeye yarar; tek başına servisin uçtan uca gecikmesini göstermez.

## 📋 Gereksinimler

- Go kurulu olmalı ve test edebileceğiniz bir modül içinde bulunmalısınız.
- Temel Go fonksiyonları ve testleri hakkında bilgi.
- Aşağıdaki örnekte kullanılan `testing.B.Loop` için Go 1.24 veya üstü. Daha eski araç zincirlerinde aynı benchmark, `for i := 0; i < b.N; i++` döngüsüyle yazılabilir.
- Gerçekçi bir girdi ve net bir performans sorusu; örneğin anahtar biçimlendirme işleminin gereksiz bellek ayırıp ayırmadığı.

## 🛠️ Adım 1: Davranışı tanımlayın ve seçenekleri ölçüme hazırlayın

Önce davranışı belirginleştirin. Aşağıdaki iki fonksiyon, parçaları eğik çizgiyle ayıran aynı anahtarı üretir: biri standart kütüphaneyi kullanır, diğeri `strings.Builder` ile yazar. Builder yalnızca ölçülecek bir adaydır; baştan daha hızlı olduğunu varsaymayın. `strings.Join` zaten optimize edilmiştir ve sizin iş yükünüzde hem daha basit hem de daha hızlı olabilir.

```go filename="key.go"
package key

import "strings"

func joinKey(parts []string) string {
	return strings.Join(parts, "/")
}

func joinKeyBuilder(parts []string) string {
	if len(parts) == 0 {
		return ""
	}

	var builder strings.Builder
	for i, part := range parts {
		if i > 0 {
			builder.WriteByte('/')
		}
		builder.WriteString(part)
	}
	return builder.String()
}
```

Hız karşılaştırmasına geçmeden önce boş girdi, tek parça ve birden çok parçayı test edin. Doğruluk kontrollerini benchmark'tan ayrı tutmak, çıktıyı sessizce değiştiren bir uygulamanın ölçümde avantajlı görünmesini önler.

```go filename="key_test.go"
package key

import "testing"

func TestJoinKey(t *testing.T) {
	tests := []struct {
		name  string
		parts []string
		want  string
	}{
		{name: "empty", parts: []string{}, want: ""},
		{name: "one part", parts: []string{"orders"}, want: "orders"},
		{name: "multiple parts", parts: []string{"tenant-42", "orders", "2026"}, want: "tenant-42/orders/2026"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := joinKey(tt.parts); got != tt.want {
				t.Errorf("joinKey() = %q, want %q", got, tt.want)
			}
			if got := joinKeyBuilder(tt.parts); got != tt.want {
				t.Errorf("joinKeyBuilder() = %q, want %q", got, tt.want)
			}
		})
	}
}
```

## 🛠️ Adım 2: Süreyi ve bellek ayırmalarını ölçün

Benchmark'ları `_test.go` dosyasına koyun. İki seçenek için de aynı gerçekçi girdiyi kullanın, bellek ayırma istatistiklerini açın ve sonucu paket düzeyindeki bir değişkende tutun. Böylece derleyici yapılan işi silemez. `B.Loop`, ölçüm süresini ve yineleme sayısını yönetir.

```go filename="key_bench_test.go"
package key

import (
	"strings"
	"testing"
)

var benchmarkKey string

func BenchmarkJoinKey(b *testing.B) {
	parts := []string{"tenant-42", "orders", "2026"}

	b.Run("strings.Join", func(b *testing.B) {
		b.ReportAllocs()
		var got string
		for b.Loop() {
			got = strings.Join(parts, "/")
		}
		benchmarkKey = got
	})

	b.Run("builder", func(b *testing.B) {
		b.ReportAllocs()
		var got string
		for b.Loop() {
			got = joinKeyBuilder(parts)
		}
		benchmarkKey = got
	})
}
```

Paket dizininde şu komutu çalıştırın:

```bash
go test -run='^$' -bench='^BenchmarkJoinKey$' -benchmem -count=5 .
```

`-run='^$'` bu çalıştırmada normal testleri atlar; `-bench` ise benchmark'ı ve alt benchmark'larını seçer. Her sonuç `ns/op` değerini, `-benchmem` de `B/op` ve `allocs/op` değerlerini gösterir. Beş ölçüm, çalıştırmalar arasındaki oynaklığı fark etmeye yardımcı olur. Sonuçları benzer makine yükü altında, aynı Go sürümü ve derleme seçenekleriyle karşılaştırın. Her yinelemede işlenen bayt sayısı belliyse `b.SetBytes(n)` aktarım hızını da raporlayabilir.

Üretimde her çağrıda yapılmayan hazırlık işlemlerini süre tutulan döngüye koymayın. Öte yandan, gerçek girdiler önemli ölçüde değişiyorsa hep aynı küçük değeri ölçmeyin. Yapay olarak dar bir girdi, bellek ayırma davranışını, dallanma tahminini ve önbellek kullanımını değiştirebilir.

## 🛠️ Adım 3: Test profillerini alın ve inceleyin

Benchmark, incelemeye değer bir soruyu yanıtladıktan sonra aynı iş yükü sırasında profil alın:

```bash
go test -run='^$' -bench='^BenchmarkJoinKey$' -benchtime=5s -cpuprofile=cpu.out -memprofile=mem.out .
go tool pprof cpu.out
```

pprof isteminde `top`, örneklenmiş maliyeti en yüksek fonksiyonları listeler. Kaynak kod ek açıklamaları mevcutsa `list joinKeyBuilder` ilgili satırları gösterir. CPU profili, örnekleme boyunca sürecin CPU'yu nerede kullandığını gösterir; veritabanı, ağ veya kilit beklemesinin süresini doğrudan ölçmez.

Heap profili farklı bir soruya yanıt verir. Bellek profilini toplam ayırma miktarına veya hâlâ kullanımda olan belleğe göre inceleyebilirsiniz:

```bash
go tool pprof -sample_index=alloc_space mem.out
go tool pprof -sample_index=inuse_space mem.out
```

`alloc_space`, nesneler sonradan temizlense bile zaman içinde çok fazla ayırma yapan kodu bulmaya yarar. `inuse_space` ise örnekleme sırasında kullanımda kalan belleğe odaklanır. [Go'nun pprof rehberi](https://go.dev/blog/pprof), toplanan profillerden yararlı görünümlere ve kaynak kod incelemesine nasıl geçileceğini anlatır. Profiller örneklemeye dayanır ve toplama işleminin de maliyeti vardır. Bu nedenle olası darboğazı belirlemek için kullanın; önerilen değişikliği testlerle ve yeni bir benchmark ölçümüyle doğrulayın.

## 🛠️ Adım 4: Çalışan servisi pprof'u dışarı açmadan profilleyin

Servis düzeyinde profil için inceleme sırasında handler'ları ayrı bir mux üzerinde kaydedin ve yalnızca yerel arayüze bağlayın. `net/http/pprof` içe aktarıldığında handler'ları `http.DefaultServeMux` üzerine de kaydeder; sırf bu paket içe aktarıldı diye varsayılan mux'ı herkese açık sunmayın. Aşağıdaki sunucu kendi mux'ını kullanır:

```go
package main

import (
	"net/http"
	"net/http/pprof"
	"time"
)

func startPprof() error {
	mux := http.NewServeMux()
	mux.HandleFunc("/debug/pprof/", pprof.Index)
	mux.HandleFunc("/debug/pprof/cmdline", pprof.Cmdline)
	mux.HandleFunc("/debug/pprof/profile", pprof.Profile)
	mux.HandleFunc("/debug/pprof/symbol", pprof.Symbol)
	mux.HandleFunc("/debug/pprof/trace", pprof.Trace)

	server := &http.Server{
		Addr:              "127.0.0.1:6060",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	return server.ListenAndServe()
}
```

Bu dinleyiciyi kontrollü bir tanılama yoluna bağlayıp servisi başlattıktan sonra aynı makineden profil alın:

```bash
go tool pprof 'http://127.0.0.1:6060/debug/pprof/profile?seconds=30'
go tool pprof 'http://127.0.0.1:6060/debug/pprof/heap'
```

CPU endpoint'i belirli bir süre boyunca örnek toplar; heap endpoint'i bellek profilini verir. Handler'lar ve desteklenen profiller için [resmî `net/http/pprof` belgelerine](https://pkg.go.dev/net/http/pprof) bakın. Bu endpoint'ler süreç hakkında ayrıntı sunar ve veri toplarken kaynak tüketebilir. Yerel incelemede loopback adresine bağlanmak uygundur. Üretim olayı sırasında özel bir tanılama dinleyicisi kullanın; ağ erişimini sınırlandırın, kimlik doğrulamayı ekleyin ve inceleme bittiğinde dinleyiciyi kapatın veya devre dışı bırakın. pprof handler'ları uygulama kimlik doğrulamasını sizin yerinize yapmaz.

## 🛠️ Adım 5: Değişikliği aynı koşullarda doğrulayın

Kodu değiştirdikten sonra doğruluk testlerini ve aynı benchmark komutunu; aynı girdi, Go sürümü, makine ve seçeneklerle yeniden çalıştırın. İyi bir sonuç yalnızca daha düşük `ns/op` değildir: bellek ayırmalarını kontrol edin, uç durumları doğrulayın ve kodun sürdürülebilir kaldığından emin olun. Servisi profilliyorsanız temsili trafik altında yeniden profil alın; aynı profil türünü ve süreyi karşılaştırın.

Ölçümü yanıltan yaygın durumlar arasında hazırlık işlemlerini yanlışlıkla benchmark'a katmak, sonucun derleyici tarafından elenmesine izin vermek, sistem yükü farklıyken ölçümleri karşılaştırmak ve mikrobenchmark'ı uçtan uca gecikme garantisi saymak bulunur. İstek çoğunlukla beklemede geçiyorsa CPU profili doğru araç değildir; belirti bekleme veya çekişmeye işaret ediyorsa goroutine, block ya da mutex profillerini inceleyin. İç sembol veya iş yükü ayrıntıları içerebileceğinden profilleri kaynak kod deposuna eklemeyin.

---

## 🏁 Sonuç

Güvenilir performans döngüsü; davranışı tanımlamak, temsili işi benchmark ile ölçmek, ilgili CPU veya bellek sinyalini profille incelemek ve odaklı değişiklikten sonra testlerle ölçümü tekrarlamaktır. Builder örneğini ancak ölçüm sonuçları `strings.Join` yerine tutmayı haklı çıkarıyorsa kullanın. Üretim için sonraki adım, özel ve kimlik doğrulamalı bir profiling yolu ile açık etkinleştirme-kapatma prosedürü eklemek ve dağıtım ortamında ağ erişimini doğrulamaktır.
