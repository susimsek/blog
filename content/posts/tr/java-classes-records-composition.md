---
title: 'Java’da Sınıflar ve Nesneler: Constructor, Record ve Composition'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Java class ve record türleriyle küçük bir alışveriş sepeti modelleyin; constructor ve composition kullanarak geçersiz verinin modele girmesini önleyin.'
thumbnail: '/images/java-classes-records-composition-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Java’da nesneleri temsil etmenin birden fazla yolu vardır. Davranış veya zaman içinde değişen durum taşıyan nesneler için class; kimliği verisinden gelen değerler için record kullanışlıdır. Bu yazıda ikisini küçük bir alışveriş sepetinde bir araya getireceğiz.

## 🌟 Ne Oluşturacağız?

Örnekte ürünleri ve sepet satırlarını record ile, satırları tutup toplamı hesaplayan `ShoppingCart` nesnesini class ile modelleyeceğiz. Sepet, başka nesnelerden miras almak yerine küçük nesnelerden oluşacak.

Constructor’lar nesneler oluşturulurken değerleri doğrulayacak. Böylece kontroller, korudukları verinin yanında kalacak ve sepet sonradan imkânsız miktarlarla uğraşmayacak.

## 📋 Gereksinimler

- Java record desteği için JDK 17 veya üzeri.
- Java değişkenleri, metotları ve `new` hakkında temel bilgi.

## 🛠️ Adım 1: Değerleri ve Kurallarını Tanımlama

`OrderDemo.java` dosyasını oluşturun. Kısa constructor’lar record bileşenlerini doğrular; gövde başarıyla tamamlandıktan sonra Java bileşenleri atar. Fiyatlarda ikili kayan nokta aritmetiği yerine `BigDecimal` kullanılır.

```java filename="OrderDemo.java"
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

record Product(String sku, String name, BigDecimal unitPrice) {
    Product {
        Objects.requireNonNull(sku, "sku");
        Objects.requireNonNull(name, "name");
        Objects.requireNonNull(unitPrice, "unitPrice");
        if (sku.isBlank() || name.isBlank()) {
            throw new IllegalArgumentException("SKU and name are required");
        }
        if (unitPrice.signum() < 0) {
            throw new IllegalArgumentException("Price cannot be negative");
        }
    }
}

record CartLine(Product product, int quantity) {
    CartLine {
        Objects.requireNonNull(product, "product");
        if (quantity <= 0) {
            throw new IllegalArgumentException("Quantity must be positive");
        }
    }

    BigDecimal lineTotal() {
        return product.unitPrice().multiply(BigDecimal.valueOf(quantity));
    }
}

final class ShoppingCart {
    private final List<CartLine> lines = new ArrayList<>();

    public void add(Product product, int quantity) {
        lines.add(new CartLine(product, quantity));
    }

    public List<CartLine> lines() {
        return List.copyOf(lines);
    }

    public BigDecimal total() {
        return lines.stream()
            .map(CartLine::lineTotal)
            .reduce(BigDecimal.ZERO, BigDecimal::add);
    }
}

public class OrderDemo {
    public static void main(String[] args) {
        ShoppingCart cart = new ShoppingCart();
        cart.add(new Product("BOOK-1", "Java Primer", new BigDecimal("29.90")), 2);
        cart.add(new Product("MUG-2", "Coffee Mug", new BigDecimal("8.50")), 1);

        System.out.println("Lines: " + cart.lines().size());
        System.out.println("Total: " + cart.total().toPlainString());
    }
}
```

Record’lar `product.unitPrice()` gibi erişim metotlarını üretir; ayrıca veriye dayalı `equals` ve `toString` davranışı sağlar. Değişmezlikleri yüzeyseldir: bu örnekte bileşenler `String` ve değişmez `BigDecimal` olduğu için güvenlidir. Değiştirilebilir liste içeren bir record ise savunmacı kopyalama gerektirir.

## ▶️ Adım 2: Derleme ve Sonucu İnceleme

Programı bulunduğu dizinde derleyip çalıştırın. İki ürünün toplamı `2 × 29.90 + 8.50` olduğundan çıktı iki satır ve `68.30` toplamı göstermelidir.

```bash
javac OrderDemo.java
java OrderDemo
```

```text
Lines: 2
Total: 68.30
```

Miktarı sıfır yapmayı deneyin. `CartLine`, geçersiz satır sepete eklenmeden önce `IllegalArgumentException` fırlatır. Bu constructor doğrulamasıdır: nesne ya geçerli durumda oluşturulur ya da hiç oluşturulmaz.

## 🛠️ Adım 3: Sepet için Composition Kullanma

`ShoppingCart`, `CartLine` nesnelerinden oluşan bir listeye sahiptir; her satır da bir `Product` içerir. Bu ilişki composition’dır: sepet `Product` sınıfından türemek veya ürün alanlarını kopyalamak yerine fiyat hesabını satırlarına bırakır.

`lines()` metodu `List.copyOf` ile anlık bir kopya döndürür; böylece çağıranlar dönen liste üzerinden sepeti değiştiremez. Sepet, `add` metodu üzerinden değiştirilebilir kalır. Bu ayrımı bilinçli yapın: basit değerler için record, kontrollü durum değişikliği veya davranış gerektiğinde class seçin.

## 🧪 Adım 4: Sınır Durumlarını Denetleme

Üç durumu kontrol edin: negatif ürün fiyatı, sıfır miktar ve boş sepet. İlk ikisi constructor’lar tarafından reddedilmeli; `reduce` işlemi `BigDecimal.ZERO` ile başladığı için boş sepet `0` toplamını vermelidir.

Bu kontroller örneği anlamak için yararlıdır; üretim kodu ayrıca yuvarlama, para birimi ve sepet güncellemeleri için test gerektirir. `BigDecimal` ikili kayan nokta sürprizlerini önler, ancak para biriminin basamak sayısını veya vergi politikasını belirlemez.

---

## 🏁 Sonuç

Doğrulanmış değerler için record, kontrollü değişebilir davranış için class kullanıyoruz; composition da bunları kalıtım hiyerarşisi olmadan birleştiriyor. Üretime geçmeden önce para birimi ve yuvarlama kurallarını açıkça belirleyin; fiyat sınırları, miktar güncellemeleri ve sepet thread’ler arasında paylaşılabiliyorsa eşzamanlı erişim için test yazın.
