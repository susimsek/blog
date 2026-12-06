---
title: 'Go’da log/slog ile Yapılandırılmış Loglama'
publishedDate: '2026-07-14'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Go’nun standart log/slog paketiyle JSON loglayıcı kurun, istek bağlamını açıkça ilişkilendirin, hassas alanları koruyun ve kayıtları test edin.'
thumbnail: '/images/go-structured-logging-slog-thumbnail.webp'
readingTime: '11 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'cyan'
  - id: 'structured-logging'
    name: 'Yapılandırılmış Loglama'
    color: 'green'
---

Düz metin logları üretmek kolaydır; ancak çok sayıda istek ve bileşen aynı serviste buluştuğunda bunları süzmek zorlaşır. Go’nun `log/slog` paketi, her kayda bir mesajın yanında türü belli alanlar eklemenizi sağlar; böylece log toplayıcıları metni tahmin ederek ayrıştırmak zorunda kalmaz. Bu rehberde JSON loglayıcıyı kuracak, istek bağlamını bilinçli biçimde ekleyecek ve üretilen kayıtları test edeceğiz.

## 🌟 Log Satırlarını Sorgulanabilir Olaylara Dönüştürün

`log/slog`, Go 1.21 ile standart kütüphaneye eklendi. Tasarımda log çağrılarını `Logger`, olay verisini `Record`, biçimlendirme ve çıktıyı ise `Handler` üstlenir. Böylece uygulama kodundaki çağrılar aynı kalırken çıktı biçimini handler belirler. Bu ayrımı [Go’nun yapılandırılmış loglama duyurusu](https://go.dev/blog/slog) anlatır; aşağıdaki API’lerin ayrıntıları [`log/slog` paket belgelerinde](https://pkg.go.dev/log/slog) yer alır.

JSON handler her kayıt için tek bir JSON nesnesi üretir. İstek kimliğini veya durum kodunu cümlenin içine yazmak yerine adlandırılmış alanlar olarak ekleyin. Operasyon ekipleri böylece mesajı okunabilir tutarken kayıtları tutarlı alanlara göre filtreleyebilir ve gruplayabilir. Bu biçim, sürecin standart çıktısını zaten okuyup taşıyan bir log toplayıcının bulunduğu container ve barındırılan ortamlarda kullanışlıdır; uygulamanın ayrıca log döndürme mekanizması yönetmesi gerekmez.

## 📋 Gereksinimler

- `log/slog` standart kütüphanesini içeren Go 1.21 veya üzeri.
- Go modülleri, fonksiyonlar, `context.Context` ve `testing` paketi hakkında temel bilgi.
- Logları standart çıktı veya test buffer’ı gibi bir `io.Writer` hedefine yönlendirebileceğiniz bir servis ya da küçük bir uygulama.

## 🛠️ Adım 1: JSON Loglayıcıyı Yapılandırın

Handler’ı uygulama başlarken bir kez oluşturun ve ihtiyaç duyan bileşenlere loglayıcıyı parametre olarak verin. Aşağıdaki örnek en düşük seviyeyi `LOG_LEVEL` ortam değişkeninden okur. Değer boşsa veya `info` ise `INFO` kullanılır; tanınmayan bir değer ise loglama politikası sessizce değişmesin diye uygulama başlatılmaz. Seviyeyi açıkça belirtmek davranışı görünür kılar; JSON handler’a seviye verilmezse varsayılan `INFO` olur.

```go
package main

import (
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
)

func parseLevel(raw string) (slog.Level, error) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", "info":
		return slog.LevelInfo, nil
	case "debug":
		return slog.LevelDebug, nil
	case "warn", "warning":
		return slog.LevelWarn, nil
	case "error":
		return slog.LevelError, nil
	default:
		return 0, fmt.Errorf("unsupported LOG_LEVEL %q", raw)
	}
}

func redact(_ []string, attr slog.Attr) slog.Attr {
	key := strings.ToLower(strings.ReplaceAll(attr.Key, "-", "_"))
	switch key {
	case "authorization", "cookie", "password", "token", "access_token", "refresh_token", "api_key", "secret":
		return slog.String(attr.Key, "[REDACTED]")
	default:
		return attr
	}
}

func newLogger(out io.Writer, rawLevel string) (*slog.Logger, error) {
	level, err := parseLevel(rawLevel)
	if err != nil {
		return nil, err
	}

	handler := slog.NewJSONHandler(out, &slog.HandlerOptions{
		Level:       level,
		ReplaceAttr: redact,
	})
	return slog.New(handler).With("service", "orders"), nil
}

func main() {
	logger, err := newLogger(os.Stdout, os.Getenv("LOG_LEVEL"))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}

	logger.Info("service started")
}
```

[`NewJSONHandler` ve `HandlerOptions` belgeleri](https://pkg.go.dev/log/slog#NewJSONHandler) JSON çıktısını, seviye süzgecini ve `ReplaceAttr` kancasını açıklar. Maskeleme kancasını ek bir savunma katmanı olarak görün; tüm istek veya domain nesnelerini loglamanın güvenli olduğu anlamına gelmez. Bu örnek yalnızca belirtilen alan adlarını yakalar; sırlar hata mesajlarının içinde veya beklenmeyen bir alan adında yine sızabilir. Alanları bilinçli seçin ve bu politikayı uygulamanın veri sınıflandırma kurallarıyla birlikte güncel tutun.

## 🛠️ Adım 2: Kalıcı Alanlarla Olay Alanlarını Ayırın

Servis veya bileşen adı gibi birçok kayıtta değişmeyen değerleri `Logger.With` ile bağlayın. Tek bir olayı anlatan değerleri ise o kayda ekleyin. Bu ayrım kayıtları sadeleştirir ve sık kullanılan sorguların tutarlı kalmasına yardımcı olur.

```go
package main

import "log/slog"

func logOrderAccepted(logger *slog.Logger, orderID string, itemCount int) {
	checkoutLog := logger.With("component", "checkout")
	checkoutLog.Info(
		"order accepted",
		"order_id", orderID,
		"item_count", itemCount,
	)
}
```

Aynı kavram için alan adını ve türünü servis genelinde sabit tutun: `item_count` bir çağrıda tamsayı, diğerinde metin olmamalı. Mesaj kısa ve değişmez kalsın; sorgulanabilir bir alan varken değişken değerleri mesaja eklemeyin. Örneğin `slog.Info("order accepted", "order_id", id)` çağrısı, değeri `fmt.Sprintf` ile cümleye gömmekten daha kolay aranır.

Birbiriyle ilişkili alanları JSON’da ayrı bir nesne olarak sunmak için grup kullanabilirsiniz:

```go
package main

import (
	"log/slog"
	"time"
)

func logRequestCompleted(
	logger *slog.Logger,
	method string,
	route string,
	status int,
	duration time.Duration,
) {
	logger.Info(
		"request completed",
		slog.Group("http",
			slog.String("method", method),
			slog.String("route", route),
			slog.Int("status_code", status),
			slog.Duration("duration", duration),
		),
	)
}
```

`route` alanında `/orders/{id}` gibi sınırlı ve sabit bir rota şablonu kullanın; kimlik veya sorgu parametresi taşıyan serbest biçimli URL’yi değil. Yapılandırılmış log aramayı kolaylaştırır ama metriğin yerini tutmaz. İstek oranları ve süre dağılımları için metrik sistemi kullanın; sınırsız sayıda farklı değer üretebilecek alanları metrik etiketi hâline getirmeyin.

## 🛠️ Adım 3: İstek Bağlamıyla Kayıtları İlişkilendirin

Bağlamı, gerektiğinde özel bir handler inceleyebilsin diye `context.Context` alan log metotlarına iletin. Yerleşik JSON handler, bağlamdaki değerleri kendiliğinden kayda kopyalamaz; sorguda kullanacağınız kimlikleri logger’a alan olarak ekleyin. İstek kimliğini güvenilir bir ara katmanda üretin veya upstream’den gelen değeri doğrulayın; istemcinin gönderdiği başlığı olduğu gibi loglamayın.

```go
package main

import (
	"context"
	"log/slog"
)

func logRequestStarted(
	ctx context.Context,
	base *slog.Logger,
	requestID string,
	method string,
	route string,
) {
	requestLog := base.With(
		"request_id", requestID,
		"http.method", method,
		"http.route", route,
	)
	requestLog.InfoContext(ctx, "request started")
}
```

HTTP sınırında isteğe özgü loglayıcıyı oluşturup o isteği işleyen servise verin. Böylece istek alanlarını sessizce atlayan bir global logger’a bağımlı kalmazsınız. İzleme (tracing) kullanıyorsanız trace ve span kimliklerini ayrıca ekleyin ya da bu değerleri bağlamdan okumak üzere tasarlanmış bir handler seçin. Bağlamı metoda iletmek, yerleşik handler’ın içindeki rastgele değerleri keşfetmesini sağlamaz.

## 🛠️ Adım 4: Hassas Verileri ve Hataları Denetleyin

Her alanı saklanabilecek, indekslenebilecek ve uygulamanın ana veritabanından daha geniş bir ekipçe görülebilecek veri olarak değerlendirin. Tam struct’ları, istek gövdelerini, başlıkları, çerezleri, kimlik bilgilerini veya kullanıcı girdilerini loglamak yerine operasyon için gerekli alanları bir izin listesiyle seçin. JSON kodlama satır sonlarını biçim açısından güvenli hâle getirir; ancak hassas ya da gereğinden fazla veriyi saklamayı güvenli yapmaz.

Hata durumlarında sınırsız bir hata metni yerine sabit bir hata kategorisi çoğu zaman daha kullanışlıdır:

```go
package main

import (
	"context"
	"log/slog"
)

func logPersistenceFailure(ctx context.Context, logger *slog.Logger) {
	logger.ErrorContext(
		ctx,
		"order persistence failed",
		"error_code", "storage_unavailable",
		"retryable", true,
	)
}
```

Bir `error`; veritabanı ifadesi, bağlantı dizesi, kullanıcı girdisi veya başka bir sır içerebilir. İçeriği denetimli ve incelenmişse hata metnini loglayın; aksi durumda onaylı bir koda eşleyin ve ayrıntılı tanı bilgisini erişimi kısıtlı bir kanalda tutun. Maskeleme kancaları hatasız çalışacağı garanti edilen bir güvenlik sınırı değildir; öncelikle gizli alanları oluşturmamaya çalışın.

## 🧪 Adım 5: JSON Kaydını ve Yaygın Hataları Doğrulayın

Çıktı sınırında test etmek için handler’a bir buffer verin. Üretilen JSON’ı ayrıştırıp alanları doğrulamak, log toplayıcının alacağı biçimi; seviye filtresi ve maskeleme kancası dâhil kontrol eder.

```go
package main

import (
	"bytes"
	"encoding/json"
	"testing"
)

func TestJSONLoggerWritesFilteredAndRedactedRecords(t *testing.T) {
	var out bytes.Buffer
	logger, err := newLogger(&out, "warn")
	if err != nil {
		t.Fatal(err)
	}

	logger.Info("below threshold")
	if out.Len() != 0 {
		t.Fatalf("INFO record should be filtered, got %q", out.String())
	}

	logger.Error("storage unavailable",
		"error_code", "storage_unavailable",
		"token", "test-secret",
	)

	var record map[string]any
	if err := json.Unmarshal(out.Bytes(), &record); err != nil {
		t.Fatalf("parse JSON log record: %v", err)
	}
	for key, want := range map[string]any{
		"level":      "ERROR",
		"msg":        "storage unavailable",
		"service":    "orders",
		"error_code": "storage_unavailable",
		"token":      "[REDACTED]",
	} {
		if record[key] != want {
			t.Errorf("record[%q] = %v, want %v", key, record[key], want)
		}
	}
}
```

`go test ./...` komutu başarılı olmalı; çıktıda tek bir `ERROR` JSON kaydı bulunmalı, `INFO` kaydı yazılmamalı ve token `[REDACTED]` değerine dönüşmelidir. Geçersiz `LOG_LEVEL` değerleri ile hassas veri taşıyabilecek özel alanlar için de test ekleyin. `slog` kullanımında sık rastlanan hatalar arasında eşleşmeyen anahtar-değer argümanı, tutarsız alan adları, tüm isteği tek alan olarak loglamak ve bağlamdaki değerin JSON’a kendiliğinden yazılacağını varsaymak bulunur. `slog.String` ve `slog.Int` gibi türü belirli kurucular alanın amacını açık eder; `LogAttrs` metodunu ancak ölçüm sonucunda alan oluşturmanın sıcak noktada maliyet yarattığı görülürse değerlendirin.

---

## 🏁 Sonuç

Ortaya; yapılandırılabilir bir JSON handler, servis düzeyinde ortak alanlar, açık istek ilişkilendirmesi, denetimli alanlar ve çıktıyı sınayan bir test çıkar. Canlıya almadan önce maskeleme izin listesini handler’ların üretebileceği verilerle karşılaştırın ve her hassas alan için regresyon testi ekleyin.
