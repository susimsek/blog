---
title: 'Go ile Komut Satırı Uygulaması: Flag’ler, Alt Komutlar ve Yapılandırma'
publishedDate: '2026-10-08'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Alt komutlara özel flag’ler, doğrulanan JSON yapılandırması, ortam değişkeni ve öngörülebilir öncelik sırasıyla küçük bir Go sunucu CLI’ı oluşturun.'
thumbnail: '/images/go-cli-flags-subcommands-config-thumbnail.webp'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
---

Her seçeneğin global olduğu ve yapılandırma kaynaklarının sessizce birbirini ezdiği bir komut satırı aracını işletmek zorlaşır. Go’nun standart `flag` paketi her alt komuta ayrı flag’ler verebilir; küçük bir yapılandırma yükleyicisi de öncelik sırasını açık hâle getirir. JSON, ortam değişkeni ve komut satırı ayarlarıyla çalışan `blogctl serve` komutunu oluşturacağız.

## 🌟 Yapılandırma Önceliğini Açıkça Belirleyin

Örnek şu sırayı kullanır: yerleşik varsayılanlar, JSON dosyası, ortam değişkenleri ve son olarak boş olmayan flag’ler. Sunucu başlamadan önce son değer doğrulanır. Bu politikayı tek bir fonksiyonda tutmak, yerel çalıştırmalarla dağıtımların tutarlı davranmasını sağlar.

```mermaid
flowchart LR
  accTitle: Yapılandırma önceliği
  accDescr: Yapılandırma sırayla varsayılanlardan, JSON dosyasından, ortam değişkenlerinden ve boş olmayan flag değerlerinden uygulanır, ardından doğrulanır.
  A[Varsayılanlar] --> B[JSON dosyası] --> C[Ortam değişkenleri] --> D[Boş olmayan flag'ler] --> E[Doğrulama]
```

Standart `flag` paketi kendiliğinden alt komut oluşturmaz. Program ilk argümandan komutu seçer ve kalan argümanları o komutun `flag.FlagSet` nesnesiyle ayrıştırır.

## 📋 Gereksinimler

- Go ve kullanılabilir bir terminal.
- `go mod init example.com/blogctl` komutuyla oluşturulmuş yeni bir modül.
- JSON ve ortam değişkenleri hakkında temel bilgi.

## 🛠️ Adım 1: Yapılandırmayı Yükleyin ve Doğrulayın

Dosyada süre `3s` gibi okunabilir bir metin olarak saklanır, ardından program bunu `time.Duration` değerine çevirir. Bilinmeyen JSON alanları reddedilir; böylece `readHeaderTimout` gibi yazım hataları sessizce yok sayılmaz.

```go filename="main.go"
package main

import (
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"
)

type serverConfig struct {
	Address           string
	ReadHeaderTimeout time.Duration
}

type fileConfig struct {
	Address           string `json:"address"`
	ReadHeaderTimeout string `json:"readHeaderTimeout"`
}

func loadConfig(path, addressFlag, timeoutFlag string) (serverConfig, error) {
	cfg := serverConfig{Address: ":8080", ReadHeaderTimeout: 5 * time.Second}

	if path != "" {
		file, err := os.Open(path)
		if err != nil {
			return serverConfig{}, fmt.Errorf("yapılandırma açılamadı: %w", err)
		}
		defer file.Close()

		decoder := json.NewDecoder(file)
		decoder.DisallowUnknownFields()
		var values *fileConfig
		if err := decoder.Decode(&values); err != nil {
			return serverConfig{}, fmt.Errorf("yapılandırma çözümlenemedi: %w", err)
		}
		if values == nil {
			return serverConfig{}, errors.New("config must be a JSON object")
		}
		var extra any
		if err := decoder.Decode(&extra); err != io.EOF {
			if err == nil {
				return serverConfig{}, errors.New("yapılandırma tek bir JSON nesnesi içermeli")
			}
			return serverConfig{}, fmt.Errorf("yapılandırma sonu okunamadı: %w", err)
		}
		if values.Address != "" {
			cfg.Address = values.Address
		}
		if values.ReadHeaderTimeout != "" {
			parsed, err := time.ParseDuration(values.ReadHeaderTimeout)
			if err != nil {
				return serverConfig{}, fmt.Errorf("readHeaderTimeout çözümlenemedi: %w", err)
			}
			cfg.ReadHeaderTimeout = parsed
		}
	}

	if value, ok := os.LookupEnv("BLOG_ADDRESS"); ok {
		cfg.Address = value
	}
	if value, ok := os.LookupEnv("BLOG_READ_HEADER_TIMEOUT"); ok {
		parsed, err := time.ParseDuration(value)
		if err != nil {
			return serverConfig{}, fmt.Errorf("BLOG_READ_HEADER_TIMEOUT çözümlenemedi: %w", err)
		}
		cfg.ReadHeaderTimeout = parsed
	}
	if addressFlag != "" {
		cfg.Address = addressFlag
	}
	if timeoutFlag != "" {
		parsed, err := time.ParseDuration(timeoutFlag)
		if err != nil {
			return serverConfig{}, fmt.Errorf("-read-header-timeout çözümlenemedi: %w", err)
		}
		cfg.ReadHeaderTimeout = parsed
	}

	if strings.TrimSpace(cfg.Address) == "" {
		return serverConfig{}, errors.New("adres boş olamaz")
	}
	if cfg.ReadHeaderTimeout <= 0 {
		return serverConfig{}, errors.New("header timeout pozitif olmalı")
	}
	return cfg, nil
}
```

`main.go` dosyasının ilk bölümü yapılandırma yükleyicisini tanımlar. Boş JSON ve flag değerleri önceki katmanı korur. Tanımlı bir ortam değişkeni boş olsa bile önceki değerin üzerine yazar: boş adres ancak boş olmayan bir flag ile değiştirilirse son doğrulamayı geçer; boş veya geçersiz süre ise ayrıştırma sırasında hemen hata verir. Bilinmeyen JSON alanı ve `null` belge de başlangıcı durdurur.

## 🛠️ Adım 2: Birbirinden Bağımsız Alt Komutlar Ekleyin

Her komut kendi `FlagSet` nesnesini alır. `serve` komutu HTTP sunucusu başlatır; `version` ise flag gerektirmeyen bir komut örneğidir. Fazladan konumsal argümanlar yok sayılmak yerine reddedilir.

```go filename="main.go"
func run(args []string) error {
	if len(args) == 0 {
		return errors.New("kullanım: blogctl <serve|version>")
	}

	switch args[0] {
	case "version":
		if len(args) != 1 {
			return errors.New("kullanım: blogctl version")
		}
		fmt.Println("blogctl dev")
		return nil
	case "serve":
		flags := flag.NewFlagSet("serve", flag.ContinueOnError)
		flags.SetOutput(os.Stderr)
		configPath := flags.String("config", "", "JSON yapılandırma dosyasının yolu")
		address := flags.String("addr", "", "dinleme adresini geçersiz kıl")
		timeout := flags.String("read-header-timeout", "", "header timeout değerini geçersiz kıl, ör. 3s")
		if err := flags.Parse(args[1:]); err != nil {
			if errors.Is(err, flag.ErrHelp) {
				return nil
			}
			return err
		}
		if flags.NArg() != 0 {
			return fmt.Errorf("beklenmeyen argümanlar: %s", strings.Join(flags.Args(), " "))
		}

		cfg, err := loadConfig(*configPath, *address, *timeout)
		if err != nil {
			return err
		}
		mux := http.NewServeMux()
		mux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = io.WriteString(w, "ok\n")
		})

		server := &http.Server{
			Addr:              cfg.Address,
			Handler:           mux,
			ReadHeaderTimeout: cfg.ReadHeaderTimeout,
		}
		log.Printf("listening address=%s read_header_timeout=%s", cfg.Address, cfg.ReadHeaderTimeout)
		if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			return err
		}
		return nil
	default:
		return fmt.Errorf("bilinmeyen komut %q; serve veya version kullanın", args[0])
	}
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(2)
	}
}
```

Bu, aynı `main.go` dosyasının devamıdır. Sunucu, istek başlıklarını bekleme süresini `ReadHeaderTimeout` ile sınırlar; bu ayar handler içindeki alt işlemlere context son tarihi eklemez.

## 🛠️ Adım 3: Dosya, Ortam ve Flag Değerlerini Kullanın

Küçük bir JSON dosyası oluşturun. Komut satırı ayarları dosya ve ortam değişkeninin üzerine yazar; böylece tek seferlik yerel port değişikliği için dağıtım yapılandırmasını düzenlemek gerekmez.

```json filename="server.json"
{
  "address": ":8080",
  "readHeaderTimeout": "3s"
}
```

Sunucuyu `go run . serve -config server.json -addr :9090` ile başlatın. Başlangıç logu `address=:9090 read_header_timeout=3s` göstermeli; `curl -i http://localhost:9090/healthz` isteği `200` ve `ok` döndürmelidir. `BLOG_ADDRESS=:7070` gibi ortam değişkeni JSON dosyasından önceliklidir, ancak `-addr` tarafından geçersiz kılınır.

`go run . version` komutu `blogctl dev` yazdırır. Programın kendi çıkış kodunu doğrulamak için binary'yi oluşturup çalıştırın:

```bash
go build -o blogctl .
./blogctl serve -read-header-timeout invalid
echo $?
```

Program süre çözümleme hatası verir ve `2` koduyla çıkar. `go run` kullanıldığında ise Go komutu programın başarısızlığını bildirir ve kendisi `1` koduyla çıkar.

## 🛠️ Adım 4: Komutu Test Edilebilir Tutun

Komut dağıtımı `run(args)` fonksiyonu olduğundan testler süreç genelindeki `os.Args` değerini değiştirmeden argümanları doğrudan verebilir. Öncelik sırasını ve doğrulamayı ayrı test edebilmek için `loadConfig` fonksiyonunu da bağımsız tutun.

```go filename="main_test.go"
func TestLoadConfigPrecedence(t *testing.T) {
	path := filepath.Join(t.TempDir(), "server.json")
	contents := `{"address":":8081","readHeaderTimeout":"4s"}`
	if err := os.WriteFile(path, []byte(contents), 0o600); err != nil {
		t.Fatal(err)
	}

	t.Setenv("BLOG_ADDRESS", ":7070")
	t.Setenv("BLOG_READ_HEADER_TIMEOUT", "7s")
	cfg, err := loadConfig(path, ":9090", "2s")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Address != ":9090" || cfg.ReadHeaderTimeout != 2*time.Second {
		t.Fatalf("config = %+v, CLI değerleri bekleniyordu", cfg)
	}
}
```

Test import’larına `os`, `path/filepath`, `testing` ve `time` ekleyin. JSON kökünü kontrol etmek için aynı dosyaya şu testi ekleyin:

```go filename="main_test.go"
func TestLoadConfigRejectsNull(t *testing.T) {
	path := filepath.Join(t.TempDir(), "server.json")
	if err := os.WriteFile(path, []byte("null"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := loadConfig(path, "", ""); err == nil {
		t.Fatal("expected null configuration to be rejected")
	}
}
```

`go test ./...` çalıştırın; iki test de geçmelidir.

---

## 🏁 Sonuç

Bu CLI, komuta özel flag’lere, açık bir yapılandırma önceliğine ve dinleme soketini açmadan önce doğrulamaya sahiptir. Üretime geçmeden önce sinyalle tetiklenen düzenli kapatmayı ekleyin, gizli yapılandırmaları loglardan çıkarın ve hatalı dosya ile ortam değerlerini yayın hattında test edin.
