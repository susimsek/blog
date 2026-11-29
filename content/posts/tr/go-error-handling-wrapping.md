---
title: 'Go’da Hata Yönetimi: Sarma, Sentinel Hatalar ve errors.Is/As'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Hatalara bağlam eklerken kararlı hata kategorilerini ve yapılandırılmış ayrıntıları errors.Is ile errors.As üzerinden kullanılabilir tutun.'
thumbnail: '/images/go-error-handling-wrapping-thumbnail.webp'
readingTime: '4 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'error-handling'
    name: 'Hata Yönetimi'
    color: 'yellow'
  - id: 'clean-coding'
    name: 'Temiz Kodlama'
    color: 'orange'
---

Bir hata mesajı geliştiriciye bağlam sağlar; ancak çağıran kodun da ne yapacağına güvenilir biçimde karar vermesi gerekir. Bu yazıda küçük bir ürün arama API’si kuracak, hatanın kimliğini koruyarak nasıl bağlam ekleyeceğimizi görecek ve sözleşmeyi testlerle doğrulayacağız.

## 🌟 Hata Zincirleri Neden Önemlidir?

Bir hata çoğu zaman birkaç katmandan geçer: repository arama başarısızlığını bildirir, servis ürün kimliğini ekler, HTTP handler ise sonucu uygun yanıta dönüştürür. Her katman hatayı yeni bir metin olarak üretirse ilk neden kaybolur; çağıran kod da hata mesajını çözümlemeye çalışmak zorunda kalır. Go’da hata sarma, katmanların bağlam eklerken asıl hatayı incelemeye açık tutmasını sağlar.

Buradaki iki ayrı ihtiyaç **sınıflandırma** ve **ayrıntıdır**. `ErrNotFound` gibi bir sentinel hata, çağıranların karar verebileceği kararlı bir kategori sunar. `ValidationError` gibi özel bir hata türü ise hangi alanın geçersiz olduğunu taşır. İlk durumda `errors.Is`, ikincisinde `errors.As` kullanılır. Sarma ve inceleme API’leri Go 1.13 ile eklendi; tasarımın gerekçesi [Go 1.13 hata yönetimi yazısında](https://go.dev/blog/go1.13-errors) açıklanıyor.

## 📋 Gereksinimler

- Modüller etkin bir Go kurulumu ve terminal.
- Paket, fonksiyon, arayüz ve `error` döndüren fonksiyonlar hakkında temel bilgi.
- Örnek için yeni bir dizin. Kod yalnızca standart kütüphaneyi kullanır; ek bağımlılık gerekmez.

## 🛠️ Adım 1: Kararlı Hata Kategorilerini Tanımlayın

Bir modül başlatıp kök dizinde `catalog.go` dosyasını oluşturun:

```bash
mkdir error-handling-demo
cd error-handling-demo
go mod init example.com/error-handling-demo
```

Çağıranların işlem yapabileceği durumlar için sentinel hatalar tanımlayın. Anlamlarını kararlı tutun; dışarıya açık değişkene bağımlı olun, ekrana basılan hata metnine değil.

```go filename="catalog.go"
package catalog

import (
	"context"
	"errors"
	"fmt"
)

var (
	ErrNotFound = errors.New("item not found")
	ErrInvalidID = errors.New("invalid item ID")
)

type Item struct {
	ID   string
	Name string
}

type Repository interface {
	FindByID(context.Context, string) (Item, error)
}

type ValidationError struct {
	Field  string
	Reason string
}

func (e *ValidationError) Error() string {
	return fmt.Sprintf("invalid %s: %s", e.Field, e.Reason)
}

func (e *ValidationError) Unwrap() error {
	return ErrInvalidID
}
```

`ErrNotFound`, repository uygulamalarının döndürebileceği ve çağıranların tanıyabileceği bir kategoridir. `ValidationError` daha fazla ayrıntı taşır; `Unwrap` metodu da bu hatayı genel `ErrInvalidID` kategorisine bağlar. Hata metni insanlar ve loglar içindir; program akışını bu metinle yönetmeyeceğiz.

## 🛠️ Adım 2: Katman Sınırında Bağlam Ekleyin

Arama fonksiyonunu `catalog.go` dosyasına ekleyin. Girdiyi doğrular, depolama işini arayüze bırakır ve repository hatalarına işlem bağlamı ekler:

```go filename="catalog.go"
func GetItem(ctx context.Context, repo Repository, id string) (Item, error) {
	if id == "" {
		return Item{}, &ValidationError{
			Field:  "id",
			Reason: "must not be empty",
		}
	}

	item, err := repo.FindByID(ctx, id)
	if err != nil {
		return Item{}, fmt.Errorf("get item %q: %w", id, err)
	}

	return item, nil
}
```

`%w`, dönen hatayı `err` ile sarar. Böylece mesajda işlem ve kimlik görünürken asıl hata da incelenebilir kalır. Her katman hatanın nerede oluştuğunu anlamaya yarayacak bağlamı eklemeli, aynı metni tekrarlamamalıdır. Hata sarmalama aynı zamanda API kararıdır: çağıranların alttaki hataya bağımlı olmasına izin vermek istiyorsanız `%w` kullanın. Depolama katmanına özgü hatayı dışarıya açmamanız gerekiyorsa, zincirde yayımlamak yerine bu sınırda bir alan hatasına dönüştürün.

Çağıranların nedeni incelemesi gerekiyorsa `%w` yerine `%v` kullanmayın. `%v` metni biçimlendirir ama hata ilişkisini korumaz. Öte yandan, yalnızca aynı mesajı yinelemek için de hata sarmalamayın.

## 🛠️ Adım 3: Kategorileri ve Yapılandırılmış Ayrıntıları İnceleyin

Çağıran kodda kararlı sentinel hataya `errors.Is` ile bakın, türü belirlenmiş ayrıntıları ise `errors.As` ile alın. Başka bir paketten kullanırken modül yolunu `catalog` adıyla içe aktarın (örneğin `import catalog "example.com/error-handling-demo"`); aşağıdaki örnekte `ctx`, `repo` ve `id` önceden tanımlıdır:

```go
item, err := catalog.GetItem(ctx, repo, id)
if err != nil {
	switch {
	case errors.Is(err, catalog.ErrNotFound):
		// Uygulamanın bulunamadı yanıtını döndürün.
	case errors.Is(err, catalog.ErrInvalidID):
		// İstemci doğrulama hatası yanıtını döndürün.
	default:
		// Hatanın tamamını loglayıp genel bir sunucu yanıtı döndürün.
	}
	return
}

_ = item
```

Doğrulama yanıtında hatalı alanı belirtmek için `errors.As` kullanabilirsiniz:

```go
var validationErr *catalog.ValidationError
if errors.As(err, &validationErr) {
	log.Printf("invalid %s: %s", validationErr.Field, validationErr.Reason)
}
```

İki fonksiyon da hata zincirini inceler; dolayısıyla `GetItem` bağlam ekledikten sonra da kontroller çalışır. `errors.Is`, hedef hatayı zincirde arar (`Unwrap` ile ulaşılan sentinel dâhil). `errors.As` ise istenen türe atanabilen ilk hatayı bulup hedef değişkene yazar. Zincir ve hedef kuralları için [standart `errors` paketinin belgelerine](https://pkg.go.dev/errors) bakabilirsiniz.

Sarılmış olabilecek hatalarda `err == ErrNotFound` kullanmayın; doğrudan eşitlik yalnızca dönen değerin kendisini karşılaştırır. `err.Error()` metnini eşleştirmekten de kaçının; hata sözleşmesi değişmeden metin değişebilir. Az sayıda kararlı kategori için sentinel, çağıranın yapılandırılmış alanlara ihtiyaç duyduğu durumlarda özel hata türü tercih edin. Sentinel her olası hata için kullanılmamalıdır; çağıranın kurtarma adımı bulunmayan beklenmedik durumlarda bağlam eklenmiş sıradan hatalar yeterlidir. İç uygulama ayrıntılarının yanlışlıkla uyumluluk taahhüdüne dönüşmemesi için dışarı açtığınız hata yüzeyini dar tutun.

## 🛠️ Adım 4: Hata Sözleşmesini Test Edin

`catalog_test.go` dosyasını oluşturun. Sahte repository iç içe sarılmış bir bulunamadı hatası döndürür; böylece hem repository hem servis bağlamının zincirde kaldığı sınanır. İkinci test ise doğrulama hatasının türünü ve daha genel kategorisini kontrol eder.

```go filename="catalog_test.go"
package catalog

import (
	"context"
	"errors"
	"fmt"
	"testing"
)

type fakeRepository struct {
	item Item
	err  error
}

func (r fakeRepository) FindByID(context.Context, string) (Item, error) {
	return r.item, r.err
}

func TestGetItemPreservesNotFound(t *testing.T) {
	repoErr := fmt.Errorf("query items: %w", ErrNotFound)
	_, err := GetItem(context.Background(), fakeRepository{err: repoErr}, "42")
	if !errors.Is(err, ErrNotFound) {
		t.Fatalf("errors.Is(%v, ErrNotFound) = false", err)
	}
}

func TestGetItemReturnsItem(t *testing.T) {
	want := Item{ID: "42", Name: "Notebook"}
	got, err := GetItem(context.Background(), fakeRepository{item: want}, want.ID)
	if err != nil {
		t.Fatalf("GetItem() error = %v", err)
	}
	if got != want {
		t.Fatalf("GetItem() = %+v, want %+v", got, want)
	}
}

func TestGetItemReturnsTypedValidationError(t *testing.T) {
	_, err := GetItem(context.Background(), fakeRepository{}, "")

	var validationErr *ValidationError
	if !errors.As(err, &validationErr) {
		t.Fatalf("errors.As(%v, *ValidationError) = false", err)
	}
	if validationErr.Field != "id" {
		t.Fatalf("Field = %q, want %q", validationErr.Field, "id")
	}
	if !errors.Is(err, ErrInvalidID) {
		t.Fatalf("errors.Is(%v, ErrInvalidID) = false", err)
	}
}
```

Dosyaları biçimlendirip paket kontrollerini çalıştırın:

```bash
gofmt -w catalog.go catalog_test.go
go test ./...
go vet ./...
```

Testlerin başarılı olması beklenir. `ErrNotFound` kontrolü başarısızsa bir katman nedeni atmış veya `%w` yerine `%v` kullanmış olabilir. Tür kontrolü başarısızsa hatanın `*ValidationError` olduğuna ve `errors.As` hedefinin bu türden bir değişkene işaret ettiğine bakın. Uygulamada, çağıranların ihtiyaç duyduğu durumlarda context iptalini ve diğer hata türlerini koruyun; her hatayı genel bir sentinel’e dönüştürmeyin.

---

## 🏁 Sonuç

Kararlı ve işlem yapılabilir kategoriler için sentinel, yapılandırılmış ayrıntılar için özel hata türü kullanın; `%w` ile sarmalamayı da alttaki hatayı sözleşmenin parçası kılmak istediğinizde tercih edin. Testler, birden fazla katmandan geçerken hem kategorinin hem ayrıntıların korunduğunu gösteriyor. Üretime almadan önce veritabanı veya altyapı hatalarının istemeden dışarı açılmadığını denetleyin ve bunları amaçlanan alan sözleşmesine dönüştürün.
