---
title: 'Go’da Slice, Map ve Struct’lar'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Go dizileri, slice ve map türlerinin farklarını öğrenin; ardından struct kullanarak map başlatma ve kararlı çıktı içeren küçük bir rehber hazırlayın.'
thumbnail: '/images/go-slices-maps-structs-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Diziler, slice’lar, map’ler ve struct’lar Go’daki pek çok günlük programı modellemek için yeterlidir. Bu yazıda aralarındaki davranış farklarını inceleyip çıktısı ve testleri kararlı olan küçük bir rehber uygulaması geliştireceğiz.

## 🌟 Doğru Go veri yapısını seçin

Dizinin uzunluğu sabittir ve türünün bir parçasıdır. Slice, bir dizinin esnek bir görünümüdür; map değerleri anahtarla saklar. Struct ise ilişkili alanları adlandırılmış tek bir değer altında toplar. Bu farkları bilmek, slice’ların belleği paylaşmasından ve başlatılmamış map’e yazmaktan kaynaklanan hataları önler.

Örnekte e-posta adresine göre anahtarlanan bir rehber oluşturacağız, girdileri normalize edeceğiz, yinelenen adresleri reddedeceğiz ve kişileri kararlı bir sırayla döndüreceğiz. Kod yalnızca Go standart kütüphanesini kullanır.

## 📋 Gereksinimler

- Terminalde `go` komutuyla erişilebilen Go 1.20 veya üzeri bir araç zinciri.
- Proje dizini oluşturup Go komutlarını çalıştırabileceğiniz bir terminal.
- Değişkenler, fonksiyonlar ve `if` ifadeleri hakkında temel bilgi. Üçüncü taraf paket gerekmiyor.

Dizi, slice, map ve struct türleri için [Go dil belirtimi](https://go.dev/ref/spec) temel başvuru kaynağıdır. Slice’ın temel dizinin bir bölümünü nasıl gösterdiğini anlamak için [Go slice’larına giriş](https://go.dev/blog/slices-intro) yazısı da yararlıdır.

## 🛠️ Adım 1: Modül oluşturun, dizi ile slice’ı karşılaştırın

Bir proje dizini oluşturup Go modülünü başlatın. Aşağıdaki modül yolu bu eğitim için yereldir; projeyi yayımlayacaksanız kendi depo yolunuzla değiştirin.

```bash
mkdir go-slices-maps
cd go-slices-maps
go mod init example.com/go-slices-maps
```

Beklenen sonuç: Go bir `go.mod` dosyası oluşturur ve `creating new go.mod: module example.com/go-slices-maps` mesajını verir.

Dizi tanımında uzunluk yer alır; bu yüzden `[3]string` ve `[4]string` farklı türlerdir. Slice’ın uzunluğu ve kapasitesi vardır, sıfır değeri ise `nil`’dir. Nil slice’ı önceden başlatmadan `append` ile büyütebilirsiniz:

```go
var tasks []string
tasks = append(tasks, "write", "review")
fmt.Println(len(tasks)) // 2
```

`len`, slice üzerinden erişilebilen eleman sayısını verir. `cap`, alttaki dizide slice’ın ilk elemanından itibaren kaç elemanlık alan olduğunu gösterir. `make([]int, 2, 4)` ile oluşturulan slice’ın başlangıç uzunluğu 2, kapasitesi 4’tür; mevcut iki eleman tamsayı türünün sıfır değerini taşır. Ayrıntılar için belirtimdeki [dizi türleri](https://go.dev/ref/spec#Array_types) ve [slice türleri](https://go.dev/ref/spec#Slice_types) bölümlerine bakın.

## 🛠️ Adım 2: `append`, `copy` ve slice kapasitesini bilinçli kullanın

`append` yeni bir slice döndürür; bu nedenle sonucu tekrar bir değişkene atayın. Yeterli kapasite varsa `append` mevcut diziyi kullanabilir; kapasite yetmezse Go daha büyük yeni bir temel dizi ayırır. Kodunuzu belirli bir büyüme oranına değil, dönen slice’a dayandırın.

Slice oluşturmak elemanları kopyalamaz. Daha kısa bir slice, özgün dizinin ilerideki elemanlarına erişebilecek kapasiteyi koruyabilir. Tam programda `firstTwo` üzerinden değiştirilen elemanın `colors` içinde de değiştiğini göreceksiniz. Slice’ın kalan kapasitesine ekleme yapıldığında, özgün dizi de bu değişikliği görür. Bu davranış [slice ifadeleri](https://go.dev/ref/spec#Slice_expressions) ve [`append` ile `copy`](https://go.dev/ref/spec#Appending_and_copying_slices) kurallarında tanımlanır.

Bağımsız bir slice gerektiğinde `copy` kullanın:

```go
independent := make([]string, len(colors))
copy(independent, colors)
independent[0] = "navy" // colors[0] değişmez
```

Hedef slice’ı kopyalamak istediğiniz uzunlukta oluşturun. `copy`, kopyalanan eleman sayısını döndürür; bu sayı kaynak ve hedef uzunluklarından küçük olanıdır. Elemanların içindeki başka map, slice veya pointer’ları derin kopyalamaz.

## 🛠️ Adım 3: Struct ve map ile kişileri modelleyin

Rehber, ad ve e-postayı bir arada tutmak için `Contact` struct’ını kullanır. `ContactBook` struct’ı da normalize edilmiş e-posta adreslerini kişilere eşleyen bir map tutar. Map’in sıfır değeri `nil`’dir. Nil map’ten okumak güvenlidir; ancak ona eleman atamak panic üretir. Virgüllü `ok` kullanımıyla yapılan arama, anahtar yoksa eleman türünün sıfır değerini ve `false` sonucunu verir.

Bu dosyayı `contacts.go` adıyla ekleyin. `Add`, map’i ilk kullanımda başlatır; böylece sıfır değerindeki bir `ContactBook` bile kişi kabul edebilir. Bu örnekte e-posta anahtarları büyük-küçük harfe duyarsızdır; ekranda göstermek için baştaki ve sondaki boşlukları temizlenmiş özgün e-posta değeri korunur.

```go filename="contacts.go"
package main

import (
	"errors"
	"fmt"
	"sort"
	"strings"
)

var (
	ErrInvalidContact = errors.New("contact name and email are required")
	ErrDuplicateEmail = errors.New("contact email already exists")
)

type Contact struct {
	Name  string
	Email string
}

type ContactBook struct {
	byEmail map[string]Contact
}

func NewContactBook() ContactBook {
	return ContactBook{byEmail: make(map[string]Contact)}
}

func (book *ContactBook) Add(contact Contact) error {
	contact.Name = strings.TrimSpace(contact.Name)
	contact.Email = strings.TrimSpace(contact.Email)
	if contact.Name == "" || contact.Email == "" {
		return ErrInvalidContact
	}

	if book.byEmail == nil {
		book.byEmail = make(map[string]Contact)
	}

	key := strings.ToLower(contact.Email)
	if _, exists := book.byEmail[key]; exists {
		return fmt.Errorf("%w: %s", ErrDuplicateEmail, contact.Email)
	}
	book.byEmail[key] = contact
	return nil
}

func (book ContactBook) Find(email string) (Contact, bool) {
	key := strings.ToLower(strings.TrimSpace(email))
	contact, exists := book.byEmail[key]
	return contact, exists
}

func (book ContactBook) All() []Contact {
	contacts := make([]Contact, 0, len(book.byEmail))
	for _, contact := range book.byEmail {
		contacts = append(contacts, contact)
	}

	sort.Slice(contacts, func(i, j int) bool {
		if contacts[i].Name == contacts[j].Name {
			return contacts[i].Email < contacts[j].Email
		}
		return contacts[i].Name < contacts[j].Name
	})
	return contacts
}
```

Map üzerinde dolaşma sırası belirtilmemiştir. Bu yüzden `All`, sonucu döndürmeden önce sıralar. Böylece map’i sıralıymış gibi göstermeden ekranı ve testleri kararlı tutarız. Dil kuralları için [map türleri](https://go.dev/ref/spec#Map_types) ve [struct türleri](https://go.dev/ref/spec#Struct_types) bölümlerine bakabilirsiniz.

## ▶️ Adım 4: Rehberi ve veri yapısı örneklerini çalıştırın

Aşağıdaki kodu `main.go` adıyla kaydedin. Örnek; dizi, nil slice, slice kapasitesi ve paylaşımı, kopyalanmış slice, kararlı map çıktısı ve rehber uygulamasını bir araya getirir. Map üzerinde dolaşmak sıralı sonuç garantilemediği için yazdırmadan önce anahtarları sıralıyoruz.

```go filename="main.go"
package main

import (
	"fmt"
	"sort"
)

func main() {
	weekdays := [3]string{"Mon", "Tue", "Wed"}
	fmt.Printf("Array: %v\n", weekdays)

	var tasks []string
	fmt.Printf("Nil slice: len=%d cap=%d\n", len(tasks), cap(tasks))
	tasks = append(tasks, "write", "review")
	fmt.Printf("Slice after append: %v len=%d\n", tasks, len(tasks))

	numbers := make([]int, 2, 4)
	numbers = append(numbers, 99)
	fmt.Printf("make slice: %v len=%d cap=%d\n", numbers, len(numbers), cap(numbers))

	colors := []string{"red", "green", "blue"}
	firstTwo := colors[:2]
	firstTwo[1] = "lime"
	fmt.Printf("Shared slice: base=%v view=%v len=%d cap=%d\n",
		colors, firstTwo, len(firstTwo), cap(firstTwo))

	extended := append(firstTwo, "gold")
	fmt.Printf("Append with remaining capacity: base=%v extended=%v\n", colors, extended)

	independent := make([]string, len(colors))
	copied := copy(independent, colors)
	independent[0] = "navy"
	fmt.Printf("Copied slice: original=%v copy=%v count=%d\n", colors, independent, copied)

	var nilCounts map[string]int
	fmt.Printf("Nil map lookup: %d\n", nilCounts["Go"])

	languageCounts := map[string]int{"Go": 2, "Kotlin": 1}
	languages := make([]string, 0, len(languageCounts))
	for language := range languageCounts {
		languages = append(languages, language)
	}
	sort.Strings(languages)
	for _, language := range languages {
		fmt.Printf("Map entry: %s=%d\n", language, languageCounts[language])
	}

	book := NewContactBook()
	for _, contact := range []Contact{
		{Name: "Grace Hopper", Email: "grace@example.com"},
		{Name: "Ada Lovelace", Email: "ada@example.com"},
	} {
		if err := book.Add(contact); err != nil {
			fmt.Printf("add contact: %v\n", err)
			return
		}
	}

	fmt.Println("Contacts:")
	for _, contact := range book.All() {
		fmt.Printf("- %s <%s>\n", contact.Name, contact.Email)
	}
}
```

Modül dizininde çalıştırın:

```bash
go run .
```

Beklenen çıktı:

```text
Array: [Mon Tue Wed]
Nil slice: len=0 cap=0
Slice after append: [write review] len=2
make slice: [0 0 99] len=3 cap=4
Shared slice: base=[red lime blue] view=[red lime] len=2 cap=3
Append with remaining capacity: base=[red lime gold] extended=[red lime gold]
Copied slice: original=[red lime gold] copy=[navy lime gold] count=3
Nil map lookup: 0
Map entry: Go=2
Map entry: Kotlin=1
Contacts:
- Ada Lovelace <ada@example.com>
- Grace Hopper <grace@example.com>
```

`gold` değeri `colors` içinde görünür; çünkü `firstTwo` için bir elemanlık kapasite kalmıştır. Kopyalanan slice ise bağımsız değişir. Nil map’ten okuma `0` döndürür; ancak `nilCounts["Go"] = 1` panic üretir. Değer saklamadan önce map’i `make` veya map literal ile başlatın.

## 🧪 Adım 5: Başlatma, arama, yinelenen kayıt ve sıralamayı test edin

Bu testler kolayca gözden kaçan davranışları korur: sıfır değerindeki rehber map’ini başlatır, e-posta araması harf duyarsızdır, yinelenen adresler reddedilir ve kişiler kararlı sırada döner. Testleri `contacts_test.go` dosyasına kaydedin.

```go filename="contacts_test.go"
package main

import (
	"errors"
	"reflect"
	"testing"
)

func TestContactBookAddInitializesZeroValue(t *testing.T) {
	var book ContactBook
	if err := book.Add(Contact{Name: " Ada Lovelace ", Email: " Ada@Example.com "}); err != nil {
		t.Fatalf("Add() error = %v", err)
	}

	got, exists := book.Find("ada@example.com")
	if !exists {
		t.Fatal("Find() did not find the added contact")
	}
	want := Contact{Name: "Ada Lovelace", Email: "Ada@Example.com"}
	if got != want {
		t.Fatalf("Find() = %#v, want %#v", got, want)
	}
}

func TestContactBookRejectsDuplicateEmailIgnoringCase(t *testing.T) {
	book := NewContactBook()
	if err := book.Add(Contact{Name: "Ada", Email: "ada@example.com"}); err != nil {
		t.Fatalf("first Add() error = %v", err)
	}

	err := book.Add(Contact{Name: "Another Ada", Email: "ADA@example.com"})
	if !errors.Is(err, ErrDuplicateEmail) {
		t.Fatalf("second Add() error = %v, want ErrDuplicateEmail", err)
	}
}

func TestContactBookRejectsIncompleteContact(t *testing.T) {
	book := NewContactBook()
	err := book.Add(Contact{Name: "No email"})
	if !errors.Is(err, ErrInvalidContact) {
		t.Fatalf("Add() error = %v, want ErrInvalidContact", err)
	}
}

func TestContactBookAllSortsByName(t *testing.T) {
	book := NewContactBook()
	for _, contact := range []Contact{
		{Name: "Grace Hopper", Email: "grace@example.com"},
		{Name: "Ada Lovelace", Email: "ada@example.com"},
	} {
		if err := book.Add(contact); err != nil {
			t.Fatalf("Add() error = %v", err)
		}
	}

	want := []Contact{
		{Name: "Ada Lovelace", Email: "ada@example.com"},
		{Name: "Grace Hopper", Email: "grace@example.com"},
	}
	if got := book.All(); !reflect.DeepEqual(got, want) {
		t.Fatalf("All() = %#v, want %#v", got, want)
	}
}
```

Testleri çalıştırıp üç Go dosyasını biçimlendirin:

```bash
go test ./...
gofmt -w main.go contacts.go contacts_test.go
```

Beklenen sonuç: `go test ./...`, `ok example.com/go-slices-maps` çıktısını verir ve dört testin tamamı geçer. Biçimlendirme başarılıysa `gofmt` terminale çıktı yazmaz. Biçimlendirmeden sonra testleri yeniden çalıştırın; sonuç yine `ok` olmalıdır.

---

## 🏁 Sonuç

Dizilerin uzunluğu sabittir; slice’lar dizilerin esnek görünümlerini sağlar, map’ler anahtarlarla değerleri ilişkilendirir, struct’lar ise ilişkili alanları bir arada tutar. Rehber örneği bu araçları kullanırken map başlatmayı, yinelenen kayıtları ve çıktı sırasını açık hale getirir. Bu tasarımı kalıcı kişi kayıtlarında kullanmadan önce uygulamanıza uygun girdi doğrulamasını ekleyin ve e-posta benzersizliğini veritabanında da zorunlu kılın; bellek içi map yalnızca tek bir süreci korur.
