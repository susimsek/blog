---
title: 'Kotlin Coroutines ve Flow: Structured Concurrency Temelleri'
publishedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-05'
summary: 'Kotlin/JVM ile suspend fonksiyonları, structured concurrency ve soğuk Flow kullanan bir sıcaklık panosu kurun; çıktıyı ve iptal davranışını doğrulayın.'
thumbnail: '/images/kotlin-coroutines-flow-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
  - id: 'reactive-programming'
    name: 'Reaktif Programlama'
    color: 'blue'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Bir ekranın birden fazla sonucu aynı anda yüklemesi veya zaman içinde güncellenen bir kaynağı dinlemesi gerekebilir. Böyle bir kodda işin kime ait olduğunu da bilmek önemlidir: çalışma ne zaman başlar, ne tamamlanmasını bekler ve nasıl durur? Bu yazıda küçük bir sıcaklık panosu kurarak bu kuralları somutlaştıracağız.

## 🌟 Ne Oluşturacağız?

Tamamlandığında Kotlin/JVM programımız iki odanın ölçümünü eşzamanlı yükleyecek, sonucu doğrulayacak ve ardından yeni ölçümler içeren bir akışı toplayacak. Eşzamanlı istekleri bir coroutine scope yönetecek; böylece bu istekler onları başlatan işlemden uzun yaşamayacak. Soğuk bir `Flow`, çalışmasını toplama başlayana kadar erteler ve toplayıcı yalnızca istediği değerleri aldığında üst akışı durdurur.

Gerçek bir sensör veya ağ servisi yerine sabit değerler ve belirlenebilir gecikmeler kullanacağız. Böylece örnek çalıştırılabilir kalırken askıya alınabilir I/O işlemlerinin nereye konduğunu da gösterecek. Temel ayrım şu: coroutine, yaşam döngüsü olan bir iş birimidir; flow ise bir toplayıcı coroutine içinde çalışan değer dizisini tarif eder.

## 📋 Gereksinimler

- JDK 17 veya üzeri ve Gradle wrapper'ı bulunan bir Kotlin/JVM Gradle projesi.
- Fonksiyonlar, data class'lar, listeler ve lambda'lar hakkında temel Kotlin bilgisi.
- Örneklerde Kotlin Gradle plugin `2.2.20` ve `kotlinx-coroutines-core` `1.11.0` kullanılıyor. Sürüm ve bağımlılık tanımı [resmî kotlinx.coroutines proje kurulumuna](https://github.com/Kotlin/kotlinx.coroutines#using-in-your-projects) dayanıyor; sistemdeki Gradle sürümünü varsaymak yerine projenizin wrapper'ını kullanın.

## 🛠️ Adım 1: Coroutines Bağımlılığını Ekleme

Core artifact, bu örnekte kullandığımız coroutine builder'larını ve `Flow` API'lerini içerir. Bu yapılandırmayı proje kökündeki `build.gradle.kts` dosyasına ekleyin. Application plugin wrapper için `run` görevi sağlar; `MainKt`, `Main.kt` içindeki en üst düzey `main` fonksiyonunun JVM giriş noktasıdır.

```kotlin filename="build.gradle.kts"
plugins {
    kotlin("jvm") version "2.2.20"
    application
}

repositories {
    mavenCentral()
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
}

kotlin {
    jvmToolchain(17)
}

application {
    mainClass.set("MainKt")
}
```

Sonraki adımlardaki Kotlin kaynak dosyalarını `src/main/kotlin/` altına yerleştirin. Gradle projeyi çalıştırırken bu bağımlılığı indirir; örnek için ayrıca bir Flow artifact'i gerekmez. Zaten bir Kotlin/JVM projeniz varsa uyumlu mevcut plugin ve toolchain ayarlarınızı koruyup yalnızca coroutines bağımlılığını ekleyebilirsiniz.

## 🛠️ Adım 2: Askıya Alınabilir Bir İşlem Yazma

Bir `suspend` fonksiyon, işlem beklerken thread'i bloke etmeden askıya alınabilir. Tek başına coroutine oluşturmaz; onu bir coroutine builder'ı veya başka bir suspend fonksiyonu çağırmalıdır. Burada `delay`, uzak I/O işleminin yerini tutuyor; `Thread.sleep` gibi thread'i durdurmak yerine işbirlikçi biçimde askıya alınıyor. Dil ve builder modeli için [Kotlin coroutines temelleri rehberine](https://kotlinlang.org/docs/coroutines-basics.html) bakabilirsiniz.

`Sensors.kt` dosyasını oluşturun. Sabit değerler doğrulamayı tekrarlanabilir kılar; bilinmeyen oda için açıkça hata vermek de yanlış bir ölçüm döndürülmesini önler.

```kotlin filename="Sensors.kt"
import kotlinx.coroutines.delay

data class Reading(val room: String, val celsius: Double)

suspend fun readTemperature(room: String): Reading {
    delay(80)
    val celsius = when (room) {
        "kitchen" -> 21.5
        "office" -> 20.0
        else -> error("Unknown room: $room")
    }
    return Reading(room, celsius)
}
```

İlk çağrı için `runBlocking`'i yalnızca komut satırı sınırında kullanın. Bir coroutine başlatır ve coroutine ile çocukları tamamlanana kadar ana thread'i bloke eder. Uygulama kodunda genellikle yaşam döngüsüne bağlı bir scope'tan veya mevcut bir suspend çağrısından başlanmalıdır; istek ya da arayüz kodunun içine `runBlocking` yerleştirilmemelidir.

```kotlin filename="Main.kt"
import kotlinx.coroutines.runBlocking

fun main() = runBlocking {
    val reading = readTemperature("kitchen")
    println("Single reading: $reading")
}
```

## 🛠️ Adım 3: Eşzamanlı İşleri Tek Bir Scope'ta Tutma

Birbirinden bağımsız iki istek eşzamanlı çalışabilir; yine de yaşam süreleri onları başlatan üst işleme bağlı olmalıdır. `coroutineScope` çocuklarının tamamlanmasını bekler ve iptali iletir; bir çocuk başarısız olursa kardeşleri de iptal edilir. `async` builder'ı bir `Deferred` döndürür, `await()` ise sonucu alır. Bu, başıboş arka plan işi değil, structured concurrency yaklaşımıdır.

`Dashboard.kt` dosyasını ekleyin. Her iki okuma da sonuçlardan biri beklenmeden önce başlatılır. İkinci işlem önce tamamlansa bile sonuç listesi mutfak-sonra-ofis sırasını korur.

```kotlin filename="Dashboard.kt"
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope

suspend fun loadDashboard(): List<Reading> = coroutineScope {
    val kitchen = async { readTemperature("kitchen") }
    val office = async { readTemperature("office") }
    listOf(kitchen.await(), office.await())
}
```

İhtiyaç duyduğunuz en dar scope'u tercih edin. `coroutineScope` yerine `GlobalScope` kullanmayın: ayrılmış işler çağıranın iptal ve tamamlanma sınırını kaybeder. Ayrıca sonuçları birbirine bağlı iki işlemi ayrı coroutine'lerde çalıştırmayın; böyle bir durumda işleri sıralı tutmak bağımlılığı görünür kılar.

## 🛠️ Adım 4: Güncellemeleri Soğuk Bir Flow Olarak Modelleme

`Flow`, oluşturulduğu anda başlayan bir arka plan kuyruğu değil, asenkron değerlerin tanımıdır. `flow` builder'ı her toplamada bloğunu çalıştırır; `emit` de aşağı akışa tek bir değer gönderir. Soğuk akış modelini, operatörleri ve iptali [resmî Flow rehberinde](https://kotlinlang.org/docs/flow.html) bulabilirsiniz.

`TemperatureFlow.kt` dosyasını oluşturun. `finally` bloğu üst akışın yaşam döngüsünü görünür kılar. Aşağı akıştaki bir operatör toplamayı erken bitirdiğinde flow iptal edilir ve temizlik kodu yine çalışır.

```kotlin filename="TemperatureFlow.kt"
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

fun temperatureUpdates(room: String): Flow<Reading> = flow {
    try {
        for (celsius in listOf(20.0, 20.5, 21.0, 21.5)) {
            delay(100)
            println("source: $room=$celsius")
            emit(Reading(room, celsius))
        }
    } finally {
        println("source closed")
    }
}
```

Üretici sıralı çalışır; her `emit` için ayrıca coroutine başlatmaya gerek yoktur. `filter` gibi operatörler değerleri dönüştürürken sahiplik kuralını değiştirmez. Toplayıcı kendi üst scope'u tarafından da iptal edilebilir; iptal, işbirliğine açık üreticinin durup kaynaklarını bırakabilmesi için yukarı taşınır. Temizlik için `finally` kullanın; her `Throwable` değerini yakalayıp devam ederek iptali yutmayın.

## 🧪 Adım 5: Toplama, Doğrulama ve İptali Gözlemleme

Önceki `Main.kt` dosyasını aşağıdaki tam sürümle değiştirin. Kod, eşzamanlı iki sonucu doğrular; henüz toplanmayan bir flow oluşturur, `20.5` altındaki ölçümleri eler ve iki eşleşme sonrasında `take(2)` ile durur. `take`, sınırına ulaştığında toplamayı bitirir ve üst akışı iptal eder. Bu nedenle kaynak temizleme mesajı son kontrolden önce görünür.

```kotlin filename="Main.kt"
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.runBlocking

fun main() = runBlocking {
    val dashboard = loadDashboard()
    val expected = listOf(
        Reading("kitchen", 21.5),
        Reading("office", 20.0),
    )
    check(dashboard == expected) { "Dashboard readings did not match" }
    println("Dashboard validated: $dashboard")

    val updates = temperatureUpdates("kitchen")
    println("Flow created; collection has not started")
    updates
        .filter { it.celsius >= 20.5 }
        .take(2)
        .collect { reading ->
            println("collector: ${reading.room}=${reading.celsius} C")
        }

    println("All checks passed.")
}
```

Projeyi kök dizininden çalıştırın. Ölçümler ve sıralama belirlenebilirdir; doğruluk kontrolüne scheduler veya makine hızını dahil etmemek için geçen süreyi doğrulamıyoruz.

```bash
./gradlew run
```

Beklenen çıktı:

```text
Dashboard validated: [Reading(room=kitchen, celsius=21.5), Reading(room=office, celsius=20.0)]
Flow created; collection has not started
source: kitchen=20.0
source: kitchen=20.5
collector: kitchen=20.5 C
source: kitchen=21.0
collector: kitchen=21.0 C
source closed
All checks passed.
```

İlk kaynak satırı ancak `collect` başladıktan sonra görünür. `20.0` değeri üst akışta yayınlanır ama `filter` tarafından elenir; sonraki iki değer toplayıcıya ulaşır ve `take(2)`, `21.5` değerinden önce toplamayı bitirir. Pano kontrolü başarısızsa oda eşlemesini ve `Dashboard.kt` ile `Sensors.kt` dosyalarının aynı source set içinde olduğunu doğrulayın. Derleyici coroutine referanslarını bulamıyorsa Gradle'ın bağımlılığı indirdiğini kontrol edin ve Gradle projesini yenileyin.

---

## 🏁 Sonuç

Pano, istek işlerini `coroutineScope` içinde tutar, bağımsız sonuçları `async`/`await` ile sunar ve güncellemeleri çalışmayı ve iptali toplayıcının yönettiği soğuk bir `Flow` olarak modeller. Sonraki adımda belirlenebilir üreticiyi gerçek repository veya sensör API'nizle değiştirin; akışı uzun ömürlü bir uygulama yaşam döngüsüne bağlamadan önce hata, iptal ve boş akış senaryoları için testler ekleyin.
