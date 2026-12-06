---
title: 'Kotlin Extension ve Scope Function’ları: let, apply, also, run'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Nullable girdiyi Kotlin extension ile normalleştirin; let, apply, also ve run fonksiyonlarını alıcı ve dönüş davranışlarına göre kullanın.'
thumbnail: '/images/kotlin-extension-scope-functions-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: 'kotlin'
    name: 'Kotlin'
    color: 'purple'
---

Kotlin extension fonksiyonları, bir türü değiştirmeden ona odaklı bir işlem ekler. Scope function’lar bir nesne üzerinde kısa işlemleri okunabilir kılar; aralarından seçim yaparken lambda’nın ne aldığını ve fonksiyonun ne döndürdüğünü izlemek yeterlidir.

## 🌟 Ne Oluşturacağız?

Nullable bir e-posta metnini normalleştirip profil oluşturacak, profili doğrulayıp yapılandıracak ve son olarak bir etiket biçimlendireceğiz. Örnekte extension fonksiyonu ile `let`, `apply`, `also` ve `run` farklı görevlerde kullanılacak.

Scope function’lar standart kütüphane yardımcılarıdır, özel bir sözdizimi değildir. Yalnızca kodu kısaltmak için zincirlemeyin; her çağrı veri akışını daha anlaşılır kılmalı.

## 📋 Gereksinimler

- Kotlin 1.5 veya üzeri, Kotlin/JVM projesi ya da `kotlinc`.
- Nullable türler, fonksiyonlar ve data class hakkında temel bilgi.

## 🛠️ Adım 1: Küçük Bir Extension Fonksiyonu Ekleme

`ProfileDemo.kt` dosyasını oluşturun. Extension, `String` sınıfından türemeden veya onu düzenlemeden normalleştirme işlemini metin işleminin yanında tutar.

```kotlin filename="ProfileDemo.kt"
data class Profile(var name: String = "", var email: String = "")

fun String.normalizedEmail(): String = trim().lowercase()

fun main() {
    val rawEmail: String? = " ADA@EXAMPLE.COM "

    val profile = rawEmail
        ?.let { email ->
            Profile(name = "Ada", email = email.normalizedEmail())
        }
        ?.apply {
            name = name.trim()
        }
        ?.also { configured ->
            require(configured.email.contains('@'))
            println("Created profile for ${configured.name}")
        }
        ?: error("Email is required")

    val label = profile.run {
        "$name <$email>"
    }
    println(label)
}
```

`normalizedEmail`, `String` üzerinde çağrılır; boşlukları kaldırıp harf biçimini normalleştirir. `let` öncesindeki safe call, lambda’nın yalnızca `rawEmail` null değilken çalışmasını sağlar. Elvis kolu, girdi yoksa açık bir hata verir.

## 🛠️ Adım 2: Scope Function Akışını Okuma

`let` değeri adlandırılmış parametre olarak alır ve lambda sonucunu döndürür; böylece null olmayan e-postayı `Profile` nesnesine dönüştürür. `apply`, profili `this` olarak kullanır ve aynı profili döndürür; nesne yapılandırmak için uygundur. `also`, profili `configured` adıyla verir, kontrol ve ek işlemi yapar, ardından nesneyi değiştirmeden döndürür.

Bu dönüş kuralları zinciri mümkün kılar. Normalleştirilmiş değerde `@` yoksa `require`, `IllegalArgumentException` fırlatır. Gerçek bir uygulamada bu küçük kontrolü eksiksiz e-posta doğrulaması saymak yerine uygulamanın gerçek politikasını kullanın.

## ▶️ Adım 3: Örneği Derleme ve Çalıştırma

IDE üzerinden `main` fonksiyonunu çalıştırın veya dosyayı Kotlin komut satırı derleyicisiyle derleyin:

```bash
kotlinc ProfileDemo.kt -include-runtime -d profile-demo.jar
java -jar profile-demo.jar
```

Beklenen çıktı:

```text
Created profile for Ada
Ada <ada@example.com>
```

`run`, profili lambda alıcısı yapar ve biçimlendirilmiş metni döndürür. `apply`’den farklı olarak lambda sonucunu döndürdüğü için burada `label` hesaplamaya uygundur.

## 🧪 Adım 4: Null ve Doğrulama Yollarını Denetleme

`rawEmail` değerini `null` yapıp yeniden çalıştırın. `let`, `apply` ve `also` blokları atlanır, ardından `error` işlemi `Email is required` mesajını verir. Değeri geri yükleyip girdideki `@` işaretini kaldırın; `require` normalleştirilmiş metni reddeder.

Standart scope function kılavuzu her fonksiyonu alıcı biçimi ve dönüş değeriyle açıklar. Bu ikiliyi aklınızda tutun: nesneyi yapılandırmak için `apply`, nesneyi döndürmesi gereken ek bir işlem için `also`, dönüştürme için `let`, alıcı üzerinden işlem yapıp sonucunu almak için `run` kullanın.

---

## 🏁 Sonuç

Extension, normalleştirme işlemine yeniden kullanılabilir bir ad verir; dört scope function ise nullable dönüşümü, nesne yapılandırmayı, doğrulama yan etkisini ve son hesabı ifade eder. Üretimde kullanmadan önce örnek e-posta kontrolünü belgelenmiş bir doğrulama politikasıyla değiştirin; boşluk, harf biçimi, eksik girdi ve geçersiz adresler için test ekleyin.
