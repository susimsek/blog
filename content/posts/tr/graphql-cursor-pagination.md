---
title: 'GraphQL Cursor Pagination: Büyük Listeleri Verimli Sayfalama'
publishedDate: '2026-09-19'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Kararlı cursor değerleri, keyset SQL, sınırlı sayfa boyutları ve açık hasNextPage sonucu içeren bir GraphQL connection tasarlayın.'
thumbnail: '/images/graphql-cursor-pagination-thumbnail.webp'
topics:
  - id: 'graphql'
    name: 'GraphQL'
    color: 'pink'
---

Offset ile sayfalama kolay başlar; ancak yüksek offset değerlerinde veritabanı çok sayıda satırı tarayıp atabilir. Cursor sayfalama, bilinen bir konumdan sonraki kayıtları ister. Bu eğitimde kararlı veritabanı sıralamasına dayanan ileri yönlü bir GraphQL connection kuracağız.

## 🌟 Neler Yapacağız

API, her biri bir yazı ve opak cursor içeren `edges` ile sonraki isteği anlatan `pageInfo` döndürecek. Veritabanı `created_at` ve benzersiz bir kimliğe göre sıralayacak, sonraki sayfa olup olmadığını anlamak için bir fazla satır alacak ve aynı sıralamayı cursor sınırında kullanacak.

```mermaid
flowchart LR
  accTitle: Cursor ile sayfalama akışı
  accDescr: İstemci first ve after değerlerini resolver'a gönderir. Resolver sıralı sorguda bir fazla satır alır ve istemciye edges ile pageInfo döndürür.
  Client[İstemci] -->|first ve after| Resolver[Resolver]
  Resolver -->|sıralı sorgu, first + 1| Database[(Veritabanı)]
  Database -->|satırlar| Resolver
  Resolver -->|edges ve pageInfo| Client
```

## 📋 Gereksinimler

- Kayıt listesini döndüren GraphQL şeması ve resolver.
- Her yazı için zaman damgası ve benzersiz tanımlayıcı içeren ilişkisel veritabanı.
- GraphQL argümanları, nesne türleri ve parametreli SQL bilgisi.

## 🛠️ Adım 1: Connection Yapısını Tanımlayın

Connection, sayfalama bilgisini istemci kodunda gizli bir uzlaşım olmaktan çıkarıp şemanın parçası yapar. Cursor istemciye string olarak görünür; iç biçimini sunucu belirler.

Edge ve page-info yapısı [Relay Cursor Connections Specification](https://relay.dev/graphql/connections.htm) yaklaşımını izler; GraphQL tek bir sayfalama modelini zorunlu kılmaz.

```graphql filename="schema.graphql"
type Post {
  id: ID!
  title: String!
  createdAt: String!
}

type PostEdge {
  node: Post!
  cursor: String!
}

type PageInfo {
  hasNextPage: Boolean!
  hasPreviousPage: Boolean!
  startCursor: String
  endCursor: String
}

type PostConnection {
  edges: [PostEdge!]!
  pageInfo: PageInfo!
}

type Query {
  posts(first: Int!, after: String): PostConnection!
}
```

`first` sayfa boyutunu, `after` ise önceki sayfanın son cursor değerini taşır. Resolver içinde `first` değerini doğrulayın; örneğin 1 ile 100 arasına izin verin. `hasPreviousPage` değerini aynı filtreler ve sıralama sınırıyla bir varlık sorgusu kullanarak hesaplayın; tahmini bir değer döndürmeyin.

## 🛠️ Adım 2: Tam ve Kararlı Bir Sıralama Seçin

Yalnızca zaman damgasına göre sıralama yeterli değildir; birden fazla yazı aynı değere sahip olabilir. Benzersiz bir eşitlik bozucu ekleyin ve hem indeks hem de cursor karşılaştırmasında iki alanı kullanın.

```sql filename="posts.sql"
CREATE INDEX posts_created_at_id_idx
    ON posts (created_at DESC, id DESC);
```

Bu eğitimde iki sütun da null değildir ve `id` benzersizdir. Böylece (`created_at`, `id`) her satıra kararlı bir konum verir. İstemci sayfalar arasında gezinirken seçilen sıralama alanı değişebiliyorsa kayıtlar sayfa sınırlarının ötesine taşınabilir; değişmez bir sıralama anahtarı kullanın veya bu davranışı belgeleyin.

## 🛠️ Adım 3: Cursor’ı Kodlayıp Doğrulayın

Cursor, sıralama değerlerini ve biçim sürümünü içeren base64url kodlu bir JSON nesnesi olabilir. Base64url değeri taşımayı kolaylaştırır; gizli veya kurcalamaya karşı korumalı yapmaz. Bu nedenle her istekte decode edip doğrulayın.

```json filename="cursor.json"
{
  "v": 1,
  "createdAt": "2026-12-06T10:00:00.123456Z",
  "id": "6b02cf56-0c99-4d80-9d73-ec13af2e4a25"
}
```

:::warning
Zaman damgasını veritabanının döndürdüğü hassasiyetle koruyun. Hatalı cursor’ı, desteklenmeyen sürümü ve beklenen türlerle eşleşmeyen kimlik veya zaman damgalarını reddedin. Her sayfada kullanıcının filtrelerini ve yetki kurallarını yeniden uygulayın; cursor sahibi olmak bir kayda erişim yetkisi vermemelidir.
:::

## 🛠️ Adım 4: Bir Fazla Satır Getirin

İlk sayfada cursor sınırı yoktur. Sonraki sayfalarda azalan sıradaki cursor’dan daha eski kayıtları seçin. Her iki durumda da `first + 1` satır isteyin; böylece ayrı bir count sorgusu olmadan başka sayfa olup olmadığını anlarsınız.

```sql filename="posts.sql" {10-11}
-- İlk sayfa
SELECT id, title, created_at
FROM posts
ORDER BY created_at DESC, id DESC
LIMIT $1;

-- Sonraki sayfa
SELECT id, title, created_at
FROM posts
WHERE (created_at, id) < ($1, $2)
ORDER BY created_at DESC, id DESC
LIMIT $3;
```

Doğrulanmış değerleri SQL parametreleri olarak geçin: sonraki sayfa sorgusunda `$1` cursor zaman damgası, `$2` kimlik, `$3` ise sınırlandırılmış limit değeridir. Cursor verisini SQL metnine birleştirmeyin. İleri yönlü istekte `hasPreviousPage` değerini hesaplamak için aynı yetki ve filtre koşullarıyla azalan sonuç sıralamasındaki cursor konumunda veya öncesinde eşleşen satır bulunup bulunmadığını kontrol edin.

## 🧪 Adım 5: Sayfayı Oluşturup Sonrakini İsteyin

Veritabanı `first` değerinden fazla satır döndürürse fazladan satırı çıkarın ve `hasNextPage` değerini true yapın. Her edge cursor’ını satırın tam sıralama değerlerinden oluşturun; son edge’in cursor’ı `endCursor` olur, boş sayfada null döner.

```graphql filename="posts.graphql"
query NextPostsPage($cursor: String!) {
  posts(first: 2, after: $cursor) {
    edges {
      cursor
      node {
        id
        title
        createdAt
      }
    }
    pageInfo {
      hasNextPage
      hasPreviousPage
      startCursor
      endCursor
    }
  }
}
```

`$cursor` değişkenine önceki yanıtın `endCursor` değerini verin. Bu sorguda en fazla iki edge bekleyin; `hasNextPage: true` yalnızca fazladan satır bulunduğunda dönmelidir. Sonuç yoksa boş `edges` listesi ve null başlangıç/bitiş cursor’ları döndürün. Ürün gerektirmedikçe her sayfada `totalCount` hesaplamayın; tüm kayıtları saymak sayfayı getirmekten daha maliyetli olabilir.

## 🛠️ Adım 6: Sınır Durumlarını Test Edin

Zaman damgaları aynı olan kayıtlarla resolver’ı test edin; yalnızca zamana dayalı cursor bu durumda satır atlayabilir veya tekrarlayabilir. Boş listeyi, son eksik sayfayı, silinmiş cursor satırını, hatalı cursor girdisini ve en büyük sayfa boyutunu da sınayın.

Değişmeyen bir veri kümesinde tüm sayfalardaki yazıları birleştirip aynı sıralamayı kullanan tek sorguyla karşılaştırın. Her kimlik yalnızca bir kez ve doğru sırada görünmelidir. Ardından istekler arasında eşzamanlı eklemeler yapın; yeni yazıların mevcut dolaşımda mı yoksa istemci yeni bir dolaşım başlattığında mı görüneceğini belirleyin.

---

## 🏁 Sonuç

Güvenilir bir cursor connection, cursor’da, SQL koşulunda ve indekste aynı kararlı sıralamayı kullanır; sonraki sayfa olup olmadığını anlamak için de bir fazla satır getirir. Üretime geçmeden önce yetki ve filtre sınırı testleri ekleyin, gerçekçi veride sorgu planını ölçün ve ilerideki sıralama değişikliklerini kontrollü yönetmek için cursor biçimini sürümleyin.
