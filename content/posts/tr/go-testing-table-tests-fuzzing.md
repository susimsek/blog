---
title: 'Go Kodunu Test Etme: Tablo Testleri, Alt Testler, Coverage ve Fuzzing'
publishedDate: '2026-11-27'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Adlandırılmış tablo testleri, anlamlı coverage raporları ve ayrıştırıcı değişmezlerini sınayan yerleşik fuzz hedefiyle Go test paketinizi güçlendirin.'
thumbnail: '/images/go-testing-table-tests-fuzzing-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
  - id: 'fuzz-testing'
    name: 'Fuzz Testi'
    color: 'cyan'
---

İyi bir test paketi birkaç başarılı örneği doğrulamakla kalmaz; sınır durumlarını görünür kılar, hata mesajlarını anlaşılır tutar ve kimsenin elle yazmayı akıl etmeyeceği girdileri de dener. Bu rehberde küçük bir Go ayrıştırıcısını kullanarak adlandırılmış örneklerden coverage incelemesine ve fuzz testine uzanan bir akış kuracağız.

## 🌟 Bu Akış Ne Sağlar?

Tablo testleri girdi ve çıktı sözleşmesini tek yerde gösterir; alt testler her örneğe anlamlı bir ad verir ve tek bir durumu çalıştırmayı kolaylaştırır. Coverage, testlerin çalıştırmadığı kod yollarını bulmaya yardım eder. Fuzzing ise başlangıç girdilerini değiştirerek daha geniş bir uzayda, doğru kalması gereken özellikleri sınar. Bu yöntemler birbirinin yerine geçmez: yüksek coverage anlamlı bir assertion garantilemez; fuzzing de hedefin kontrol ettiği özellikler kadar değerlidir.

## 📋 Gereksinimler

- Go araç zinciri ve bir Go modülünün içindeki çalışma dizini. Boş bir dizinden başlıyorsanız `go mod init example.com/color` ile modül oluşturabilirsiniz.
- Go paketleri, fonksiyonlar ve hata döndürme konusunda temel bilgi.
- Modül dizininden `go test` çalıştırabileceğiniz bir terminal.

## 🛠️ Adım 1: Küçük Bir Ayrıştırıcı Yazın

`color.go` dosyasını `color` adlı pakete ekleyin. Ayrıştırıcı, başında diyez ve ardından altı onaltılık basamak olan değerleri kabul eder; hatalı girdide sentinel hata döndürür ve kısmi renk verisini dışarı sızdırmaz.

```go
package color

import (
	"encoding/hex"
	"errors"
	"fmt"
)

var ErrInvalidHexColor = errors.New("invalid hex color")

type RGB struct {
	R uint8
	G uint8
	B uint8
}

func ParseHexColor(s string) (RGB, error) {
	if len(s) != 7 || s[0] != '#' {
		return RGB{}, fmt.Errorf("%w: expected #RRGGBB", ErrInvalidHexColor)
	}

	decoded, err := hex.DecodeString(s[1:])
	if err != nil {
		return RGB{}, fmt.Errorf("%w: %v", ErrInvalidHexColor, err)
	}

	return RGB{R: decoded[0], G: decoded[1], B: decoded[2]}, nil
}
```

Uzunluk denetimi `s[0]` erişiminden önce yapıldığı için boş ve kısa girdiler güvenlidir. `hex.DecodeString` kalan altı karakteri doğrular; üç bayta ancak başarılı olduğunda erişilir. `ErrInvalidHexColor` değerini sarmalamak, çağıranların ve testlerin hata metnine bağlanmadan `errors.Is` ile hata türünü sınıflandırmasını sağlar.

## 🧪 Adım 2: Tablo Testleri ve Adlandırılmış Alt Testler Ekleyin

Testi `color_test.go` dosyasına koyun. Tablodaki her satır bir girdi ve beklenen sonucu, hatalı girdiler de dahil olmak üzere açıkça belirtir. `t.Run` her örneğe test çıktısında bir ad verir ve yalnızca o örneğin çalıştırılmasını sağlar; bu, [`testing.T`](https://pkg.go.dev/testing) belgelerinde açıklanan standart test kalıbıdır.

```go
package color

import (
	"errors"
	"testing"
)

func TestParseHexColor(t *testing.T) {
	tests := []struct {
		name    string
		input   string
		want    RGB
		wantErr bool
	}{
		{name: "black", input: "#000000", want: RGB{}},
		{name: "mixed-case", input: "#aBcD09", want: RGB{R: 0xAB, G: 0xCD, B: 0x09}},
		{name: "short", input: "#fff", wantErr: true},
		{name: "missing-prefix", input: "FFFFFF", wantErr: true},
		{name: "malformed-hex", input: "#12G456", wantErr: true},
		{name: "empty", input: "", wantErr: true},
	}

	for _, tc := range tests {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			got, err := ParseHexColor(tc.input)
			if tc.wantErr {
				if !errors.Is(err, ErrInvalidHexColor) {
					t.Fatalf("ParseHexColor(%q) error = %v, want ErrInvalidHexColor", tc.input, err)
				}
				if got != (RGB{}) {
					t.Fatalf("ParseHexColor(%q) returned partial color %#v on error", tc.input, got)
				}
				return
			}

			if err != nil {
				t.Fatalf("ParseHexColor(%q) unexpected error: %v", tc.input, err)
			}
			if got != tc.want {
				t.Errorf("ParseHexColor(%q) = %#v, want %#v", tc.input, got, tc.want)
			}
		})
	}
}
```

Burada hata kontrolünü kısa devre etmeden yapmak önemli: yalnızca `err != nil` denetimi yanlış türde hata döndüren bir ayrıştırıcıyı geçirir; yalnızca renk değerini denetlemek de hata sırasında kısmi değer dönmesini fark etmez. O örnekte kalan kontroller anlamlı olmayacaksa `t.Fatalf`, bağımsız kontroller sürdürülebiliyorsa `t.Errorf` kullanın.

Önce tüm paketi, ardından tek bir alt testi çalıştırın:

```sh
go test ./...
go test -run 'TestParseHexColor/malformed-hex' -v
```

İlk komut tüm paket testlerini geçirmeli; ikinci komut yalnızca adı verilen `malformed-hex` alt testini göstermelidir. Alt test adlarını kararlı ve açıklayıcı tutun. Seçici olarak da kullanıldıkları için ham kullanıcı girdisini ad olarak koymayın.

## 🧪 Adım 3: Coverage Raporunu Puan Değil, Harita Olarak Okuyun

Coverage, testlerin çalıştırmadığı bir dala işaret ettiğinde faydalıdır; tek başına yüzde, assertion’ların anlamlı olup olmadığını söylemez. Go'nun `-cover` seçeneği deyim (statement) kapsamını raporlar; her davranışın veya sınırın doğru olduğunu kanıtlamaz. [`testing` paketi ve `go test` belgeleri](https://pkg.go.dev/testing), test API’lerini ve komut satırıyla ilişkisini açıklar.

Modül kökünden paket özetini ve yeniden kullanılabilir bir profili alın:

```sh
go test -cover ./...
go test -coverprofile=coverage.out ./...
go tool cover -func=coverage.out
go tool cover -html=coverage.out -o coverage.html
```

Özette paketin coverage yüzdesi görünür. Fonksiyon raporu çalıştırılmamış deyimleri bulmaya, HTML görünümü ise bu deyimlerin kod içindeki yerini incelemeye yarar. Bu boşlukları, örneğin zorunlu `#` öneki veya tam uzunluk gibi sözleşme davranışlarına yönelik test eklemek için kullanın; yalnızca oran yükselsin diye assertion eklemeyin. `coverage.out` ve `coverage.html` üretilmiş dosyalardır; projeniz raporları özellikle saklamıyorsa sürüm kontrolüne almayın.

## 🛠️ Adım 4: Ayrıştırıcının Sözleşmesini Fuzz Testiyle Sınayın

Fuzz testinden daha çok yararlanmak için rastgele girdinin bilinen bir çıktıyla eşleşmesini beklemek yerine bir özellik kontrol edin. Bu örnekte kabul edilen her girdi, döndürülen kanalları gösteren geçerli bir `#RRGGBB` olmalı; kanonik biçimi tekrar ayrıştırıldığında aynı renk elde edilmelidir. Go'nun fuzzing rehberi başlangıç girdilerini, `f.Fuzz` callback’ini ve `go test -fuzz` ile hedef çalıştırmayı anlatır ([resmî rehber](https://go.dev/doc/tutorial/fuzz)).

Bu hedefi `color_test.go` içine ekleyin. Gerekirse mevcut importlara `fmt`, `strings` ve `testing` ekleyin; hata sözleşmesini kontrol etmek için `errors` da kalmalıdır.

```go
func FuzzParseHexColor(f *testing.F) {
	for _, input := range []string{
		"#000000",
		"#aBcD09",
		"#FFFFFF",
		"#12G456",
		"#fff",
		"",
	} {
		f.Add(input)
	}

	f.Fuzz(func(t *testing.T, input string) {
		got, err := ParseHexColor(input)
		if err != nil {
			if !errors.Is(err, ErrInvalidHexColor) {
				t.Fatalf("ParseHexColor(%q) returned unexpected error: %v", input, err)
			}
			return
		}

		canonical := fmt.Sprintf("#%02X%02X%02X", got.R, got.G, got.B)
		if !strings.EqualFold(input, canonical) {
			t.Fatalf("ParseHexColor(%q) = %#v, canonical form is %q", input, got, canonical)
		}

		again, err := ParseHexColor(canonical)
		if err != nil || again != got {
			t.Fatalf("parsing canonical form %q = %#v, %v; want %#v, nil", canonical, again, err, got)
		}
	})
}
```

Başlangıç girdileri küçük harfli, büyük harfli ve karışık harfli geçerli değerlerin yanı sıra sık görülen bozuk biçimleri de kapsar. Normal `go test` bu başlangıç girdilerini çalıştırdığı için CI hızlı ve tekrarlanabilir bir kontrol alır. Girdileri değiştirerek keşif yapmak için süre sınırı belirleyin:

```sh
go test -fuzz='^FuzzParseHexColor$' -fuzztime=30s
```

Fuzz hedefi hızlı ve deterministik olmalı; ağ çağrılarına, saate, ortak değiştirilebilir duruma veya harici servislere bağlı olmamalıdır. Hata bulunduğunda Go, paket dizini yazılabiliyorsa yeniden üretilebilir girdiyi `testdata/fuzz/FuzzParseHexColor` altına kaydeder. Hatayı düzeltip bu girdiyi regresyon verisi olarak tutun; normal test çalıştırması da aynı sorunu yeniden kontrol eder. Hata ayıklarken başarısız corpus girdisini yeniden çalıştırmayı Go rehberinde de görebilirsiniz.

## 🧪 Adım 5: Test Akışının Tamamını Doğrulayın

Önce olağan testleri, sonra coverage’ı çalıştırın; elle sıralaması güç girdiler için de sınırlı süreli fuzzing yapın. Gerçek bir ayrıştırıcıda her sözleşme sınırına başlangıç girdisi ekleyin ve bozuk girdinin sentinel/tipli hata döndürmesi, doğrulamada reddedilmesi ya da başka biçimde ele alınması gerekip gerekmediğine karar verin. Hata metninin kendisi genel API sözleşmesinin parçası değilse metni birebir karşılaştırmayın; kararlı sınıflandırma için `errors.Is` veya `errors.As` tercih edin.

```sh
go test ./...
go test -cover ./...
go test -fuzz='^FuzzParseHexColor$' -fuzztime=30s
```

İlk komut başarısızsa yüzdeyi yorumlamadan önce regresyonu düzeltin. Fuzzing başarısız olduğunda hatalı girdiyi koruyun ve keşif tamamlanmadan önce düzeltmenin düz `go test` ile de geçtiğini görün. Daha uzun fuzz oturumlarını her hızlı yerel düzenleme döngüsüne değil, açık süre bütçesi olan zamanlanmış veya CI işlerine koyun.

---

## 🏁 Sonuç

Adlandırılmış tablo alt testleri beklenen davranışı görünür kılar, coverage çalıştırılmayan kod yollarını bulur, fuzz özellikleri ise elle seçilmiş örneklerin ötesini araştırır. Üretim sertleştirmesi için ayrıştırıcıya özgü sınır ve saldırgan girdi örnekleri ekleyin; ardından CI’da süre sınırı belirlenmiş fuzz hedefi çalıştırıp küçültülmüş her hatayı regresyon vakası olarak saklayın.
