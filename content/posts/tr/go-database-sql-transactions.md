---
title: 'Go’da Veritabanı Erişimi: database/sql, Transaction ve Güvenli Sorgular'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Go’da paylaşılan database/sql bağlantı havuzunu kurun; parametreli sorgu, context zaman aşımı ve birbiriyle tutarlı yazma işlemleri için transaction kullanın.'
thumbnail: '/images/go-database-sql-transactions-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: 'go'
    name: 'Go'
    color: 'brown'
  - id: 'database'
    name: 'Veritabanı'
    color: 'cyan'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Veritabanı kodu yalnızca SQL göndermekten ibaret değildir: bağlantı havuzunu doğru kullanmalı, iptal edilen isteklere yanıt vermeli ve birden çok yazma adımının yarım kalmasını önlemelidir. Bu yazıda, örnek bir ürün siparişi akışı üzerinden Go’nun standart `database/sql` paketiyle bu adımları kuracağız. Paket sürücüden bağımsızdır; dolayısıyla kullanılacak sürücüyü ve SQL yer tutucu biçimini uygulamanızın seçmesi gerekir.

## 🌟 Neler Kuracağız?

Tek bir bağlantı havuzunu başlatacak, parametreleri bağlayarak kayıt okuyacak ve stok azaltma ile sipariş oluşturmayı aynı transaction içinde yürüteceğiz. Context kullanan metotlarla istek iptali ve zaman sınırları veritabanı çağrılarına kadar taşınacak. Go’nun [veritabanı belgeleri](https://go.dev/doc/database), `database/sql` paketinin ilişkisel veritabanı sürücüleriyle ortak arayüz, yönetilen bağlantı havuzu, sorgu ve değişiklik metotları ile transaction desteği sunduğunu açıklar.

## 📋 Gereksinimler

Bir Go modülüne, ilişkisel bir veritabanına erişime ve o veritabanının sürücüsüne ihtiyacınız var. Sürücü bağımlılığını ekleyip uygulamanızda kaydedin; genellikle bunun için sürücü paketi boş import edilir. `database/sql` tek başına veritabanının ağ protokolünü konuşmaz. Aşağıdaki SQL örneklerinde okunabilirlik için `?` kullanılıyor. PostgreSQL sürücüleri çoğunlukla `$1`, `$2` biçimini bekler; yer tutucuları kullandığınız sürücüye göre düzenleyin.

Örneklerde `products(id, name, price_cents, stock)` ve `orders(product_id, quantity)` tablolarının bulunduğunu varsayıyoruz. Şema oluşturma ve değişiklikleri projenizin migration akışında tutun.

## 🛠️ Adım 1: Veritabanı Bağlantı Havuzunu Açma

`*sql.DB` tek bir bağlantı değil, eşzamanlı kullanıma uygun ve yönetilen bir havuzun tanıtıcısıdır. Uygulama başlarken bir kez oluşturup handler ve servislerle paylaşın; süreç kapanırken kapatın. Her istek için yeni bir tanıtıcı açmak havuzlamanın faydasını ortadan kaldırır.

`sql.Open` sürücü adını denetleyip bir tanıtıcı hazırlar, ancak ağa hemen bağlanmayabilir. `PingContext`, başlangıçta bağlantıyı belirli bir süre içinde doğrular. Aşağıdaki havuz sınırları örnektir; veritabanı kapasitesine, uygulama instance sayısına ve ölçülen yüke göre ayarlayın.

```go filename="database.go"
package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

func OpenDB(ctx context.Context, driverName, dsn string) (*sql.DB, error) {
	db, err := sql.Open(driverName, dsn)
	if err != nil {
		return nil, fmt.Errorf("veritabanını aç: %w", err)
	}

	db.SetMaxOpenConns(20)
	db.SetMaxIdleConns(8)
	db.SetConnMaxIdleTime(5 * time.Minute)
	db.SetConnMaxLifetime(30 * time.Minute)

	pingCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := db.PingContext(pingCtx); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("veritabanı bağlantısını doğrula: %w", err)
	}
	return db, nil
}
```

DSN bilgisini dağıtım yapılandırmasından veya bir sır yöneticisinden alın; kimlik bilgisi içeriyorsa günlüklere yazmayın. Süreç kapanırken ortak havuzu bir kez `db.Close()` ile kapatın, her isteğin sonunda kapatmayın. Havuz sınırına ulaşıldığında yeni işler bekler; açık bırakılan satırlar veya uzun transaction’lar diğer istekleri de yavaşlatabilir.

## 🛠️ Adım 2: Bağlı Parametre ve Context ile Veri Okuma

Tek kayıt beklenen sorgularda `QueryRowContext` kullanın. Kullanıcı girdilerini SQL metnine eklemek yerine parametre olarak verin; böylece girdi, sorgu metninden ayrı kalır. Yer tutucular değerleri temsil eder, tablo adını veya sıralama yönünü değil. Değişken kolon ve tablo adlarını yalnızca kontrollü bir izin listesinden seçin.

```go filename="products.go"
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

type Product struct {
	ID         int64
	Name       string
	PriceCents int64
}

func ProductByID(ctx context.Context, db *sql.DB, id int64) (Product, error) {
	var product Product
	err := db.QueryRowContext(ctx,
		`SELECT id, name, price_cents FROM products WHERE id = ?`, id,
	).Scan(&product.ID, &product.Name, &product.PriceCents)
	if errors.Is(err, sql.ErrNoRows) {
		return Product{}, fmt.Errorf("%d numaralı ürün: %w", id, sql.ErrNoRows)
	}
	if err != nil {
		return Product{}, fmt.Errorf("%d numaralı ürün sorgulanamadı: %w", id, err)
	}
	return product, nil
}
```

Birden fazla kayıt okurken `Rows` nesnesini kapatın ve döngü bittikten sonra son hatayı denetleyin. `QueryContext` çağrısının başarılı olması, tüm satırların sorunsuz okunacağı anlamına gelmez.

```go
func ProductsInStock(ctx context.Context, db *sql.DB) ([]Product, error) {
	rows, err := db.QueryContext(ctx,
		`SELECT id, name, price_cents FROM products WHERE stock > ? ORDER BY id`, 0,
	)
	if err != nil {
		return nil, fmt.Errorf("ürünler sorgulanamadı: %w", err)
	}
	defer rows.Close()

	var products []Product
	for rows.Next() {
		var product Product
		if err := rows.Scan(&product.ID, &product.Name, &product.PriceCents); err != nil {
			return nil, fmt.Errorf("ürün satırı okunamadı: %w", err)
		}
		products = append(products, product)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("ürün satırları dolaşılamadı: %w", err)
	}
	return products, nil
}
```

Seçtiğiniz kolonları `Scan` hedefleriyle aynı sırada eşleştirin. Bir kolon `NULL` olabiliyorsa her zaman değer döneceğini varsaymayın; `sql.NullString` gibi nullable türlere veya uygun bir işaretçiye tarayın.

## 🛠️ Adım 3: İlişkili Yazmaları Tek Transaction’da Tutma

Sipariş oluşturma ve stok azaltma tek bir iş değişikliğidir: ikisi birlikte kalıcı olmalı, hata durumunda ikisi de geri alınmalıdır. [Go veritabanı kılavuzunun](https://go.dev/doc/database) açıkladığı gibi transaction, bu sorguları tek bir commit ya da rollback sınırında toplar. Koşullu güncelleme, stok yeterliliğini satır güncellenirken veritabanında denetler. Böylece yarışan isteklerin geçersiz kılabileceği ayrı bir oku-sonra-yaz kontrolüne güvenilmez. Eşzamanlılık garantilerinin ayrıntıları kullanılan veritabanı motoruna bağlıdır.

```go filename="orders.go"
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

var (
	ErrInvalidOrder       = errors.New("geçersiz sipariş")
	ErrProductUnavailable = errors.New("ürün yok veya stok yetersiz")
)

func CreateOrder(ctx context.Context, db *sql.DB, productID int64, quantity int) error {
	if productID <= 0 || quantity <= 0 {
		return ErrInvalidOrder
	}

	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("sipariş transaction'ı başlatılamadı: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	result, err := tx.ExecContext(ctx,
		`UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`,
		quantity, productID, quantity,
	)
	if err != nil {
		return fmt.Errorf("ürün stoğu ayrılamadı: %w", err)
	}

	updated, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("stok güncellemesi doğrulanamadı: %w", err)
	}
	if updated == 0 {
		return ErrProductUnavailable
	}
	if updated != 1 {
		return fmt.Errorf("stok güncellemesi: bir satır bekleniyordu, %d satır değişti", updated)
	}

	if _, err := tx.ExecContext(ctx,
		`INSERT INTO orders (product_id, quantity) VALUES (?, ?)`, productID, quantity,
	); err != nil {
		return fmt.Errorf("sipariş kaydı eklenemedi: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("sipariş transaction'ı tamamlanamadı: %w", err)
	}
	return nil
}
```

Fonksiyondan erken çıkışlarda ertelenen rollback transaction’ı kapatır; başarılı commit sonrasında çağrılması zararsızdır, çünkü transaction zaten bitmiştir. Akıştaki tüm sorguları `tx` üzerinden çalıştırın. Arada `db` kullanmak işlemi başka bir bağlantıda ve transaction dışında yürütebilir. Transaction’ı kısa tutun; veritabanı kilitlerini tutarken ağ isteği veya ilgisiz iş yapmayın. `BeginTx(ctx, nil)` veritabanının varsayılan izolasyon düzeyini kullanır. Daha güçlü bir düzeyi, motorun davranışını ve yeniden deneme gereksinimini incelemeden seçmeyin.

## 🧪 Adım 4: Akışı ve Hata Durumlarını Doğrulama

Üretimde kullanılacak veritabanı motoru ve sürücüyle, yalıtılmış bir test veritabanında ya da şemada sınama yapın. Sahte sürücü uygulama kodunun hata yönetimini doğrulayabilir; ancak SQL sözdizimini, sürücü yer tutucularını, kısıtları veya veritabanı kilitleme davranışını doğrulamaz.

Şu durumları kapsayın:

- Geçerli sipariş tam bir kayıt ekler ve stoğu istenen miktarda azaltır.
- Ürün bulunamadığında veya stok yetmediğinde `ErrProductUnavailable` döner; iki tabloda da kısmi değişiklik kalmaz.
- Sıfır ya da negatif ürün kimliği ve miktarı, sorgu çalışmadan reddedilir.
- Son ürünler için yarışan iki sipariş stok değerini negatife düşürmez; kaybeden çağrı stok olmadığını bildirir.
- Sipariş kaydı eklenemezse stok güncellemesi geri alınır.

Paket testleri için `go test ./...` çalıştırın; ardından entegrasyon testlerini üretim sürücüsü ve veritabanı sürümüyle yürütün. Yalnızca dönen hatayı değil, veritabanındaki son durumu da doğrulayın. Yayına çıkmadan önce şu sık görülen hataları gözden geçirin:

- Değerleri SQL metnine birleştirmek. Değerlerde parametre kullanın; dinamik kolon ve tablo adlarını izin listesine bağlayın.
- `Rows.Close` veya `Rows.Err` çağrılarını atlamak; bu, havuz kapasitesini tüketebilir veya satır okuma hatalarını gizleyebilir.
- Transaction içindeki bir adımda `db` kullanmak ya da transaction’ı yavaş işler boyunca açık tutmak.
- `Commit` hatasını hiçbir şey yazılmadığının kanıtı saymak. Bağlantı koparsa sonuç belirsiz kalabilir; yeniden denenebilen yazmalarda aynı istek yinelendiğinde güvenli sonuç üreten benzersiz bir istek anahtarı kullanın.
- Context zaman aşımını veritabanı tarafındaki sorgu sınırı sanmak. Her çağrıya context geçin, kullandığınız sürücünün iptali nasıl ele aldığını doğrulayın ve gerekiyorsa veritabanı tarafında da sınır koyun.

Resmî [iptal kılavuzu](https://go.dev/doc/database/cancel-operations), zaman aşımı context’i türetip `QueryContext` metoduna aktarmayı gösterir. HTTP handler’ında `r.Context()` değerini servis katmanına iletin; veritabanı için daha kısa bir süre ancak isteğin toplam zaman bütçesiyle uyumluysa belirleyin ve oluşturduğunuz context’in `cancel` fonksiyonunu mutlaka çağırın.

---

## 🏁 Sonuç

Paylaşılan bir `sql.DB`, parametreli sorgular, context kullanan çağrılar ve kısa bir transaction, Go’da ilişkisel veriye erişmek için anlaşılır bir temel sağlar. Üretim sertleştirmesi için sıradaki adım, gerçek veritabanına karşı eşzamanlı sipariş entegrasyon testi çalıştırıp stok fazlası satışın oluşmadığını doğrulamaktır.
