---
title: 'Java Collections Rehberi: List, Set ve Map ile Envanter Oluşturma'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Küçük bir Java envanteri kurarken sıralı List, benzersiz değerler için Set ve anahtarla erişim sağlayan Map yapılarını nerede kullanacağınızı öğrenin.'
thumbnail: '/images/java-collections-inventory-list-set-map-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Hangi collection türünü seçeceğinize, programın hangi soruları yanıtlaması gerektiğinden başlayarak karar verebilirsiniz. Bu yazıda küçük bir envanter oluşturup `List`, `Set` ve `Map` yapılarını üç ayrı görev için kullanacağız.

## 🌟 Ne Oluşturacağız?

Program stok öğelerini alacak, yinelenen stok kodlarını (SKU) reddedecek, ardından envanter ve kategorileri gösterecek. Liste giriş sırasını koruyacak, küme kategori adlarını benzersiz tutacak, harita ise bir öğeye SKU üzerinden erişmemizi sağlayacak.

Bu türler birbirinin yerine geçmez. Erişim biçimine göre seçim yapmak, kodun amacını açık tutar ve fazladan arama ya da yinelenen değerleri ayıklama kodunu önler.

## 📋 Gereksinimler

- Bu örnekte record kullanıldığı için JDK 17 veya üzeri.
- Bir terminal ve değişkenler, döngüler, metotlar hakkında temel bilgi.

## 🛠️ Adım 1: Envanter Programını Oluşturma

Bu programın tamamını `InventoryDemo.java` adıyla kaydedin. `List.of` girdiyi belirli bir sırada sağlar; `LinkedHashMap` ve `LinkedHashSet` ise anahtar ve benzersizlik kurallarını uygularken ilk görülme sırasını korur.

```java filename="InventoryDemo.java"
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

record Item(String sku, String name, String category, int quantity) {}

public class InventoryDemo {
    public static void main(String[] args) {
        List<Item> received = List.of(
            new Item("KB-1", "Keyboard", "peripheral", 8),
            new Item("CB-2", "Cable", "accessory", 20),
            new Item("MS-3", "Mouse", "peripheral", 4),
            new Item("KB-1", "Duplicate keyboard", "peripheral", 2)
        );

        Map<String, Item> bySku = new LinkedHashMap<>();
        Set<String> categories = new LinkedHashSet<>();
        List<String> rejectedSkus = new ArrayList<>();

        for (Item item : received) {
            if (item.sku().isBlank() || item.quantity() < 0) {
                rejectedSkus.add(item.sku());
                continue;
            }

            Item previous = bySku.putIfAbsent(item.sku(), item);
            if (previous != null) {
                rejectedSkus.add(item.sku());
            } else {
                categories.add(item.category());
            }
        }

        System.out.println("Items: " + bySku.size());
        System.out.println("Lookup KB-1: " + bySku.get("KB-1"));
        System.out.println("Categories: " + categories);
        System.out.println("Rejected SKUs: " + rejectedSkus);
    }
}
```

`Item` kısa bir veri taşıyıcısı olan record’dur. Asıl işi collection’lar yapar: `received` her giriş satırını korur, `bySku` anahtarla erişim sağlar ve mevcut SKU’nun üzerine yazmaz, `categories` ise her kategoriyi bir kez saklar.

## ▶️ Adım 2: Derleme ve Çalıştırma

`InventoryDemo.java` dosyasının bulunduğu dizinde bu komutları çalıştırın. Derleyici class dosyalarını üretir ve program kabul edilen envanterin özetini yazdırır.

```bash
javac InventoryDemo.java
java InventoryDemo
```

Beklenen çıktı:

```text
Items: 3
Lookup KB-1: Item[sku=KB-1, name=Keyboard, category=peripheral, quantity=8]
Categories: [peripheral, accessory]
Rejected SKUs: [KB-1]
```

`putIfAbsent`, ilk `KB-1` öğesini haritada bırakır. İkinci satır reddedilenlere eklenir; kabul edilmiş iki öğe `peripheral` kategorisinde olsa da kümede bu kategori bir kez bulunur.

## 🛠️ Adım 3: İşleme Uygun Collection’ı Seçme

Sıralamanın veya yinelenen değerlerin önemli olduğu içe aktarma listesi ya da ekran sırası gibi durumlarda `List` kullanın. Üyelik ve benzersizlik kuralın kendisiyse `Set` daha uygundur. Çağıran taraf bir anahtara sahipse ve karşılık gelen değere erişecekse `Map<K, V>` kullanın; bu örnekte anahtar SKU’dur.

Yinelemelerde sabit sıra gerekiyorsa linked uygulamalar kullanışlıdır. Sıra önemli değilse düz `HashMap` veya `HashSet` yeterli olabilir; yineleme sıralarına güvenmeyin. Yinelenen anahtarların ne anlama geldiğine de karar verin: ilk değeri tutmak, yenisiyle değiştirmek veya hatayı bildirmek. Örnek ilk değeri tutup sonraki tekrarları raporlar.

## 🧪 Adım 4: Girdi Kurallarını Denetleme

Son girdi satırındaki SKU’yu yeni bir değerle değiştirip programı yeniden çalıştırın. Öğe sayısı dörde çıkar ve reddedilen liste boş olur. Miktarı `-1` yapmayı deneyin; öğe eklenmeden reddedilir.

Bu küçük program yalnızca örnek için gereken alanları doğruluyor. Gerçek bir içe aktarmada SKU biçimini, kategoriyi ve miktarı giriş sınırında doğrulayın; yinelenen, boş tanımlayıcılı ve geçersiz miktarlı satırlar için test ekleyin.

---

## 🏁 Sonuç

Envanter, sıralı toplu girdi için `List`, benzersiz kategoriler için `Set`, SKU ile arama için `Map` kullanıyor. Bu yaklaşımı üretime taşımadan önce sınır doğrulaması ve yinelenen ya da hatalı satırları kapsayan otomatik testler ekleyin; verinin süreç belleği yerine kalıcı depoda tutulup tutulmayacağına karar verin.
