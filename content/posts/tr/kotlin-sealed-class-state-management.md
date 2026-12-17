---
title: 'Kotlin Sealed Class ve when ile Güvenli Durum Yönetimi'
publishedDate: '2026-10-12'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Yükleniyor, başarılı ve başarısız durumları Kotlin sealed yapısıyla modelleyin; tüm durumları exhaustive when ifadesiyle ele alın.'
thumbnail: '/images/kotlin-sealed-class-state-management-thumbnail.webp'
readingTime: '6 min read'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
---

Bir ekranı birkaç Boolean bayrağıyla tanımlayabilirsiniz; ancak bu bayraklar birbiriyle çelişebilir: `isLoading` ve `hasError` aynı anda `true` olabilir. Sealed bir hiyerarşi seçenekleri açıkça tanımlar ve her birini ele alırken derleyiciden yardım almanızı sağlar.

## 🌟 Ne Oluşturacağız?

Envanter ekranını dört durumla modelleyeceğiz: boşta, yükleniyor, hazır ve başarısız. `when` ifadesi, her durumu genel bir `else` kolu olmadan mesaja dönüştürecek.

Bu yaklaşım, bir değerin bilinen seçeneklerden tam olarak biri olması gerektiğinde kullanışlıdır. Daha sonra yeni bir durum eklemek, onu yorumlayan kodu güncellemeniz için derleme zamanında hatırlatma sağlar.

## 📋 Gereksinimler

- Kotlin 1.5 veya üzeri ve Kotlin/JVM projesi ya da komut satırı derleyicisi.
- Sınıflar, nesneler ve `when` ifadeleri hakkında temel bilgi.

## 🛠️ Adım 1: Durum Seçeneklerini Tanımlama

`InventoryState.kt` dosyasını oluşturun. Sealed class, doğrudan alt sınıflarını aynı paket ve modülle sınırlar. Ek veri taşımayan durumlar için `object`, duruma özgü değerler için `data class` kullanılır.

```kotlin filename="InventoryState.kt" {8-13}
sealed class InventoryState {
    object Idle : InventoryState()
    object Loading : InventoryState()
    data class Ready(val itemCount: Int) : InventoryState()
    data class Failed(val reason: String) : InventoryState()
}

fun describe(state: InventoryState): String = when (state) {
    InventoryState.Idle -> "Waiting for inventory"
    InventoryState.Loading -> "Loading inventory"
    is InventoryState.Ready -> "Loaded ${state.itemCount} items"
    is InventoryState.Failed -> "Could not load inventory: ${state.reason}"
}

fun main() {
    val states = listOf(
        InventoryState.Idle,
        InventoryState.Loading,
        InventoryState.Ready(itemCount = 12),
        InventoryState.Failed(reason = "timeout"),
    )

    states.forEach { println(describe(it)) }
}
```

`when` bir ifadedir; bu nedenle her kol bir `String` üretir. `InventoryState` sealed olduğu ve tüm alt sınıflar ele alındığı için `else` gerekmez. `Ready` ve `Failed` kolları veri taşıyan sınıflar olduklarından `is` ile eşleştirilir.

## ▶️ Adım 2: Örneği Çalıştırma

Kotlin/JVM projesinde IDE üzerinden `main` fonksiyonunu çalıştırın. `kotlinc` yüklüyse bu tek dosyayı çalıştırılabilir bir jar olarak da derleyebilirsiniz:

```bash
kotlinc InventoryState.kt -include-runtime -d inventory-state.jar
java -jar inventory-state.jar
```

Beklenen çıktı:

```text
Waiting for inventory
Loading inventory
Loaded 12 items
Could not load inventory: timeout
```

Liste her seçeneği içerir; böylece ağ veya arayüz bağımlılığı olmadan görüntüleme yolunu doğrulayabilirsiniz. Uygulamada veri katmanı istek sırasında `Loading`, tamamlandığında `Ready` veya `Failed` oluşturur.

## 🛠️ Adım 3: Durum Değişikliklerini Açık Modelleme

Birbirinden bağımsız bayraklar yerine tek bir durum değeri kullanın. `loading`, `error` ve `items` değerlerini ayrı saklayan ekran, hangi birleşimlerin geçerli olduğunu tanımlamak zorundadır. Bu hiyerarşide `Ready` her zaman öğe sayısı, `Failed` ise hata nedeni taşır; `Loading` durumuna yanlışlıkla eski bir hata metni eklenemez.

Derleyicinin yardımını görmek için `object Empty : InventoryState` gibi yeni bir seçenek ekleyip derleyin. Kotlin, `Empty` durumunu nasıl açıklayacağınıza karar verene kadar `when` ifadesinin tüm durumları kapsamadığını bildirir. Böylece durum modeliyle onu kullanan kod birlikte gelişir.

## 🧪 Adım 4: Durum Verisini Doğrulama

Yazdırmadan önce `check(describe(InventoryState.Ready(12)) == "Loaded 12 items")` doğrulaması ekleyin. Programı yeniden çalıştırın; exception oluşmadan tamamlanmalıdır. Beklenen sayıyı `13` yaparsanız doğrulama başarısız olmalı; böylece testin gösterilen sonucu denetlediğini görürsünüz.

Durum verilerini küçük ve ekranda gösterilmeye uygun tutun. Arayüze ulaşabilecek başarısızlık durumuna kimlik bilgileri, özel sunucu yanıtları veya dahili stack trace koymayın.

---

## 🏁 Sonuç

Sealed durum türü çelişkili birleşimleri önler ve `when` işlemlerini tüm durumları kapsayacak şekilde kurar. Üretimde kullanmadan önce geçişlerin hangi katmana ait olduğunu belirleyin, düşük seviyeli hataları kullanıcıya uygun mesajlara dönüştürün ve her durumla geçişi test edin.
