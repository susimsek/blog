---
title: 'Java’da Hata Yönetimi: Özel Exception ve try-with-resources'
publishedDate: '2026-10-13'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Checked özel exception ve try-with-resources ile envanter satırlarını içe aktarın; hatalı girdiyi dosya erişim sorunlarından ayırın.'
thumbnail: '/images/java-exception-handling-resources-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
---

Dosya içe aktarımı farklı nedenlerle başarısız olabilir: dosya okunamıyor olabilir veya bir satır uygulamanın biçim kuralını karşılamayabilir. Bu yazıda özel bir checked exception ile bu hataları ayıracak, `try-with-resources` ile okuyucunun güvenilir biçimde kapanmasını sağlayacağız.

## 🌟 Ne Oluşturacağız?

İçe aktarıcı, `sku,quantity` satırlarından oluşan CSV benzeri bir dosyayı okuyup miktarları SKU anahtarlı olarak döndürecek. Geçersiz sütunlar, miktarlar ve yinelenen SKU’lar `InvalidImportException`; işletim sistemi kaynaklı dosya sorunları ise `IOException` olacak.

Bu ayrım çağırana işe yarar seçenekler verir. Eksik bir dosyayı hatalı kullanıcı verisi gibi göstermeden satır numaralı doğrulama mesajı sunabilir.

## 📋 Gereksinimler

- JDK 17 veya üzeri ve bir terminal.
- Metotlar, exception’lar ve metin dosyaları hakkında temel bilgi.

## 🛠️ Adım 1: İçe Aktarıcıyı ve Özel Exception’ı Tanımlama

Programı `ImportDemo.java` adıyla kaydedin. Checked exception, `Exception` sınıfını genişletir; bu nedenle çağıranların onu yakalaması veya bildirmesi gerekir. İkinci constructor, sayı ayrıştırma hatasını neden olarak saklar.

```java filename="ImportDemo.java"
import java.io.BufferedReader;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

class InvalidImportException extends Exception {
    InvalidImportException(String message) {
        super(message);
    }

    InvalidImportException(String message, Throwable cause) {
        super(message, cause);
    }
}

public class ImportDemo {
    public static Map<String, Integer> load(Path path)
            throws IOException, InvalidImportException {
        Map<String, Integer> quantities = new LinkedHashMap<>();

        try (BufferedReader reader = Files.newBufferedReader(path)) {
            String line;
            int lineNumber = 0;

            while ((line = reader.readLine()) != null) {
                lineNumber++;
                if (line.isBlank()) {
                    continue;
                }

                String[] columns = line.split(",", -1);
                if (columns.length != 2 || columns[0].isBlank()) {
                    throw new InvalidImportException(
                        "Line " + lineNumber + ": expected SKU,quantity"
                    );
                }

                String sku = columns[0].trim();
                int quantity;
                try {
                    quantity = Integer.parseInt(columns[1].trim());
                } catch (NumberFormatException cause) {
                    throw new InvalidImportException(
                        "Line " + lineNumber + ": quantity must be an integer",
                        cause
                    );
                }

                if (quantity < 0) {
                    throw new InvalidImportException(
                        "Line " + lineNumber + ": quantity cannot be negative"
                    );
                }
                if (quantities.putIfAbsent(sku, quantity) != null) {
                    throw new InvalidImportException(
                        "Line " + lineNumber + ": duplicate SKU " + sku
                    );
                }
            }
        }

        return Collections.unmodifiableMap(new LinkedHashMap<>(quantities));
    }

    public static void main(String[] args) {
        Path path = args.length == 0 ? Path.of("inventory.csv") : Path.of(args[0]);
        try {
            System.out.println(load(path));
        } catch (InvalidImportException exception) {
            System.err.println("Import failed: " + exception.getMessage());
        } catch (IOException exception) {
            System.err.println("Cannot read file: " + exception.getMessage());
        }
    }
}
```

Okuyucu `try` parantezleri içinde tanımlanır. Java, blok tamamlanınca ve ayrıştırma exception fırlattığında da onu kapatır. Döndürülen değiştirilemez kopya, çağıran tarafın sonuç haritasını değiştirmesini de engeller.

## 🛠️ Adım 2: Geçerli Bir Girdi Dosyası Hazırlama

`ImportDemo.java` dosyasının yanına `inventory.csv` oluşturun. Boş olmayan her satırda virgülle ayrılmış bir SKU ve negatif olmayan bir tam sayı bulunmalıdır.

```csv filename="inventory.csv"
KB-1,8
CB-2,20
MS-3,4
```

İçe aktarıcıyı derleyip çalıştırın:

```bash
javac ImportDemo.java
java ImportDemo inventory.csv
```

Beklenen çıktı:

```text
{KB-1=8, CB-2=20, MS-3=4}
```

`LinkedHashMap`, yazdırılan sıranın dosyayla eşleşmesini sağlar. Okuyucu başarıyla kapandıktan sonra sonuç değiştirilemez bir kopyaya dönüştürülür.

## 🧪 Adım 3: Hata Yollarını Doğrulama

`CB-2,20` satırını `CB-2,many` olarak değiştirip komutu yeniden çalıştırın. Program `Import failed: Line 2: quantity must be an integer` mesajını verir. Temel `NumberFormatException`, loglama veya tanılama için neden olarak korunur.

Şimdi olmayan bir dosya yolu verin. Satır doğrulama mesajı yerine `Cannot read file` görmelisiniz. Checked özel exception, kurtarılabilir girdi sorununu; `IOException` ise kaynağı okuma hatasını temsil eder. Uygulama düzeltilmiş veri istemeye, yeniden denemeye veya operatöre bildirim göndermeye karar verirken bu kategorileri ayrı tutun.

---

## 🏁 Sonuç

İçe aktarıcı alan doğrulamasını checked exception ile, dosya erişimini I/O hatasıyla bildirir; okuyucunun yaşam döngüsünü `try-with-resources` yönetir. Üretimde kullanmadan önce dosya ve satır sayısı sınırı koyun, CSV kaçış kurallarını belirleyin; hatalı satırlar, yinelenen SKU’lar ve okunamayan yollar için test ekleyin.
