---
title: 'Kotlin’de Exception Handling ve Result Kullanımı'
publishedDate: '2026-11-16'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Kotlin’de dosya ve doğrulama hatalarını belirli exception türleri ve Result ile yönetin; başarı, hata aktarımı ve kaynak temizliğini doğrulayın.'
thumbnail: '/images/kotlin-exceptions-result-thumbnail.webp'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
---

Dosyanın okunamaması ile geçersiz bir değer, ikisi de hesaplamayı engellese bile farklı şekilde ele alınmalıdır. Kotlin'de exception doğrudan fırlatılıp yakalanabilir veya başarılı değer ya da hata `Result<T>` içinde taşınabilir. Bu yazıda dosyadan yüzde değeri okuyan küçük bir JVM programı geliştirip her iki yolu doğrulayacağız.

## 🌟 Ne Geliştireceğiz?

Program, UTF-8 dosyasının ilk satırını okur, 0 ile 100 arasında bir tam sayı kabul eder ve değeri `Result<Int>` olarak döndürür. Çağıran kod başarıyı biçimlendirir veya bilinen hataya uygun mesajı seçer. Çalıştırılabilir örnek ayrıca geçici test dosyaları oluşturur; geçerli, hatalı, aralık dışı, boş ve eksik dosya durumlarını doğrular.

`Result`, olası hataların türlenmiş listesini değil, bir `Throwable` taşır. Çağıranların tüm iş alanı hatalarını eksiksiz ele alması gerekiyorsa sealed bir sonuç türü kullanın. Kotlin exception'ları unchecked türündedir; derleyici çağıranı bunları yakalamaya zorlamaz. [Exception belgelerine](https://kotlinlang.org/docs/exceptions.html) bakabilirsiniz.

## 📋 Gereksinimler

- `PATH` üzerinde JDK 11 veya üzeri ve Kotlin komut satırı derleyicisi `kotlinc`. Örnek Kotlin 2.2.20 ve JDK 25 ile test edilmiştir.
- Bir terminal ve Kotlin fonksiyonlarına temel aşinalık. Örnek yalnızca Kotlin standart kütüphanesini ve JDK API'lerini kullanır; Gradle projesi veya harici bağımlılık gerekmez.
- Komutları geçici bir çalışma dizininde çalıştırın. Program kendi geçici dosyalarını oluşturur ve siler.

## 🛠️ Adım 1: Dosyayı Okuyun ve Doğrulayın

Aşağıdaki programın tamamını `Percentage.kt` olarak oluşturun. `use`, okuma sırasında hata oluşsa bile blok sonunda okuyucuyu kapatır. `require`, koşulu yanlışsa `IllegalArgumentException` fırlatır. `try` ifadesi beklenen iki hata kategorisini yakalayıp başarısız sonuca dönüştürür; diğer exception'lar sessizce dönüştürülmez.

```kotlin filename="Percentage.kt"
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path

fun readPercentage(path: Path): Result<Int> = try {
    val line = Files.newBufferedReader(path, StandardCharsets.UTF_8).use { reader ->
        reader.readLine()
    }
    val value = line?.trim()?.toIntOrNull()
    require(value != null && value in 0..100) {
        "Expected an integer between 0 and 100 on the first line"
    }
    Result.success(value)
} catch (error: IOException) {
    Result.failure(error)
} catch (error: IllegalArgumentException) {
    Result.failure(error)
}

fun message(result: Result<Int>): String = result
    .map { "Percentage: $it%" }
    .fold(
        onSuccess = { it },
        onFailure = { error ->
            when (error) {
                is IOException -> "Could not read the file"
                is IllegalArgumentException -> "Invalid percentage"
                else -> throw error
            }
        },
    )

fun main() {
    val directory = Files.createTempDirectory("percentage-demo-")
    val input = directory.resolve("percentage.txt")
    val missing = directory.resolve("missing.txt")
    try {
        Files.writeString(input, " 42 \n", StandardCharsets.UTF_8)
        val success = readPercentage(input)
        check(success.getOrThrow() == 42)
        check(message(success) == "Percentage: 42%")

        for (content in listOf("abc", "101", "")) {
            Files.writeString(input, content, StandardCharsets.UTF_8)
            val invalid = readPercentage(input)
            check(invalid.exceptionOrNull() is IllegalArgumentException)
            check(message(invalid) == "Invalid percentage")
        }

        val unreadable = readPercentage(missing)
        check(unreadable.exceptionOrNull() is IOException)
        check(message(unreadable) == "Could not read the file")
        println(message(success))
        println("All checks passed")
    } finally {
        Files.deleteIfExists(input)
        Files.deleteIfExists(directory)
    }
}
```

Okuyucuyu [`use`](https://kotlinlang.org/api/core/kotlin-stdlib/kotlin.io/use.html) kapatır; dıştaki `finally`, normal tamamlanmada veya exception oluştuğunda test dosyasını ve dizini siler. İşlem zorla sonlandırılırsa geçici dosyalar kalabilir. Yalnızca ilk satır değerlendirilir; diğer satırlar yok sayılır. Güvenilmeyen dosyalarda sınırsız uzunlukta satırları kabul etmeden önce girdi boyutunu sınırlayın; ayrıca kısıtsız dosya yollarını kabul etmek yerine güvenilir dizin ve erişim politikası uygulayın.

## 🛠️ Adım 2: Hata Sınırını Belirleyin

`try` bloğu ya `Result.success(value)` ya da `Result.failure(error)` üretir. `toIntOrNull()`, hatalı biçimli veya taşan sayılar için exception fırlatmaz; `require` eksik, hatalı ve aralık dışı değerleri aynı doğrulama hatasına dönüştürür. `IOException` ayırt edilebilir durumda kalır ve özgün exception'a `exceptionOrNull()` veya `getOrThrow()` ile erişilebilir.

`map`, başarılı değeri dönüştürür ve mevcut hatayı değiştirmeden aktarır. Dönüşüm exception fırlatırsa exception dışarı çıkar; `mapCatching` ise fırlatılan `Throwable` değerini hata olarak yakalar. `fold`, başarı veya hata dalını seçer ve o dalın değerini döndürür; dalların fırlattığı exception'lar dışarı aktarılır. Örneğin sonundaki `else`, beklenmeyen hataları geçersiz girdi gibi göstermek yerine yeniden fırlatır. [`Result` API'sine](https://kotlinlang.org/api/core/kotlin-stdlib/kotlin/-result/) bakabilirsiniz.

> [!WARNING]
> `runCatching { ... }`, bilinçli seçilmiş bir sınırda kullanışlıdır ancak ciddi JVM hataları ve coroutine iptali dahil her `Throwable` değerini yakalar. Rastgele suspend işlemlerini iptali korumadan bununla sarmalamayın: beklenen exception'ları ele almadan önce `CancellationException` yakalayıp yeniden fırlatın. Coroutine'lerde iptal sıradan bir iş hatası değil, kontrol akışıdır; [iptal ve zaman aşımı belgelerine](https://kotlinlang.org/docs/cancellation-and-timeouts.html) bakın. Bu senkron örnek yalnızca beklenen exception'ları yakalar.

Sıradan kullanıcı girdilerinde nullable bir dönüş veya sealed bir iş alanı hatası sözleşmeyi exception'lardan daha iyi anlatabilir. Hatanın yayılmasını özellikle istediğinizde `getOrThrow()`, hata nedenini kaybetmek kabul edilebilirse `getOrNull()` kullanın. Ham dosya içeriğini, yolları, kimlik bilgilerini veya exception ayrıntılarını kullanıcılara göstermeyin. Tanılama ayrıntılarını yalnızca erişimi kısıtlı ve uygun şekilde hassas verilerden arındırılmış loglarda kaydedin.

## 🧪 Adım 3: Derleyin ve Doğrulayın

`Percentage.kt` dosyasının bulunduğu dizinde çalıştırılabilir JAR'ı derleyip çalıştırın:

```bash
kotlinc Percentage.kt -include-runtime -d percentage.jar
java -jar percentage.jar
```

Beklenen çıktı:

```text
Percentage: 42%
All checks passed
```

Her `check`, doğrulama başarısız olursa exception fırlatır; dolayısıyla ikinci satır yalnızca tüm durumlar geçtiğinde görünür. Örnek, `Files.writeString` desteği olan bir JDK (Java 11 veya üzeri) gerektirir. İşiniz bittiğinde çalışma dizininde oluşturduğunuz iki dosyayı silin:

```bash
rm Percentage.kt percentage.jar
```

---

## 🏁 Sonuç

Girdi doğrulaması ile I/O hatasını ayıran, okuyucusunu kapatan ve hataları `Result` olarak sunan bir dosya okuma sınırı geliştirdiniz ve çalıştırdınız. Gerçek bir serviste hata sözleşmesini ve girdi sınırlarını açıkça tanımlayın; coroutine tabanlı işlemler eklerken iptali koruyun.
