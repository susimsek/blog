---
title: 'Go Dosya İşlemleri: Okuma, Yazma ve JSON'
publishedDate: '2026-11-22'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Go standart kütüphanesiyle metin dosyalarını okuyup yazın, JSON kodlayıp doğrulayın; dosya hatalarını ve temizliği yönetin.'
thumbnail: '/images/go-file-operations-json-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
---

Yapılandırma dosyaları ve küçük veri çıktıları çoğu zaman düz metin veya JSON olarak başlar. Go standart kütüphanesi ikisini de okuyup yazabilir; ancak doğru hata yönetimi, girdi sınırları ve temizlik de kodlama kadar önemlidir. Bu öğreticide bu kararları geçici bir dizinde uygulayan çalıştırılabilir bir program geliştireceğiz.

## 🌟 Ne Geliştireceğiz?

Program bir metin dosyası ve JSON yapılandırması yazacak, bunları geri okuyacak ve çözümlenen alanları doğrulayacak. Geçersiz girdileri deneyerek hatalı yapılandırmanın sessizce kabul edilmesi yerine hata alındığını göreceğiz. Tüm yollar özel bir geçici dizinde oluşturulacak ve program dönerken silinecek.

## 📋 Gereksinimler

- Go kurulu olmalı; örnek yalnızca standart kütüphaneyi kullanır ve üçüncü taraf bağımlılık gerektirmez.
- Geçici dizin oluşturma iznine sahip bir terminal. Aşağıdaki komutlar POSIX kabuğu varsayar.
- Go struct'ları, hataları ve `go run` komutu hakkında temel bilgi.

## 🛠️ Adım 1: Bağımsız Bir Program Oluşturun

Boş bir çalışma dizini oluşturun ve aşağıdaki eksiksiz programı `main.go` dosyasına yerleştirin. Gösterildiği gibi çalıştırıldığında `go.mod` dosyası gerekmez.

```go filename="main.go"
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const maxJSONBytes = 4096

type Config struct {
	Name    string `json:"name"`
	Retries *int   `json:"retries"`
}

func readConfig(path string) (cfg Config, err error) {
	f, err := os.Open(path)
	if err != nil {
		return cfg, fmt.Errorf("open config: %w", err)
	}
	defer func() { err = errors.Join(err, f.Close()) }()

	data, err := io.ReadAll(io.LimitReader(f, maxJSONBytes+1))
	if err != nil {
		return cfg, fmt.Errorf("read config: %w", err)
	}
	if len(data) > maxJSONBytes {
		return cfg, fmt.Errorf("config exceeds %d bytes", maxJSONBytes)
	}

	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&cfg); err != nil {
		return cfg, fmt.Errorf("decode config: %w", err)
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return cfg, errors.New("config must contain exactly one JSON value")
	}
	if strings.TrimSpace(cfg.Name) == "" || cfg.Retries == nil || *cfg.Retries < 0 || *cfg.Retries > 10 {
		return cfg, errors.New("name is required and retries must be between 0 and 10")
	}
	return cfg, nil
}

func run(mode string) (err error) {
	dir, err := os.MkdirTemp("", "go-files-*")
	if err != nil {
		return fmt.Errorf("create temporary directory: %w", err)
	}
	defer func() { err = errors.Join(err, os.RemoveAll(dir)) }()

	textPath := filepath.Join(dir, "notes.txt")
	if err := os.WriteFile(textPath, []byte("Hello, Go!\n"), 0600); err != nil {
		return fmt.Errorf("write text: %w", err)
	}
	text, err := os.ReadFile(textPath)
	if err != nil {
		return fmt.Errorf("read text: %w", err)
	}
	fmt.Printf("Text: %s", text)

	retries := 3
	data, err := json.MarshalIndent(Config{Name: "demo", Retries: &retries}, "", "  ")
	if err != nil {
		return fmt.Errorf("encode config: %w", err)
	}
	switch mode {
	case "valid":
	case "unknown":
		data = []byte(`{"name":"demo","retries":3,"extra":true}`)
	case "trailing":
		data = []byte(`{"name":"demo","retries":3} {}`)
	case "missing":
		data = []byte(`{"name":"demo"}`)
	case "large":
		data = bytes.Repeat([]byte(" "), maxJSONBytes+1)
	default:
		return fmt.Errorf("unknown mode %q", mode)
	}
	jsonPath := filepath.Join(dir, "config.json")
	if err := os.WriteFile(jsonPath, data, 0600); err != nil {
		return fmt.Errorf("write config: %w", err)
	}
	cfg, err := readConfig(jsonPath)
	if err != nil {
		return err
	}
	fmt.Printf("Config: name=%s retries=%d\n", cfg.Name, *cfg.Retries)
	return nil
}

func main() {
	mode := "valid"
	if len(os.Args) > 2 {
		fmt.Fprintln(os.Stderr, "usage: go run main.go [valid|unknown|trailing|missing|large]")
		os.Exit(2)
	}
	if len(os.Args) == 2 {
		mode = os.Args[1]
	}
	if err := run(mode); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
```

`filepath.Join` işletim sistemine uygun yollar oluşturur. `os.WriteFile` dosyayı oluşturur veya içeriğini sıfırlar ve kapatır; `0600` yeni dosya için yalnızca sahibine erişim ister, ancak sonuç platform izinlerine ve işlemin umask değerine bağlıdır. Mevcut bir dosyanın izinlerini değiştirmez. `os.ReadFile` metin dosyasının tamamını belleğe yükler; küçük dosyayı programın kendisi yazdığı için burada uygundur. Büyük veya güvenilmeyen girdileri ise sınırlayın ya da akış halinde okuyun.

## 🛠️ Adım 2: JSON ve Hata Yönetimini İnceleyin

`json.MarshalIndent`, dışa açık struct alanlarını `json` etiketlerini kullanarak okunabilir JSON'a dönüştürür. `readConfig` dosyayı açar ve 4096 baytlık sınırın en fazla bir bayt ötesini okur; böylece büyük bir dosyayı tamamen belleğe almadan sınır aşımı tespit edilir. Ertelenmiş kapatma hatası önceki hatayla birleştirilir. Dıştaki `run` fonksiyonu da hata durumları dahil, `main` çıkmadan önce geçici dizini siler.

Decoder bilinmeyen nesne alanlarını reddeder; ikinci decode işlemi dosya sonunu gerektirir ve böylece boşluklara izin verirken sondaki ek değerleri veya bozuk baytları reddeder. İşaretçi, eksik veya `null` olan `retries` değerini açıkça verilmiş sıfırdan ayırır; doğrulama ayrıca boş olmayan bir ad ve 0 ile 10 arasında bir değer ister. Yalnızca JSON çözümleme bu iş kurallarını uygulamaz. Standart decoder yinelenen anahtarları kabul edebilir ve alan adlarını büyük/küçük harf duyarsız eşleştirebilir; biçiminiz bunları reddetmeyi gerektiriyorsa daha katı bir çözümleme kullanın.

## 🧪 Adım 3: Çalıştırın ve Doğrulayın

`main.go` dosyasının bulunduğu dizinde çalıştırın:

```bash
go run main.go
```

Beklenen çıktı:

```text
Text: Hello, Go!
Config: name=demo retries=3
```

Her hatayı ayrı ayrı deneyin; her komut temizlikten sonra hata yazdırmalı ve sıfır olmayan kodla çıkmalıdır:

```bash
go run main.go unknown
go run main.go trailing
go run main.go missing
go run main.go large
```

Örnekler sırasıyla bilinmeyen bir alanı, ek JSON'u, eksik zorunlu değeri ve sınırı aşan dosyayı reddeder. Geçici dizinin yolu her çalıştırmada değişir ve dizin otomatik silinir; `main.go` çalışma dizininizde kalır.

## 🛠️ Adım 4: Yaklaşımı Güvenli Şekilde Uyarlayın

Kalıcı veriler için uygulamanın sahip olduğu güvenilir bir dizin seçin ve yaşam döngüsünü ayrıca yönetin. Güvenilmeyen bir yolu birleştirip temel dizinin içinde kaldığını varsaymayın: dizin aşımı ve sembolik bağlantılar açık bir kapsam sınırlandırma stratejisi gerektirir. Gizli bilgileri loglamayın veya geniş erişimli dosyalara koymayın. `os.WriteFile` atomik bir değiştirme işlemi değildir ve başarısız bir yazma kısmi veri bırakabilir; tutarlılık gerektiğinde hedef dizinde geçici bir dosyaya yazın, yazma ve kapatma hatalarını kontrol edin ve hedef platforma uygun bir yeniden adlandırma stratejisi kullanın. Çökme sonrası kalıcılık ayrıca dosyanın ve dizinin senkronize edilmesini gerektirebilir; eşzamanlı yazıcıların koordinasyona ihtiyacı vardır.

Büyük metin dosyalarında `os.ReadFile` yerine `bufio.Scanner` veya tamponlu bir okuyucu değerlendirin; yineleme hatalarını kontrol edin ve Scanner'ın token boyutu sınırını hesaba katın. JSON için akış halinde işleme koleksiyonlarda yararlı olabilir, ancak güvenilmeyen girdilere açık boyut sınırları uygulayın. İlgili API sözleşmeleri için resmi [`os`](https://pkg.go.dev/os), [`encoding/json`](https://pkg.go.dev/encoding/json) ve [`bufio`](https://pkg.go.dev/bufio) belgelerine bakın.

---

## 🏁 Sonuç

Metin ve JSON yazıp okuduk, boyutu sınırlı bir yapılandırmayı doğruladık ve bir işlem başarısız olduğunda bile geçici dosyaları temizledik. Saklama konumunu, izinleri, doğrulama kurallarını ve değiştirme stratejisini uygulamanızın verilerine ve çalışma ortamına göre uyarlayın.
