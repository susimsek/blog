---
title: 'Java Stream ile Collection Filtreleme ve Gruplama'
publishedDate: '2026-10-31'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Java stream kullanarak envanteri filtreleyin, adları dönüştürün, öğeleri gruplayın ve yinelenen anahtarları çalışan örnek ve testlerle yönetin.'
thumbnail: '/images/java-stream-api-collections-thumbnail.webp'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Bir collection için çoğu zaman birden fazla görünüme ihtiyaç duyarız: yeniden sipariş edilecek ürünlerin listesi, kategoriye göre gruplanmış adlar veya kategori toplamları gibi. Java stream'leri, giriş collection'ını değiştirmeden bu görünümleri işlem hatlarıyla tanımlamamızı sağlar.

## 🌟 Ne Oluşturacağız?

Bellekteki bir envanterden sıralı sipariş listesi, gruplanmış adlar, benzersiz etiketler, kategori toplamları ve yinelenen SKU'ları ele alan bir arama tablosu üreteceğiz. Program ve testleri yalnızca JDK kullanır; veritabanı, derleme aracı veya harici bağımlılık gerekmez.

Stream, yeni bir collection değil, bir işlem hattında işlenen öğeler dizisidir. `filter`, `map` ve `flatMap` ara işlemlerdir; `toList` veya `collect` gibi bir son işlem sonucu üretir. Ara işlemler tembeldir ve bir stream son işlemden sonra tekrar kullanılamaz. Her sonuç için collection'dan yeni bir stream oluşturun.

## 📋 Gereksinimler

- `java` ve `javac` komutları `PATH` üzerinde bulunan JDK 17 veya üzeri. Örnek record ve `Stream.toList()` kullanır.
- Bir terminal; listeler, metotlar ve lambda ifadeleri hakkında temel bilgi.

## 🛠️ Adım 1: Envanter Raporunu Oluşturma

Bu programın tamamını boş bir çalışma dizininde `StreamInventory.java` adıyla kaydedin. Miktarlar fiyatları değil, tam sayı ürün adetlerini temsil eder; giriş bilerek küçük ve güvenilir tutulmuştur.

```java filename="StreamInventory.java"
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.Function;
import java.util.stream.Collectors;

public class StreamInventory {
    record Item(String sku, String name, String category, int quantity, List<String> tags) {}

    static List<Item> sampleItems() {
        return List.of(
            new Item("KB-1", "Keyboard", "peripheral", 4, List.of("usb", "office")),
            new Item("CB-2", "Cable", "accessory", 12, List.of("usb")),
            new Item("MS-3", "Mouse", "peripheral", 2, List.of("wireless", "office")),
            new Item("KB-1", "Keyboard replacement", "peripheral", 7, List.of("usb"))
        );
    }

    static List<String> reorderNames(List<Item> items, int threshold) {
        return items.stream()
            .filter(item -> item.quantity() <= threshold)
            .map(Item::name)
            .sorted()
            .toList();
    }

    static Map<String, List<String>> namesByCategory(List<Item> items) {
        return items.stream().collect(Collectors.groupingBy(
            Item::category,
            TreeMap::new,
            Collectors.mapping(Item::name, Collectors.toList())
        ));
    }

    static List<String> uniqueTags(List<Item> items) {
        return items.stream()
            .flatMap(item -> item.tags().stream())
            .distinct()
            .sorted()
            .toList();
    }

    static Map<String, Integer> unitsByCategory(List<Item> items) {
        return items.stream().collect(Collectors.groupingBy(
            Item::category, TreeMap::new, Collectors.summingInt(Item::quantity)
        ));
    }

    static Map<String, Item> firstBySku(List<Item> items) {
        return items.stream().collect(Collectors.toMap(
            Item::sku, Function.identity(), (first, later) -> first, TreeMap::new
        ));
    }

    public static void main(String[] args) {
        List<Item> items = sampleItems();
        System.out.println("Reorder: " + reorderNames(items, 5));
        System.out.println("Names: " + namesByCategory(items));
        System.out.println("Tags: " + uniqueTags(items));
        System.out.println("Units: " + unitsByCategory(items));
        System.out.println("First KB-1: " + firstBySku(items).get("KB-1").name());
    }
}
```

### İşlem Hatlarını Okuma

`filter` eşik değerine eşit veya daha az miktardaki ürünleri tutar, `map` adlarını alır ve `sorted` bu adları sıralar. `flatMap`, her ürünün etiket listesini tek tek etiketlerden oluşan bir stream'e dönüştürür; `distinct` sıralamadan önce eşit etiketleri ayıklar. Bu dönüşümler `items` listesini değiştirmez.

`groupingBy` her ürünü kategorisine göre sınıflandırır. Alt işlemdeki `mapping` collector'ı adları toplarken `summingInt` miktarları toplar. Açıkça verilen `TreeMap` üreticileri kategori anahtarlarını sıralar; her gruptaki adlar bu sıralı liste stream'inin karşılaşma sırasını izler. Açık bir map üreticisi olmadan dönen map'in uygulama türüne veya dolaşma sırasına güvenmeyin. `summingInt`, `int` aritmetiği kullanır ve taşabilir; gerçek veriler için uygun sayısal türü ve taşma politikasını seçin.

İki `KB-1` kaydı yinelenen anahtarları gösterir. İki argümanlı `toMap` yinelenen anahtarda `IllegalStateException` fırlatır; bu örnek sıralı stream'in karşılaşma sırasındaki ilk değeri açıkça korur. Gruplama ve toplamlar iki satırı da içerir: bunlar SKU arama tablosu üzerinden değil, özgün giriş üzerinden üretilir. Gerçek bir envanterde raporlamadan önce yinelenen SKU'ların reddedilmesine, birleştirilmesine veya ayrı kayıtlar sayılmasına karar verin.

## ▶️ Adım 2: Derleme ve Çalıştırma

Dosyanın bulunduğu dizinde şu komutları çalıştırın:

```bash
javac --release 17 StreamInventory.java
java StreamInventory
```

Beklenen çıktı:

```text
Reorder: [Keyboard, Mouse]
Names: {accessory=[Cable], peripheral=[Keyboard, Mouse, Keyboard replacement]}
Tags: [office, usb, wireless]
Units: {accessory=12, peripheral=13}
First KB-1: Keyboard
```

## 🧪 Adım 3: Sınırları ve Yinelenen Kayıtları Test Etme

Aşağıdaki dosyayı aynı dizinde `StreamInventoryTest.java` adıyla kaydedin. Açık kontroller kullandığı için JVM'de varsayılan olarak devre dışı olan `assert` ifadelerine veya bir test framework'üne ihtiyaç duymaz.

```java filename="StreamInventoryTest.java"
import java.util.List;
import java.util.Map;
import java.util.Objects;

public class StreamInventoryTest {
    private static void check(Object expected, Object actual) {
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("Expected " + expected + " but got " + actual);
        }
    }

    public static void main(String[] args) {
        var items = StreamInventory.sampleItems();
        check(List.of("Keyboard", "Mouse"), StreamInventory.reorderNames(items, 5));
        check(List.of("Keyboard", "Mouse"), StreamInventory.reorderNames(items, 4));
        check(List.of(), StreamInventory.reorderNames(items, 1));
        check(Map.of("accessory", List.of("Cable"), "peripheral",
                List.of("Keyboard", "Mouse", "Keyboard replacement")),
            StreamInventory.namesByCategory(items));
        check(List.of("office", "usb", "wireless"), StreamInventory.uniqueTags(items));
        check(Map.of("accessory", 12, "peripheral", 13), StreamInventory.unitsByCategory(items));
        check("Keyboard", StreamInventory.firstBySku(items).get("KB-1").name());
        check(Map.of(), StreamInventory.firstBySku(List.of()));
        check(Map.of(), StreamInventory.namesByCategory(List.of()));
        check(List.of(), StreamInventory.uniqueTags(List.of()));
        check(Map.of(), StreamInventory.unitsByCategory(List.of()));
        check(4, items.size());
        try {
            StreamInventory.reorderNames(items, 5).add("Unexpected");
            throw new AssertionError("Expected an unmodifiable list");
        } catch (UnsupportedOperationException expected) {
            // Stream.toList() returns an unmodifiable list.
        }
        System.out.println("All checks passed");
    }
}
```

Testleri derleyip çalıştırın:

```bash
javac --release 17 StreamInventory.java StreamInventoryTest.java
java StreamInventoryTest
```

Beklenen çıktı `All checks passed` ifadesidir; başarısız bir kontrol `AssertionError` fırlatır ve program hata ile sonlanır. Dört eşik değeri klavyeyi içerir; bu da sınırın dahil olduğunu doğrular. Test ayrıca boş sonucu, boş girişleri, yinelenen anahtarın ele alınmasını ve `Stream.toList()` sonucunun değiştirilemez olduğunu kontrol eder.

## 🛠️ Adım 4: Uygun Stream Davranışını Seçme

`Stream.toList()` değiştirilemez bir liste döndürür, ancak listedeki öğeleri değişmez yapmaz. Değiştirilebilir bir sonuç gerekiyorsa `Collectors.toCollection(java.util.ArrayList::new)` ile açıkça `ArrayList` içine toplayın. `Collectors.toList()` sonucunun değiştirilebilirliğini veya varsayılan map uygulamasını belirli bir JDK sürümündeki davranıştan çıkarmayın.

Örnek, öğelerin, alanların, etiket listelerinin ve kategori anahtarlarının null olmadığını varsayar. Dış veriyi giriş sınırında doğrulayın; `groupingBy` sınıflandırma sonucunun null olmasını kabul etmez. İşlem hattı çalışırken kaynağı değiştirmekten veya her zaman yürütülmeyebilecek ara işlemlerin yan etkilerine güvenmekten kaçının. Liste kaynaklı bir stream'in kapatılması gerekmez; ancak `Files.lines` gibi G/Ç kaynağı kullanan stream'ler try-with-resources içinde kullanılmalıdır.

Sıralı stream'lerle başlayın. Paralel yürütme koordinasyon ve map birleştirme maliyetleri getirebilir; eşzamanlı gruplama sıralama garantilerini değiştirebilir. Yürütme biçimini değiştirmeden önce gerçekçi iş yüklerini ölçün ve stream işlemlerinde paylaşılan değiştirilebilir durumdan kaçının. Veritabanı kaynaklı verilerde sınırsız sayıda sonucu belleğe almak yerine uygun olduğunda filtreleme ve toplamayı veritabanında yapın.

İşiniz bittiğinde yalnızca bu örneğin ürettiği class dosyalarını silmek için şu komutu çalıştırın:

```bash
rm StreamInventory.class 'StreamInventory$Item.class' StreamInventoryTest.class
```

İşlem sözleşmeleri ve paralellik için resmi [Stream API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Stream.html), [Collectors API](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/Collectors.html) ve [stream paketi belgelerine](https://docs.oracle.com/en/java/javase/25/docs/api/java.base/java/util/stream/package-summary.html) bakın.

---

## 🏁 Sonuç

Envanterde artık filtreleme, dönüştürme, gruplama ve yinelenen anahtarları dikkate alan arama için ayrı stream işlem hatları ve sonuçlarını doğrulayan çalıştırılabilir testler var. Bunlar güvenilir örnek veriler üzerinde, bellekte çalışan raporlardır; gerçek girdi kullanmadan önce doğrulama ve bilinçli bir yinelenen kayıt politikası ekleyin.
