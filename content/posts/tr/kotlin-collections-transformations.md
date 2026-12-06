---
title: 'Kotlin Koleksiyonlarında Filtreleme ve Dönüşüm'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Test edilmiş bir Kotlin örneğiyle envanteri filtreleyin, null değerleri dönüştürün, kayıtları gruplayıp sayın ve koleksiyonları sequence ile karşılaştırın.'
thumbnail: '/images/kotlin-collections-transformations-thumbnail.webp'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
---

Bir envanter listesi genellikle birden fazla işlem gerektirir: mevcut ürünleri seçmek, adlarını göstermek ve kategoriye göre özetlemek gibi. Kotlin koleksiyon işlemleri bu adımları doğrudan ifade etmeyi sağlar; ancak yanlış işlem seçimi aynı anahtara sahip kayıtları sessizce kaybettirebilir veya gereksiz listeler oluşturabilir.

## 🌟 Ne Oluşturacağız?

Bellekteki küçük bir envanteri filtreleme, dönüştürme, gruplama ve sequence kullanarak rapora çevireceğiz. Aynı çalıştırılabilir dosyada normal sonucu ve önemli sınır durumlarını doğrulayan kontroller de bulunacak. Bu Kotlin/JVM örneği veritabanı sorgulamaz veya eş zamanlı erişimi göstermez.

## 📋 Gereksinimler

- JDK 17 ve `PATH` üzerinde erişilebilir Kotlin/JVM komut satırı derleyicisi (`kotlinc`) 1.9 veya üzeri.
- Data class, liste, lambda ve nullable türler hakkında temel bilgi.
- Üçüncü taraf bağımlılık veya açık import gerekmez: örnek Kotlin standart kütüphanesini ve varsayılan importları kullanır. `kotlinc -include-runtime` çalışma zamanını çalıştırılabilir jar dosyasına ekler.

## 🛠️ Adım 1: Envanter Raporunu Oluşturma

Boş bir çalışma dizininde `InventoryReport.kt` dosyasını oluşturun. Dosyanın tamamı hem raporu hem de çalıştırılabilir kontrollerini içerir:

```kotlin filename="InventoryReport.kt"
data class Item(
    val id: Int,
    val name: String,
    val category: String,
    val quantity: Int,
    val sku: String?,
    val tags: List<String>,
)

data class Report(
    val availableNames: List<String>,
    val unavailableNames: List<String>,
    val skus: List<String>,
    val tags: List<String>,
    val namesByCategory: Map<String, List<String>>,
    val countsByCategory: Map<String, Int>,
)

fun buildReport(items: List<Item>): Report {
    val (available, unavailable) = items.partition { it.quantity > 0 }
    val namesByCategory = available
        .groupBy(keySelector = { it.category }, valueTransform = { it.name })

    return Report(
        availableNames = available.map { it.name },
        unavailableNames = unavailable.map { it.name },
        skus = available.mapNotNull { it.sku },
        tags = available.flatMap { it.tags }.distinct().sorted(),
        namesByCategory = namesByCategory,
        countsByCategory = available.groupingBy { it.category }.eachCount(),
    )
}

fun sampleItems(): List<Item> = listOf(
    Item(1, "Keyboard", "Accessories", 3, "KB-1", listOf("desk", "usb")),
    Item(2, "Mouse", "Accessories", 0, "MS-1", listOf("usb")),
    Item(3, "Monitor", "Displays", 2, null, listOf("desk", "video")),
    Item(4, "Dock", "Accessories", 1, "DK-1", listOf("desk", "usb")),
)

fun runChecks() {
    val items = sampleItems()
    val report = buildReport(items)
    check(report.availableNames == listOf("Keyboard", "Monitor", "Dock"))
    check(report.unavailableNames == listOf("Mouse"))
    check(report.skus == listOf("KB-1", "DK-1"))
    check(report.tags == listOf("desk", "usb", "video"))
    check(report.namesByCategory == mapOf(
        "Accessories" to listOf("Keyboard", "Dock"),
        "Displays" to listOf("Monitor"),
    ))
    check(report.countsByCategory == mapOf("Accessories" to 2, "Displays" to 1))

    val empty = buildReport(emptyList())
    check(empty.availableNames.isEmpty() && empty.unavailableNames.isEmpty())
    check(empty.skus.isEmpty() && empty.tags.isEmpty())
    check(empty.namesByCategory.isEmpty() && empty.countsByCategory.isEmpty())
    check(buildReport(listOf(items[1])).availableNames.isEmpty())
    check(buildReport(listOf(items[2])).skus.isEmpty())

    val byCategory = items.associateBy { it.category }
    check(byCategory.getValue("Accessories").name == "Dock")
    check(items.groupBy { it.category }.getValue("Accessories").size == 3)

    var visited = 0
    val firstTwo = items.asSequence()
        .filter { visited++; it.quantity > 0 }
        .map { it.name }
        .take(2)
    check(visited == 0)
    check(firstTwo.toList() == listOf("Keyboard", "Monitor"))
    check(visited == 3)
}

fun main() {
    runChecks()
    val report = buildReport(sampleItems())
    println("Available: ${report.availableNames}")
    println("Unavailable: ${report.unavailableNames}")
    println("SKUs: ${report.skus}")
    println("Tags: ${report.tags}")
    println("By category: ${report.namesByCategory}")
    println("Counts: ${report.countsByCategory}")
    println("All checks passed")
}
```

`partition`, koşulu sağlayan ve sağlamayan listeleri bir `Pair` içinde döndürür; destructuring ile bunlara `available` ve `unavailable` adlarını veririz. Yalnızca bir taraf gerekiyorsa `items.filter { it.quantity > 0 }` kullanın. Örnekte sıfır veya daha düşük miktar mevcut değil sayılır; iş kuralı negatif miktarı yasaklıyorsa ayrıca doğrulayın.

## 🛠️ Adım 2: Doğru Dönüşümü Seçme

`map`, mevcut her ürün için bir ad üretir. `mapNotNull` null sonuçları çıkarır; böylece monitör raporda kalır ancak `skus` içinde yer almaz. Bu işlem boş metinleri çıkarmaz veya SKU biçimini doğrulamaz. `flatMap` etiket listelerini birleştirir; `distinct` tekrarları kaldırır, `sorted` ise görüntülenen etiketleri öngörülebilir biçimde sıralar.

Bu işlemler kaynak listeyi değiştirmek yerine yeni koleksiyon yapıları döndürür. Derin kopyalama yapmazlar: sonuçların içindeki değiştirilebilir nesneler hâlâ paylaşılabilir. Kotlin'in `List` arayüzü salt okunurdur; alttaki verinin hiçbir zaman değişmeyeceğini garanti etmez.

## 🛠️ Adım 3: Gruplama, Sayma ve Tekrarlanan Anahtarlar

`groupBy`, her kategorinin adlarını bir listede toplar. `groupingBy(...).eachCount()`, her grup için kayıt listesi oluşturmadan anahtar başına kayıtları sayar. Üyeler gerektiğinde ilkini, yalnızca sayılar yeterliyse ikincisini kullanın; rapor özellikle ikisini de gösterir.

`associateBy` farklı davranır: anahtarlar çakıştığında son öğe kalır. Kontroller, `Accessories` anahtarının `Dock` ile eşleştiğini; `groupBy` işleminin ise mevcut olmayan mouse dahil üç aksesuarı koruduğunu gösterir. Kayıp yanlış sonuç doğuracaksa gerçekten benzersiz bir anahtar kullanın, tekrarları açıkça reddedin veya kayıtları gruplayın. Kontrollerde map eşitliği anahtar sırasına bağlı değildir; çıktı sırası sözleşmenin parçasıysa anahtarları açıkça sıralayın.

## 🛠️ Adım 4: Lazy Sequence Davranışını Anlama

Kontroller mevcut listeden bir sequence oluşturup filtreler, adlara dönüştürür ve ilk iki adı alır. Ara işlemler lazy çalışır: `toList()` sequence'i tüketene kadar `visited` sıfırda kalır. Terminal işlem iki mevcut ürünü bulmak için üç öğeyi ziyaret eder ve `Dock` öğesine gelmeden durur.

Normal bir liste zinciri her işlemi hemen değerlendirir ve ara sonuçlar oluşturur; sequence özellikle `take` ile bu işlemlerin bir kısmından kaçınabilir. Burada yine de başlangıç listesi zaten bellektedir ve terminal veya durum tutan işlemler bellek gerektirebilir. Sequence ek maliyet de getirir; daha hızlı olduğunu varsaymak yerine gerçekçi veriyle ölçün. Sequence başka bir dolaşımda yeniden değerlendirilebilir, bu yüzden yan etkilere güvenmeyin; bazı sequence türleri yalnızca bir kez tüketilebilir.

## ▶️ Adım 5: Derleme ve Çalıştırma

`InventoryReport.kt` dosyasının bulunduğu dizinde çalıştırın:

```bash
kotlinc InventoryReport.kt -include-runtime -d inventory-report.jar
java -jar inventory-report.jar
```

Beklenen çıktı:

```text
Available: [Keyboard, Monitor, Dock]
Unavailable: [Mouse]
SKUs: [KB-1, DK-1]
Tags: [desk, usb, video]
By category: {Accessories=[Keyboard, Dock], Displays=[Monitor]}
Counts: {Accessories=2, Displays=1}
All checks passed
```

Örnekte map anahtarları karşılaşılma sırasıyla görüntülenir. Bir `check` başarısız olursa program raporu yazdırmadan exception fırlatır. İşiniz bitince `inventory-report.jar` dosyasını silebilirsiniz; herhangi bir servis veya kalıcı veri oluşturulmaz.

## 🧪 Adım 6: Kontrolleri Deneme

Kontroller boş girdi, yalnızca mevcut olmayan ürün, eksik SKU, tekrarlanan kategori anahtarları, gruplama ve sequence'in erken durması durumlarını kapsar. Hatanın görünür olduğunu doğrulamak için beklenen aksesuar sayısını geçici olarak `2` yerine `3` yapın, yeniden derleyip çalıştırın: işlem `IllegalStateException` ile başarısız olmalıdır. Beklenen çıktıya dönmek için `2` değerini geri koyup tekrar çalıştırın.

Gerçek bir uygulamada eşdeğer durumları normal test paketine taşıyın; geçersiz miktar ve tekrarlanan ID gibi iş kurallarına özgü durumlar ekleyin. İşlem zincirini incelemek için özel ürün bilgilerini loglamayın; buradaki veriler örnek amaçlıdır.

Ayrıntılar için resmi Kotlin [filtreleme](https://kotlinlang.org/docs/collection-filtering.html), [dönüştürme](https://kotlinlang.org/docs/collection-transformations.html), [gruplama](https://kotlinlang.org/docs/collection-grouping.html) ve [sequence](https://kotlinlang.org/docs/sequences.html) rehberlerine bakın.

---

## 🏁 Sonuç

Rapor seçim, dönüştürme ve toplama işlemlerini ayırırken tekrarlanan anahtar ve null davranışını görünür kılar. Önce anlaşılır koleksiyon işlemleriyle başlayın; ölçtüğünüz iş yükü lazy değerlendirme veya erken durmadan yararlanıyorsa sequence seçeneğini değerlendirin.
