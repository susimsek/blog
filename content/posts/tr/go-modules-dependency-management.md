---
title: 'Go Modülleri: Bağımlılıkları Yönetme ve Sürümleri Sabitleme'
publishedDate: '2026-06-27'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Go modülü oluşturmayı, bağımlılık ekleyip sürüm seçmeyi, go.mod ile go.sum dosyalarını anlamayı ve değişiklikleri doğrulamayı uygulamalı olarak öğrenin.'
thumbnail: '/images/go-modules-dependency-management-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'go-modules'
    name: 'Go Modülleri'
    color: 'green'
  - id: 'dependency-management'
    name: 'Bağımlılık Yönetimi'
    color: 'orange'
---

Bir Go bağımlılığı, derleme sürecinizin parçasıdır: modül yolu, seçilen sürüm ve doğrulama özeti ekip arkadaşınızın makinesinde de CI ortamında da tutarlı olmalıdır. Bu rehberde küçük bir modül oluşturacak, sürümü açıkça belirlenmiş bir kitaplık ekleyecek, ardından güncellemeleri inceleyip bağımlılık grafiğini doğrulayacağız.

## 🌟 Go modülü ne sağlar?

Modül, birlikte sürümlenen Go paketlerinden oluşur. `go.mod` modülün adını ve gereksinimlerini kaydeder; Go araçları bu gereksinimlerden bağımlılık grafiğini çıkarır. `go.sum` ise indirilen modül içeriklerini doğrulamak için kullanılan özetleri tutar. Her iki dosyanın da depoda bulunması, ekip üyelerinin aynı bildirilmiş bağımlılık girdileriyle çalışmasını sağlar; modül önbelleğini depoya eklemek gerekmez. Modül modeli ve dosya yönergelerinin ayrıntıları için [Go Modules Reference](https://go.dev/ref/mod) belgesine bakabilirsiniz.

Amaç, her geçişli paketi elle sabitlemek değildir. Amaç; hangi modül sürümünün istendiğini görünür kılmak, bağımlılık grafiğini Go araçlarıyla yönetmek ve güncellemeyi birleştirmeden önce sınamaktır.

## 📋 Gereksinimler

- [Resmî kurulum rehberiyle](https://go.dev/doc/install) kurulmuş, terminalde `go` komutuyla erişilebilen Go 1.21 veya üstü. `go version` ile kontrol edin. Modülün `go` yönergesi ve bağımlılıkları hangi araç zinciri sürümlerinin kullanılabileceğini etkiler.
- Proje klasöründe çalışmak için bir terminal ve değişiklikleri incelemek için Git.
- İlk indirme sırasında bir Go modül proxy'sine veya bağımlılığın kaynak deposuna ağ erişimi.

## 🛠️ Adım 1: Modüle kalıcı bir kimlik verin

Proje klasörünü oluşturup modülü kaynak kodunun kök dizininde başlatın:

```bash
mkdir ledger
cd ledger
go mod init example.com/acme/ledger
```

Proje yayımlanacak veya başka modüllerden içe aktarılacaksa depoda kullanılan kanonik yolu seçin. Özel ya da henüz yayımlanmamış bir uygulama için kontrolünüzde olan bir önek kullanın; başka bir modülle çakışabilecek genel adlardan kaçının. `go mod init` komutuna verilen yol, bu modüldeki paketlerin içe aktarma yolu öneki olur. Sonradan değiştirmeniz, modül içi import yollarını da güncellemenizi gerektirir. Modül adlandırma ve bağımlılık takibi için [Go'nun bağımlılık yönetimi rehberini](https://go.dev/doc/modules/managing-dependencies) inceleyin.

Komut, modülün kök dizininde `go.mod` dosyasını oluşturur. Dosyada modül yolu ve bir `go` yönergesi bulunur. Bu yönergeyi projenin desteklediği araç zincirleriyle uyumlu tutun: dil ve modül davranışlarını etkiler; daha yeni bir gereksinim, eski Go araç zincirlerinin modülü kullanmasını engelleyebilir.

## 🛠️ Adım 2: Bağımlılığı Go komutuyla ekleyin

Önce bir paketi içe aktaran kodu yazın, sonra Go'dan yayımlanmış belirli bir sürümü eklemesini isteyin. Bu örnekte Go belgelerinde de kullanılan `rsc.io/quote` paketi var:

```go filename="main.go"
package main

import (
	"fmt"
	"rsc.io/quote"
)

func main() {
	fmt.Println(quote.Go())
}
```

Modülün kök dizininde bilinen sürümü ekleyip programı çalıştırın:

```bash
go get rsc.io/quote@v1.5.2
go mod tidy
go run .
```

`go get`, modül gereksinimlerini günceller ve ihtiyaç duyulan kaynak kodunu indirir; tek başına çalıştırılabilir bir program yükleme komutu değildir. Sürümü açıkça yazmak, istenen değişikliğin kod incelemesinde anlaşılmasını kolaylaştırır. Belirli sürüm ekleme ve bağımlılık yönetimi akışı için [resmî Go rehberine](https://go.dev/doc/modules/managing-dependencies) bakın.

`go mod tidy`, gereksinimleri import edilen paketlerle eşitler ve `rsc.io/quote` bağımlılığını doğrudan olarak işaretler. Program şu çıktıyı verir:

```text
Don't communicate by sharing memory, share memory by communicating.
```

## 🛠️ Adım 3: `go.mod` ve `go.sum` dosyalarını birlikte okuyun

Paketi ekledikten sonra Go'nun oluşturduğu veya değiştirdiği dosyaları inceleyin. Aşağıdaki gösterim, `go.mod` dosyasının tamamı değil bir bölümüdür; `go` yönergesi ve dolaylı gereksinimlerin tam biçimi araç zincirine ve çözümlenen grafiğe bağlıdır:

```go filename="go.mod"
module example.com/acme/ledger

require rsc.io/quote v1.5.2
```

Gerçek dosyada araç zincirinizin yazdığı bir `go` yönergesi de bulunur; en düşük Go sürümünü ve modül davranışını bilinçli olarak değiştirmediğiniz sürece bunu koruyun. `require` satırındaki sürüm, modül grafiğinde bir alt sınır belirtir; başka bir modülün seçilen sürümü yükseltmesini engellemez.

`go.sum`, modül içeriğinin ve gerektiğinde modül meta verisinin kriptografik özetlerini tutar. Go, modül verisini alırken bu özetleri denetler. `go.mod` ile `go.sum` dosyalarının ikisini de sürüm kontrolüne ekleyin; özet satırlarını elle düzenlemeyin veya uyuşmazlığı gizlemek için dosyayı silmeyin. `go.sum`, doğrudan import edilen paketlerin elle tutulan bir listesi değildir. Ayrıntılar için [`go.sum` ve doğrulama davranışı](https://go.dev/ref/mod#go-sum-files) bölümüne bakın.

## 🛠️ Adım 4: Sürümleri inceleyerek değiştirin

Yükseltme öncesinde Go'nun seçtiği modülleri ve daha yeni sürüm bulunup bulunmadığını kontrol edin:

```bash
go list -m all
go list -m -u all
```

İlk komut modül derleme listesini, ikincisi kullanılabilir güncellemeleri gösterir. En yeni sürümün notlarını ve uyumluluğunu inceleyip bu sürüme geçmeye karar verdiyseniz, güncellemeyi açıkça isteyin:

```bash
go get rsc.io/quote@latest
```

`@latest`, komut çalıştığı anda çözümlenir; bu nedenle tekrarlanabilir CI girdisi olarak değil, bilinçli bir etkileşimli güncellemede kullanın. Go, bulunan somut sürümü `go.mod` dosyasına yazar. Dosyalardaki tüm farkları inceleyip denetimleri çalıştırdıktan sonra değişikliği ekleyin. Belirli ve incelenmiş bir sürüm gerekiyorsa `go get rsc.io/quote@vX.Y.Z` biçiminde, gerçek sürümü yazarak isteyin. Go'nun minimal sürüm seçimi, her zaman bulunabilecek en yeni sürümü değil, grafikte bir modül için istenen en yüksek sürümü seçer. Bağımlılık ekleme ve güncelleme iş akışı [Go rehberinde](https://go.dev/doc/modules/managing-dependencies), sürüm seçim kuralları ise [modül başvuru belgesinde](https://go.dev/ref/mod#minimal-version-selection) açıklanır.

Ana sürümü 2 veya daha yüksek modüllerde bu sürüm, `example.com/library/v2` gibi modül ve import yolunun parçası olur. Yalnızca `v2` etiketi eklemek, `/v2` yolunun yerini tutmaz. Ana sürüm geçişini API değişikliği olarak ele alın; import yollarını güncelleyin ve yeni sürümün uyumluluk notlarını inceleyin.

## 🛠️ Adım 5: `replace` yönergesini yalnızca gerektiğinde kullanın

`replace`, kaynak kodundaki özgün import yolunu korurken bir gereksinimi yerel çalışma kopyasına veya bir çatala yönlendirebilir. Aşağıdaki örnek parça `ledger` örneğinden ayrıdır ve `example.com/acme/shared` için mevcut bir gereksinim olduğunu varsayar:

```go filename="go.mod"
replace example.com/acme/shared => ../shared
```

Modülün ayrıca bir `require` satırı olmalı; `../shared` dizini de kendi `go.mod` dosyasına sahip bir modül kökü olmalıdır. Göreli yol dizin düzenine bağlıdır; CI'da veya başka bir geliştiricinin kopyasında çalışmayabilir. `replace` yönergeleri ana modül için geçerlidir; modülünüzü kullanan başka modüllere aktarılmaz. Go ayrıca değiştirilmiş dış modüllerin sıradan indirmelerle aynı biçimde doğrulanmadığını belirtir. Bu nedenle bir değiştirmenin kaynağını ve gerekçesini dikkatle inceleyin. Ayrıntılar için [`replace` yönergesi başvurusuna](https://go.dev/ref/mod#go-mod-file-replace) bakın.

`replace` yönergesini yerel bir düzeltmeyi veya incelenmiş bir çatalı denemek için kullanın; yukarı akış sürümünün yerine sessizce geçen bir çözüm olarak kullanmayın. Yeniden kullanılabilir bir modülü yayımlamadan önce makineye özel yerel yolları kaldırın ya da amaçlanan değiştirme akışını belgeleyip sınayın.

## 🧪 Adım 6: Bağımlılık değişikliğini düzenleyin, doğrulayın ve sınayın

Import veya gereksinimler değiştikten sonra modül meta verisini eşitleyin ve modül kök dizininde proje kontrollerini çalıştırın:

```bash
go mod tidy
go mod verify
go test ./...
go vet ./...
go build ./...
```

`go mod tidy`, içe aktarılan paketlerin gerektirdiği eksik modülleri ekler ve artık gerekmeyen gereksinimleri kaldırır. Her iki modül dosyası da değişebilir; farkları inceleyip sonucu sürüm kontrolüne ekleyin. `go mod verify`, önbellekteki modül indirmelerinin değiştirilip değiştirilmediğini denetler; paket davranışını incelemez ve güvenlik açığı taraması yapmaz. Özet doğrulaması, testlerin, statik denetimin veya derlemenin yerini tutmaz.

Beklenen sonuç: `tidy` ilk çalışmada dosyaları değiştirebilir; aynı araç zinciriyle ikinci kez çalıştırıldığında açıklanamayan yeni bir fark bırakmamalıdır. Güncelleme birleştirilmeden önce doğrulama, test, statik denetim ve derleme başarıyla tamamlanmalıdır.

Bağımlılıkların bir kopyasını depoda tutması gereken projelerde `vendor/` ağacını ve `vendor/modules.txt` dosyasını oluşturup inceleyin:

```bash
go mod vendor
```

Bunları modül dosyalarıyla birlikte sürüm kontrolüne ekleyin. CI'da bu çalışma biçimini açıkça doğrulayabilirsiniz:

```bash
go test -mod=vendor ./...
go build -mod=vendor ./...
```

Vendoring isteğe bağlıdır. `go` yönergesi 1.14 veya üstüyse ve `vendor/modules.txt` tutarlıysa Go otomatik olarak vendor modunu seçebilir; açık bayrak CI seçimini belirginleştirir. Bağımlılıklar değiştikçe vendor ağacını elle düzenlemek yerine yeniden üretin.

---

## 🏁 Sonuç

Sürdürülebilir bir Go bağımlılık akışı; modül kimliğini sabit tutar, sürüm gereksinimlerini görünür kılar ve `go.mod` ile `go.sum` dosyalarını incelenebilir kaynak dosyaları olarak ele alır. Üretim ortamını sağlamlaştırmak için, bu doğrulama adımlarını birleştirme öncesinde çalıştıran ve bağımlılık güncellemelerini incelemeye açan bir otomasyon kurun.
