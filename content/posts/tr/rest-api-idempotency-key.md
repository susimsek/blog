---
title: 'REST API’de Idempotency Key: Tekrarlanan İstekleri Güvenle Yönetmek'
publishedDate: '2026-09-16'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Payment benzeri bir POST isteğini kapsamlı key, istek parmak izi, atomik veritabanı transaction’ı ve tekrar döndürülebilir yanıtla güvenli hâle getirin.'
thumbnail: '/images/rest-api-idempotency-key-thumbnail.webp'
topics:
  - id: 'rest-api'
    name: 'REST API'
    color: 'blue'
  - id: 'reliability'
    name: 'Güvenilirlik'
    color: 'green'
---

Sunucu isteği tamamladıktan sonra istemci yanıtı alamayabilir. Payment veya sipariş oluşturma isteğini koruma olmadan yeniden göndermek aynı iş etkisini iki kez oluşturabilir. Bu eğitimde bir POST işlemine idempotency key ekleyip key’i iş sonucu ile aynı veritabanı transaction’ında saklayacağız.

## 🌟 Neler Yapacağız

API, istemcinin ürettiği key’i kabul edecek, kimliği doğrulanmış kullanıcı ve işlem kapsamında saklayacak, doğrulanmış isteğin parmak izini karşılaştıracak ve aynı istek yeniden geldiğinde tamamlanmış yanıtı döndürecek. Farklı bir payload ile key’i tekrar kullanmak, ilgisiz bir sonucu sessizce döndürmek yerine reddedilecek.

## 📋 Gereksinimler

- Kalıcı bir iş kaydı oluşturan REST endpoint’i.
- Transaction ve unique constraint destekleyen ilişkisel veritabanı.
- Key’leri tenant veya kullanıcı kapsamında sınırlandırabilecek kimliği doğrulanmış çağıran bilgisi.

## 🛠️ Adım 1: İstekle Birlikte Kararlı Bir Key Gönderin

Bir kullanıcı işlemi için rastgele bir key üretin ve yalnızca aynı işlemi yeniden denerken kullanın. Örnek, güncel IETF Internet-Draft içindeki Idempotency-Key alanının sözdizimini izler; değer bir Structured Field string’idir.

```bash
curl -i https://api.example.test/v1/payments \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: "c7a9a9b8-2f8b-4ff1-939f-2a9035f67c1d"' \
  -d '{"orderId":"order-482","amount":1250,"currency":"USD"}'
```

İlk kabul edilen istek payment ID içeren 201 Created yanıtı döndürebilir. Yanıt kaybolursa aynı işlemi, key’i ve payload’ı tekrar gönderin. Sunucu ikinci bir payment oluşturmak yerine saklanan sonucu döndürmelidir. Yeni bir payment için yeni key üretin.

## 🛠️ Adım 2: İstek Kimliğini ve Sonucu Saklayın

Key’in her API çağırıcısı genelinde değil, tanımlanmış kapsam içinde benzersiz olması gerekir. Bir tenant’ın başka tenant’ın isteğiyle çakışmaması için kimliği doğrulanmış principal ve işlemi veritabanı anahtarına katın.

```sql filename="idempotency.sql"
CREATE TABLE api_idempotency (
    principal_id UUID NOT NULL,
    operation TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    request_hash BYTEA NOT NULL,
    response_status INTEGER,
    response_body JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (principal_id, operation, idempotency_key)
);
```

Parmak izini boşlukları veya property sırası değişebilen ham JSON baytlarından değil, normalize edilmiş ve doğrulanmış işlem girdisinden hesaplayın. Endpoint sözleşmesini yeniden oynatmak için gereken status ve body gibi yanıt alanlarını saklayın. Kimlik bilgilerini saklamayın ve ham key’leri gereksiz yere loglamayın.

## 🛠️ Adım 3: Key’i Alıp İş Değişikliğini Atomik Uygulayın

Unique constraint aynı kapsamlı key ile eşzamanlı gelen istekleri sıraya koyar. PostgreSQL’in olağan read-committed transaction akışında, commit edilmemiş key ile çakışan insert ilk transaction tamamlanana kadar bekler; retry daha sonra tamamlanmış sonucu okuyabilir.

```mermaid
flowchart TD
  accTitle: Idempotency key istek işleme
  accDescr: İstek kapsamlı bir anahtarı almaya çalışır. Yeni anahtar ödeme oluşturup yanıtı commit eder; mevcut anahtarda hash eşleşirse kayıtlı yanıt döner, eşleşmezse 422 döner.
    A[Kapsamlı key ve payload ile istek] --> B[Key kaydını almayı dene]
    B --> C{Key alındı mı?}
    C -->|Evet| D[Payment oluştur ve yanıtı kaydet]
    D --> E[Transaction commit]
    C -->|Hayır| F[Saklanan istek hash ve yanıtını oku]
    F --> G{Hash eşleşiyor mu?}
    G -->|Evet| H[Saklanan yanıtı döndür]
    G -->|Hayır| I[422 döndür]
```

```sql filename="idempotency.sql"
BEGIN;

INSERT INTO api_idempotency (
    principal_id, operation, idempotency_key, request_hash, expires_at
)
VALUES ($1, 'create-payment', $2, $3, $4)
ON CONFLICT DO NOTHING
RETURNING idempotency_key;

SELECT request_hash, response_status, response_body
FROM api_idempotency
WHERE principal_id = $1
  AND operation = 'create-payment'
  AND idempotency_key = $2
FOR UPDATE;

-- Yeni eklenen key için payment kaydını aynı transaction'da oluşturun.
-- COMMIT öncesinde yanıtı da aynı satıra yazın.
COMMIT;
```

Uygulama `INSERT ... RETURNING` sonucunda satır dönüp dönmediğini kaydetmelidir: bir satır bu transaction'ın key'i aldığını, satır dönmemesi ise çakışma olduğunu gösterir. Sonraki `SELECT` ayrı bir sorgudur; böylece read committed altında diğer transaction'ın yeni commit edilmiş satırını görebilir. Temizlik işlemi SELECT kilidi almadan satırı silerse eksik satırı tamamlanmış sonuç saymayın; transaction'ı geri alıp yeniden deneyin.

Bu transaction satırı eklediyse payment’ı oluşturun ve commit etmeden önce response_status ile response_body alanlarını güncelleyin. Satır zaten varsa istek hash’ini karşılaştırın: eşleşirse saklanan yanıtı döndürün, aynı key farklı payload ile kullanılmışsa 422 Unprocessable Content yanıtı verin. Commit öncesindeki herhangi bir hata key kaydını ve iş yazımını birlikte geri almalıdır. [IETF Idempotency-Key Internet-Draft](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header), key benzersizliği, süre sonu ve hata senaryolarını açıklar; bu belge yayımlanmış bir RFC değil, Internet-Draft’tır.

## 🧪 Adım 4: Retry ve Hata Aralıklarını Doğrulayın

Sözleşmeyi HTTP sınırında test edin ve her senaryodan sonra veritabanını inceleyin. Testin doğru key kapsamını kullanması için aynı principal ve operation ile retry yapın.

- Aynı key ve payload’ı iki kez gönderin. Aynı status ve payment ID’yi, ayrıca yalnızca bir payment satırını bekleyin.
- Key’i farklı tutarla tekrar kullanın. 422 bekleyin ve ikinci payment oluşmadığını doğrulayın.
- Payment insert’inden sonra, idempotency yanıtı güncellenmeden önce veritabanı hatası oluşturun. Transaction iki yazımı da geri almalıdır.
- Commit sonrasında yanıt kaybını taklit edip tekrar gönderin. Saklanan yanıt dönmeli ve yinelenen iş etkisi oluşmamalıdır.

Aynı anda gelen iki istek için ikinci isteğin bekleyip sonucu yeniden mi oynatacağını, yoksa ilk istek sürerken 409 Conflict mi alacağını belirleyin. İşlem harici bir sağlayıcı çağrısı yapıyorsa veritabanı transaction’ı ağ etkisini atomik hâle getiremez; transaction içinde outbox olayı yazın ve gönderirken sağlayıcının idempotency desteğini kullanın.

## 🛠️ Adım 5: Key Süresini ve Temizliği Belgeleyin

Hangi işlemlerin key istediğini, istemcilerin key’i nasıl üretip tekrar kullanacağını, eşzamanlı tekrarların nasıl yanıtlanacağını ve sunucunun sonucu ne kadar saklayacağını yayımlayın. Saklama süresi desteklenen istemci retry aralığından uzun olmalıdır. Süre dolunca aynı key yeni kabul edilebilir; tekrar oluşturmanın hâlâ zararlı olduğu durumlarda ayrı bir iş benzersizlik kuralı tutun.

Temizlik, etkin veya yakın zamanda commit edilmiş kayıtları erkenden silmemelidir. Depolama büyümesini ölçün, süresi dolan satırları sınırlı gruplar hâlinde kaldırın ve expiry politikasını uygulama örnekleri arasında tutarlı uygulayın.

---

## 🏁 Sonuç

Idempotency key retry’ın tanınmasını sağlar; kapsamlı unique constraint ve tek transaction bu tanımayı iş sonucuna bağlar. Üretime geçmeden önce eşzamanlı istekleri ve çökme aralıklarını test edin, key sözleşmesi ile saklama süresini belgeleyin, harici etkiler için outbox ve downstream idempotency kullanın.
