---
title: 'Go Interface ve Generics ile Yeniden Kullanılabilir API Tasarımı'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Go arayüzleri ile generic tür parametrelerini doğru yerde kullanın; context desteği, hataları saran bir batch doğrulayıcı ve yinelenen anahtarları reddeden tip güvenli bir indeks kurun.'
thumbnail: '/images/go-interfaces-generics-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'generics'
    name: 'Generics'
    color: 'pink'
  - id: 'clean-coding'
    name: 'Temiz Kodlama'
    color: 'orange'
---

Go’da yeniden kullanılabilir API tasarlarken somut türleri `any` arkasına saklamak ya da gereğinden büyük bir soyutlama kurmak zorunda değilsiniz. Çağıran taraf davranışı değiştirecekse arayüz, aynı işlemin farklı somut türleri koruması gerekiyorsa generic tür parametreleri uygundur. Bu yazıda ikisini küçük bir ürün doğrulama paketinde birleştirip hata sözleşmelerini test edeceğiz.

## 🌟 Davranışı arayüzle, algoritmayı generics ile ifade edin

Arayüz, bir değerin hangi işlemi sunacağını tanımlar. Tür parametresi ise algoritmanın somut türünü bilmeden o türden değerleri taşımasını sağlar. Yeniden kullanım tasarlarken bunları birbirinin alternatifi saymak yerine, çözülmesi gereken farklı sorunlar olarak görmek daha açıklayıcıdır.

Örneğin ürün, kullanıcı ya da içe aktarma satırı için doğrulama kuralları değişebilir; buna karşılık listeyi dolaşan döngü ve hata yönetimi aynı kalır. Kurallar davranış olduğu için doğrulayıcıyı arayüzle tanımlarız. Öğe türü algoritmayı değiştirmeden çeşitlendiği için de tür parametresi kullanırız. Go ekibinin [generics kullanma tercihleri hakkındaki yazısı](https://go.dev/blog/when-generics), önce somut kodla başlamayı, tür parametrelerini gerçekten türden bağımsız bir işlem ortaya çıktığında eklemeyi öneriyor.

## 📋 Gereksinimler

- Tür parametreleri kullandığımız için Go 1.18 veya üzeri.
- Metotlar, arayüzler, slice, map ve `errors.Is` hakkında temel bilgi.
- Örnek dosyaları ekleyip `go test ./...` çalıştırabileceğiniz bir Go modülü.

Örneklerde yalnızca standart kütüphane kullanılıyor. Tür çıkarımı ve constraint tanımlama adımlarını ayrıca incelemek için [resmî Go generics öğreticisi](https://go.dev/doc/tutorial/generics) yararlı bir kaynaktır.

## 🛠️ Adım 1: Küçük bir davranış sözleşmesi tanımlayın

Yeniden kullanılabilir API’yi `catalog` gibi bir pakete koyun. Generic arayüz sayesinde her uygulama tek bir somut öğe türünü doğrular; çağıran kod da tür güvenliğini korur.

```go
// validator.go
package catalog

import (
	"context"
	"errors"
	"fmt"
)

type Validator[T any] interface {
	Validate(context.Context, T) error
}

var ErrDuplicateKey = errors.New("duplicate key")

func ValidateAll[T any](ctx context.Context, validator Validator[T], items []T) error {
	for i, item := range items {
		if err := ctx.Err(); err != nil {
			return fmt.Errorf("validate item %d: %w", i, err)
		}
		if err := validator.Validate(ctx, item); err != nil {
			return fmt.Errorf("validate item %d: %w", i, err)
		}
	}
	return nil
}
```

`ValidateAll`, ürünlere özgü kuralları bilmez. `Validator[T]` uygulamasını alır, her çağrıdan önce iptal durumunu denetler ve ilk hatada durur. `%w` ile sarmalama, hata iletisinde öğenin sırasını gösterirken asıl nedeni `errors.Is` veya `errors.As` ile incelemeyi de mümkün kılar.

Bu generic arayüz, çağıran tarafın adlandırılmış ve birbirinin yerine kullanılabilir doğrulayıcılara ihtiyaç duyduğu durumda anlamlıdır; örneğin gerçek uygulama ile test taklidi gibi. Özelleştirilecek tek şey yerel bir işlemse `func(context.Context, T) error` türünde bir fonksiyon parametresi daha sade olabilir. Paketin gerçekten gerektirdiği en dar sözleşmeyi seçin.

## 🛠️ Adım 2: Türden bağımsız işlemi genelleştirin

Ürünleri, hesapları ya da başka slice öğelerini bir anahtara göre indekslemek aynı algoritmadır; yalnızca öğe ve anahtar türleri değişir. Map anahtarları karşılaştırılabilir olmak zorunda olduğundan `K` için bu koşulu belirtiriz. `T` için ek bir kısıt gerekmez.

```go
func IndexBy[T any, K comparable](items []T, key func(T) K) (map[K]T, error) {
	if key == nil {
		return nil, errors.New("key function is nil")
	}

	indexed := make(map[K]T, len(items))
	for i, item := range items {
		k := key(item)
		if _, exists := indexed[k]; exists {
			return nil, fmt.Errorf("%w at item %d: %v", ErrDuplicateKey, i, k)
		}
		indexed[k] = item
	}
	return indexed, nil
}
```

Fonksiyon, aynı anahtar geldiğinde önceki değeri sessizce ezmek yerine hata verir. Hata `ErrDuplicateKey` değerini sardığı için çağıran taraf ileti metnini ayrıştırmadan bu durumu tanıyabilir. Dönen map üzerinde dolaşım sırası garanti edilmez. Anahtarı fonksiyonla sağlamak, `Key` metodu olmayan üçüncü taraf ya da yerleşik türleri de değiştirmeden indekslemeyi sağlar.

## 🛠️ Adım 3: Somut bir türün doğrulamasını yazın

Alan kurallarını somut türde tutup generic sözleşmenin yalnızca tekrarlanan akışı üstlenmesini sağlayın. Bu örnekte fiyatı `int64` kuruş olarak saklamak, ikili kayan nokta yuvarlama sorunlarını önler.

```go
// product.go
package catalog

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

type Product struct {
	SKU        string
	PriceCents int64
}

var ErrInvalidProduct = errors.New("invalid product")

type ProductValidator struct{}

func (ProductValidator) Validate(ctx context.Context, product Product) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if strings.TrimSpace(product.SKU) == "" {
		return fmt.Errorf("%w: SKU is required", ErrInvalidProduct)
	}
	if product.PriceCents < 0 {
		return fmt.Errorf("%w: price cannot be negative", ErrInvalidProduct)
	}
	return nil
}
```

`ProductValidator`, herhangi bir `implements` bildirimi olmadan `Validator[Product]` arayüzünü karşılar. Veritabanı kullanan ya da farklı politikalar uygulayan bir doğrulayıcı da aynı sözleşmeyi karşılayabilir; listeyi dolaşan kodu değiştirmek gerekmez. Girdi/çıktı işlemi yapan uygulamalar, yalnızca dış döngüdeki kontrole güvenmemeli; kendileri de verilen context’e uymalıdır.

## 🧪 Adım 4: API’yi kullanın ve garantilerini test edin

Çağrı noktasındaki `[]Product`, tür çıkarımı için yeterlidir; cast ya da açık tür argümanı gerekmez. Önce ürünleri doğrulayın, ardından yinelenen SKU’ları ayrı bir hata olarak ele alın.

```go
products := []Product{
	{SKU: "BK-101", PriceCents: 1299},
	{SKU: "BK-205", PriceCents: 2499},
}

if err := ValidateAll(ctx, ProductValidator{}, products); err != nil {
	return err
}

bySKU, err := IndexBy(products, func(product Product) string {
	return product.SKU
})
if err != nil {
	return err
}
```

Testler hem hata bağlamını hem de hata türünün korunmasını doğrulamalı. Aşağıdaki testleri aynı paketteki `validator_test.go` dosyasına ekleyin:

```go
package catalog

import (
	"context"
	"errors"
	"strings"
	"testing"
)

func TestValidateAllWrapsItemAndCause(t *testing.T) {
	products := []Product{
		{SKU: "BK-101", PriceCents: 1299},
		{SKU: " ", PriceCents: 500},
	}

	err := ValidateAll(context.Background(), ProductValidator{}, products)
	if !errors.Is(err, ErrInvalidProduct) {
		t.Fatalf("ValidateAll() error = %v, want ErrInvalidProduct", err)
	}
	if !strings.Contains(err.Error(), "item 1") {
		t.Fatalf("ValidateAll() error = %v, want item index", err)
	}
}

func TestIndexByRejectsDuplicateKeys(t *testing.T) {
	products := []Product{{SKU: "BK-101"}, {SKU: "BK-101"}}
	_, err := IndexBy(products, func(product Product) string { return product.SKU })
	if !errors.Is(err, ErrDuplicateKey) {
		t.Fatalf("IndexBy() error = %v, want ErrDuplicateKey", err)
	}
}

func TestValidateAllHonorsCanceledContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	err := ValidateAll(ctx, ProductValidator{}, []Product{{SKU: "BK-101"}})
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("ValidateAll() error = %v, want context.Canceled", err)
	}
}
```

Modül kökünden `go test ./...` çalıştırın; üç test de geçmelidir. Sık görülen bir hata, `any` kabul edip türü sonradan type assertion ile çıkarmaktır. Bu yaklaşım tür uyuşmazlıklarını derleme zamanından çalışma zamanına taşır ve API’nin güvencesini azaltır. Ayrıca `comparable`, dilin karşılaştırma koşuludur; iş anahtarının anlamlı ve kararlı olduğu garantisini vermez. Örneğin kayan noktalı `NaN` değerleri kendilerine eşit olmadığından güvenilir arama ve yinelenen anahtar kontrolü beklenen map anahtarları olarak uygun değildir.

---

## 🏁 Sonuç

Doğrulayıcı arayüzü değişebilir davranışı ayırırken, tür parametreleri batch algoritmasının ve indeksleyicinin her çağıranın somut türünü korumasını sağlar. İptal ve yinelenen anahtar durumları, incelenebilir hatalarla açıkça raporlanır. Kalıcı veriye geçmeden önce veritabanında benzersizlik kısıtları ve eşzamanlı yazma testleri ekleyin; yalnızca bellekte yapılan kontrol istekler arasındaki yarışları önleyemez.
