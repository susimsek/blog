---
title: 'Kotlin Null Safety ve Data Class Temelleri'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Kotlin’de nullable türleri, safe call, Elvis ile erken dönüş, data class ve koleksiyon işlemlerini decode edilmiş bir API yanıtını profile dönüştürerek öğrenin.'
thumbnail: '/images/kotlin-null-safety-data-classes-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Bir API yanıtında alan eksik olabilir, değer `null` gelebilir ya da dolu görünen bir değer aslında kullanılamaz olabilir. Kotlin, bu durumları türlerde görünür kılar; böylece uygulamanın geri kalanı veriye güvenmeden önce onu doğrulayabilirsin. Bu yazıda decode edilmiş küçük bir yanıtı temiz bir profile dönüştürecek ve kararlarımızı test edeceğiz.

## 🌟 Ne Oluşturacağız?

Akışımız `decode edilmiş yanıt -> doğrulama ve normalleştirme -> uygulama profili` şeklinde. JSON kütüphanesi veya HTTP istemcisi normalde yanıt nesnesini oluşturur; bu yazı fazladan bağımlılık gerektirmemek için decode işleminden sonraki Kotlin koduna odaklanıyor. Aynı kurallar REST API’den, veritabanından veya bir Java kütüphanesinden gelen verilerde de geçerlidir.

Örnekte ID, ad, e-posta ve etiket listesi isteğe bağlıdır. Profil oluşturmak için pozitif bir ID ve boş olmayan bir ad gerekir. E-posta alan adı ve etiketler isteğe bağlıdır; hatalı veya eksik değerler çökmeye yol açmak yerine `null` ya da boş liste olur.

JSON decoder’ın `ApiUserResponse` oluşturmadan önce bu gövdeyi okuduğunu varsayalım:

```json
{
  "id": 42,
  "name": " Mina ",
  "email": "MINA@example.com",
  "tags": [" Kotlin ", null, "backend", ""]
}
```

## 📋 Gereksinimler

- `PATH` üzerinde `kotlinc` bulunan bir JDK ve Kotlin komut satırı derleyicisi.
- Değişkenler, fonksiyonlar ve listeler hakkında temel bilgi. JSON veya HTTP kütüphanesi gerekmiyor.
- Aşağıdaki komutlar küçük bir konsol testi oluşturur. IDE kullanıyorsan aynı iki dosyayı Kotlin/JVM projesine ekleyebilirsin.

## 🛠️ Adım 1: API Yanıtını Modelleme

Nullable türleri yalnızca yanıt gerçekten bir değeri atlayabiliyorsa kullan. `String?`, özelliğin metin ya da `null` olabileceğini; `String` ise `null` olamayacağını belirtir. `List<String?>?` içindeki dıştaki `?` iki ayrı durumu anlatır: listenin tamamı bulunmayabilir ve listedeki bir öğe de `null` olabilir.

Decode edilmiş API biçimi ve uygulamanın kullanacağı daha küçük modelle `UserProfile.kt` dosyasını oluştur:

```kotlin filename="UserProfile.kt"
data class ApiUserResponse(
    val id: Long?,
    val name: String?,
    val email: String?,
    val tags: List<String?>?,
)

data class UserProfile(
    val id: Long,
    val displayName: String,
    val emailDomain: String?,
    val tags: List<String>,
)
```

Yanıt modeli dış kaynaktan gelebilecek biçimi yansıtır. Profil ise daha katıdır: ID ve görünen ad nullable değildir, e-posta alan adı bulunmayabilir. Bu modelleri ayrı tutmak, taşıma katmanındaki nullable alanların arayüz ve iş koduna yayılmasını önler.

## 🛠️ Adım 2: Nullable Alanları Doğrulama

Kotlin’in [null güvenliği işleçleri](https://kotlinlang.org/docs/null-safety.html), eksik veri geldiğinde ne olacağını açıkça belirtir. Safe call (`?.`) yalnızca değer null değilse devam eder; Elvis işleci (`?:`) varsayılan değer sağlar veya fonksiyondan erken çıkar. Aşağıdaki fonksiyonları data class tanımlarının altına `UserProfile.kt` içinde ekle:

```kotlin filename="UserProfile.kt"
private fun String?.toEmailDomain(): String? {
    val normalized = this?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    val separator = normalized.lastIndexOf('@')
    if (separator <= 0 || separator == normalized.lastIndex) return null

    return normalized.substring(separator + 1).lowercase()
}

fun ApiUserResponse.toProfileOrNull(): UserProfile? {
    val profileId = id?.takeIf { it > 0 } ?: return null
    val displayName = name?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    val normalizedTags = tags.orEmpty()
        .filterNotNull()
        .map { it.trim() }
        .filter { it.isNotEmpty() }
        .distinct()

    return UserProfile(
        id = profileId,
        displayName = displayName,
        emailDomain = email.toEmailDomain(),
        tags = normalizedTags,
    )
}
```

ID ve ad zorunludur; doğrulamadan geçemezlerse fonksiyon hemen `null` döndürür. Böylece fonksiyonun geri kalanını birkaç `if` içine gömmek yerine ana akışı düz tutarız. Hatalı e-posta ise burada isteğe bağlı veri sayılır; kullanılabilir profili geçersiz kılmak yerine alan adı boş bırakılır.

Nullable türü susturmak için `!!` kullanmaktan kaçın. Bu işleç varsayımı olası bir `NullPointerException` hâline getirir; onun yerine `?.`, `?:` veya açık bir koşulla doğrula. `!!` ancak değerin null olmadığı önceden kanıtlandığı ve kod yapısının bu bilgiyi koruyamadığı istisnai durumlarda düşünülmeli.

## 🛠️ Adım 3: Listeden ID Haritası Oluşturma

Koleksiyonların öğeleri de nullable olabilir. `orEmpty()` bulunmayan etiket listesini boş liste yapar, `filterNotNull()` null öğeleri kaldırır; sonraki işlemler boşlukları temizler, boş metinleri atar ve sırayı koruyarak tekrarları siler.

Şimdi `UserProfile.kt` dosyasına koleksiyon dönüşümünü ekle:

```kotlin filename="UserProfile.kt"
fun parseProfiles(responses: List<ApiUserResponse>): Map<Long, UserProfile> =
    responses
        .mapNotNull { it.toProfileOrNull() }
        .associateBy { it.id }
```

`mapNotNull`, yalnızca profile dönüştürülebilen yanıtları tutar. `associateBy` bunları doğrulanmış ID’lerine göre aramaya uygun bir haritaya çevirir; dolayısıyla `profiles[42L]` aramasının sonucu da nullable’dır, çünkü istenen ID bulunmayabilir. ID tekrarlandığında `associateBy` sessizce son profili tutar; önceki yanıtın değiştirilmesi kabul edilemezse tekrarları açıkça reddedin. Kotlin’in [koleksiyon işlemleri](https://kotlinlang.org/docs/collection-operations.html), kaynak listeyi değiştirmeden bu dönüşümleri açık biçimde kurar.

Her iki model de `data class`. Kotlin, birincil kurucu özelliklerinden değer bazlı `equals`, `hashCode`, `toString`, bileşen fonksiyonları ve `copy` üretir; ayrıntılar [data class dokümanında](https://kotlinlang.org/docs/data-classes.html) anlatılır. Örneğin `profile.copy(displayName = "Mina S.")`, asıl profile dokunmadan değiştirilmiş bir profil oluşturur. Bu sığ bir kopyadır; özelliklerden biri değiştirilebilir nesne tutuyorsa kopya ile asıl nesne onu paylaşmaya devam eder. Örneğimiz salt okunur `List` değerleri kullanıyor ve listeyi değiştirmiyor.

## 🛠️ Adım 4: Java Değerlerini Sınırda Ele Alma

Kotlin, tanınan nullability annotation’ları olmayan bir Java bildirimi çağırdığında türü platform type olarak ele alır. IDE veya derleyici tanılamasında işaretsiz Java `String` değeri `String!` olarak görünebilir; bu gösterim belirsizliği anlatır ve Kotlin kaynak kodunda yazılan bir tür değildir. Platform değeri çalışma anında yine `null` olabilir; bu nedenle onu doğrudan nullable olmayan `String` bekleyen koda vermek hata doğurabilir.

İşaretsiz bir Java sınıfında şöyle bir metot olduğunu varsayalım:

```java filename="LegacyDirectory.java"
public class LegacyDirectory {
    public String findDisplayName(long id) {
        return id == 42 ? "Mina" : null;
    }
}
```

Sınırda platform değerini açıkça nullable türe al, ardından kullanmadan önce doğrula:

```kotlin filename="JavaInteropBoundary.kt"
fun cleanLegacyName(directory: LegacyDirectory, id: Long): String? {
    val javaName: String? = directory.findDisplayName(id)
    return javaName?.trim()?.takeIf { it.isNotEmpty() }
}
```

Bu küçük adaptör Java’dan geçirilen değerlerde de kullanılabilir. Java API’sinin sahibiysen null olabilen ve kesinlikle dolu olan değerleri annotation’larla belirt; Kotlin bunu türlerde doğru şekilde gösterebilir. [Java birlikte çalışabilirlik dokümanı](https://kotlinlang.org/docs/java-interop.html#null-safety-and-platform-types) platform type’ları ve tanınan annotation’ları ayrıntılı açıklar.

## 🧪 Adım 5: Eksik ve Hatalı Değerleri Test Etme

Bu çalıştırılabilir kontroller Kotlin’in standart `check` fonksiyonunu kullanır; ayrıca test framework’ü gerektirmez. `UserProfile.kt` dosyasının yanına `UserProfileTest.kt` oluştur:

```kotlin filename="UserProfileTest.kt"
fun main() {
    val responses = listOf(
        ApiUserResponse(
            id = 42,
            name = " Mina ",
            email = "MINA@example.com",
            tags = listOf(" Kotlin ", null, "backend", "", "Kotlin"),
        ),
        ApiUserResponse(
            id = 43,
            name = "   ",
            email = null,
            tags = listOf("ignored"),
        ),
        ApiUserResponse(
            id = 44,
            name = "Ada",
            email = "not-an-email",
            tags = null,
        ),
        ApiUserResponse(
            id = null,
            name = "No ID",
            email = null,
            tags = emptyList(),
        ),
    )

    val profiles = parseProfiles(responses)
    val expected = UserProfile(
        id = 42,
        displayName = "Mina",
        emailDomain = "example.com",
        tags = listOf("Kotlin", "backend"),
    )

    check(profiles[42L] == expected) { "Valid response was not normalized" }
    check(profiles[43L] == null) { "Blank names must be rejected" }
    check(profiles[44L] == UserProfile(44, "Ada", null, emptyList())) {
        "Optional malformed fields should not reject the profile"
    }
    check(profiles[0L] == null) { "A missing ID must not become a profile" }

    val renamed = profiles.getValue(42L).copy(displayName = "Mina S.")
    check(renamed.displayName == "Mina S.")
    check(profiles.getValue(42L).displayName == "Mina") {
        "copy must leave the original profile unchanged"
    }

    println(profiles.getValue(42L))
    println("All checks passed.")
}
```

Kontroller geçerli yanıtı, zorunlu adın eksik olmasını, isteğe bağlı e-postanın hatalı gelmesini, ID bulunmamasını ve liste temizliğini kapsar. `copy`, data class değerinin değiştirilmiş bir kopyasını üretir; son kontrol ilk nesnenin değişmeden kaldığını doğrular.

## ▶️ Adım 6: Kontrolleri Derleme ve Çalıştırma

İki dosyanın bulunduğu dizinde derleyip kendi içinde Kotlin çalışma zamanını içeren bir JAR oluştur, ardından çalıştır. [Kotlin komut satırı derleyicisi rehberi](https://kotlinlang.org/docs/command-line.html), `-include-runtime` ve çıktı yolunu belirleyen `-d` seçeneklerini açıklar.

```bash
kotlinc UserProfile.kt UserProfileTest.kt -include-runtime -d kotlin-null-safety-tests.jar
java -jar kotlin-null-safety-tests.jar
```

Derleme komutu başarı koduyla bitmeli ve JAR dosyasını oluşturmalıdır. Çalıştırma komutunun çıktısı şöyle olmalı:

```text
UserProfile(id=42, displayName=Mina, emailDomain=example.com, tags=[Kotlin, backend])
All checks passed.
```

Bir kontrol başarısız olursa süreç `IllegalStateException` ile çıkar ve başarısız koşulu belirtir. Derleme çözümlenemeyen bir referans bildirirse iki Kotlin dosyasının da geçerli dizinde olduğunu ve JDK ile Kotlin derleyicisinin kurulu olduğunu kontrol et.

---

## 🏁 Sonuç

Nullable DTO’lar API sınırındaki kusurlu veriyi doğru biçimde ifade eder; küçük bir dönüştürme fonksiyonu ise doğrulanmış uygulama verisini gerektiği yerde nullable olmaktan çıkarır. Safe call, Elvis ile erken dönüş, data class ve koleksiyon dönüşümleri bu örneği `!!` veya yeni bir bağımlılık olmadan kurmaya yeter. Üretimde kullanmadan önce akışı gerçek JSON decoder’ına bağla, API sözleşmesinde hangi alanların zorunlu olduğunu netleştir ve decoder’ın gerçek uç durumları için test ekle.
