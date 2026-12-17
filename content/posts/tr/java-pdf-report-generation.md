---
title: 'Java ve PDFBox ile PDF Raporu Oluşturma'
publishedDate: '2026-11-18'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Apache PDFBox ve gömülü bir Unicode yazı tipi kullanarak Java ile sayfalı bir PDF raporu oluşturun ve doğrulayın.'
thumbnail: '/images/java-pdf-report-generation-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

PDF raporu oluşturmak dosya uzantısını seçmekten fazlasını gerektirir: metin sayfaya sığmalı, yazı tipi kullanılan karakterleri içermeli ve kaynaklar kapatılmalıdır. Bu örnekte Apache PDFBox ile küçük bir envanter raporu oluşturup kaydedilen belgeyi kontrol edeceğiz.

## 🌟 Ne Oluşturacağız?

Program 45 örnek satırı iki A4 sayfasına yazacak, başlığı her sayfada tekrarlayacak ve son sayfada toplam miktarı gösterecek. Türkçe karakterlerin okuyucunun bilgisayarında yüklü yazı tiplerine bağlı kalmadan görüntülenebilmesi için bir TrueType yazı tipinin kullanılan bölümü belgeye gömülecek. PDFBox bu raporda içeriği belirtilen koordinatlara çizer; yerleşimi veya satır kaydırmayı otomatik yapmaz.

## 📋 Gereksinimler

- JDK 17 veya üzeri, Maven 3.9 ve Maven Central'a internet erişimi olan bir terminal.
- Örnekteki Türkçe karakterleri içeren lisanslı bir TrueType `.ttf` yazı tipi; örneğin DejaVu Sans. Yazı tipini PDF içinde dağıtmadan önce lisansını kontrol edin. Bu örnek yerel bir yazı tipi kullanır ve indirme yapmaz.
- Temel Java ve Maven bilgisi. Aşağıdaki komutlar Unix benzeri bir kabukta, yeni ve boş bir dizinde çalıştırılır.

## 🛠️ Adım 1: Projeyi Hazırlama

`pdf-report` adlı bir dizin oluşturup içine girin ve `src/main/java/example` dizinini oluşturun. Bu dosyayı `pom.xml` konumuna yerleştirin:

```xml filename="pom.xml"
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <groupId>example</groupId>
  <artifactId>pdf-report</artifactId>
  <version>1.0-SNAPSHOT</version>
  <properties>
    <maven.compiler.release>17</maven.compiler.release>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.apache.pdfbox</groupId>
      <artifactId>pdfbox</artifactId>
      <version>3.0.8</version>
    </dependency>
  </dependencies>
  <build>
    <plugins>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-compiler-plugin</artifactId>
        <version>3.13.0</version>
      </plugin>
      <plugin>
        <groupId>org.codehaus.mojo</groupId>
        <artifactId>exec-maven-plugin</artifactId>
        <version>3.6.4</version>
      </plugin>
    </plugins>
  </build>
</project>
```

Maven, PDFBox'ı ve geçişli bağımlılıklarını indirir. Yapılandırma için [PDFBox başlangıç kılavuzuna](https://pdfbox.apache.org/3.0/getting-started.html) ve [Exec Maven Plugin kullanımına](https://www.mojohaus.org/exec-maven-plugin/usage.html) bakabilirsiniz.

## 🛠️ Adım 2: Raporu Yazma ve Doğrulama

`src/main/java/example/PdfReport.java` dosyasını aşağıdaki programın tamamıyla oluşturun. Girdi yazı tipi argüman olarak verilir; çıktı, çalışma dizinindeki sabit `report.pdf` yoludur.

> [!WARNING]
> Mevcut bir `report.pdf` dosyasının üzerine yazılır.

```java filename="src/main/java/example/PdfReport.java"
package example;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType0Font;
import org.apache.pdfbox.text.PDFTextStripper;

public class PdfReport {
    private static final int ROWS_PER_PAGE = 30;
    private static final float LEFT = 50;
    private static final float FONT_SIZE = 12;

    record Item(String name, int quantity) {}

    public static void main(String[] args) throws IOException {
        if (args.length != 1 || !Files.isRegularFile(Path.of(args[0]))) {
            throw new IllegalArgumentException("Pass the path to a readable .ttf font");
        }

        List<Item> items = new ArrayList<>();
        for (int i = 1; i <= 45; i++) {
            items.add(new Item("Ürün " + i, i));
        }
        int total = items.stream().mapToInt(Item::quantity).sum();
        Path output = Path.of("report.pdf");

        try (PDDocument document = new PDDocument()) {
            PDType0Font font = PDType0Font.load(document, Path.of(args[0]).toFile());
            int pages = (items.size() + ROWS_PER_PAGE - 1) / ROWS_PER_PAGE;
            for (int pageIndex = 0; pageIndex < pages; pageIndex++) {
                PDPage page = new PDPage(PDRectangle.A4);
                document.addPage(page);
                try (PDPageContentStream content = new PDPageContentStream(document, page)) {
                    float y = page.getMediaBox().getHeight() - 50;
                    line(content, font, page, "Inventory report - page " + (pageIndex + 1), y);
                    y -= 25;
                    line(content, font, page, "Item / quantity", y);
                    y -= 22;
                    int end = Math.min((pageIndex + 1) * ROWS_PER_PAGE, items.size());
                    for (int i = pageIndex * ROWS_PER_PAGE; i < end; i++) {
                        Item item = items.get(i);
                        line(content, font, page, item.name() + " / " + item.quantity(), y);
                        y -= 20;
                    }
                    if (pageIndex == pages - 1) {
                        line(content, font, page, "Total quantity: " + total, y - 5);
                    }
                }
            }
            document.save(output.toFile());
        }

        try (PDDocument saved = Loader.loadPDF(output.toFile())) {
            String text = new PDFTextStripper().getText(saved);
            if (saved.getNumberOfPages() != 2 || !text.contains("Ürün 45 / 45")
                    || !text.contains("Total quantity: 1035")) {
                throw new IllegalStateException("Report verification failed");
            }
            System.out.println("Verified report.pdf: 2 pages, total quantity 1035");
        }
    }

    private static void line(PDPageContentStream content, PDType0Font font, PDPage page,
                             String text, float y) throws IOException {
        float width = font.getStringWidth(text) / 1000 * FONT_SIZE;
        if (width > page.getMediaBox().getWidth() - 2 * LEFT || y < 50) {
            throw new IllegalArgumentException("Text does not fit on the page: " + text);
        }
        content.beginText();
        content.setFont(font, FONT_SIZE);
        content.newLineAtOffset(LEFT, y);
        content.showText(text);
        content.endText();
    }
}
```

Her sayfanın kendi içerik akışı vardır ve belge kaydedilmeden önce bu akış kapatılır. Belge ve doğrulama için açılan okuyucu da try-with-resources ile kapatılır. Yazı tipi `showText` metoduna verilen her karakteri içermelidir; eksik karakter hata oluşturur. Genişlik ve alt kenar boşluğu kontrolleri sığmayan satırları sessizce kırpmak yerine reddeder. Sabit satır sayısı ve kısa örnek metinler bu yerleşimi öngörülebilir kılar; değişken veriler için satır kaydırma ve dinamik sayfa geçişleri gerekir.

## ▶️ Adım 3: Çalıştırma ve İnceleme

Seçtiğiniz yazı tipini proje dizinine `font.ttf` adıyla kopyalayın, ardından çalıştırın:

```bash
mvn compile exec:java -Dexec.mainClass=example.PdfReport -Dexec.args=font.ttf
```

Programın son mesajı şöyle olmalıdır:

```text
Verified report.pdf: 2 pages, total quantity 1035
```

`report.pdf` dosyasını bir PDF görüntüleyicide açın; iki başlığın, `Ürün` satırlarının ve toplamın görünür olduğunu kontrol edin. Program dosyayı yeniden açarak sayfa sayısını ve çıkarılan metni kontrol eder, ancak bu kontrol görsel yerleşimi veya PDF erişilebilirliğini kanıtlamaz. Gerekli karakterleri içermeyen bir yazı tipi oluşturma sırasında hataya neden olur; karakterleri içeren bir yazı tipi kullanın. İşiniz bittiğinde üretilen çıktı ve derleme dosyalarını `rm -rf report.pdf target` ile silin. `font.ttf` dosyasını yalnızca bu örnek için oluşturduğunuz kopyaysa silin.

## 🛠️ Adım 4: Güvenli Şekilde Uyarlama

Örnek, güvenilir ve sabit veriler kullanır ve yerel, sabit bir yola yazar. Gerçek raporlarda satır sayısını ve metin uzunluklarını doğrulayıp sınırlayın, gerekli karakterleri içeren yazı tipleri seçin ve değişken içerik için satır kaydırma ile sayfalama uygulayın. Güvenilmeyen bir isteğin rastgele bir dosya sistemi yolu seçmesine izin vermeyin; uygun izinlerle kontrol edilen bir konuma yazın, hassas rapor içeriğini günlüklere koymayın ve geçici dosyaları saklama politikanıza göre silin. Bu örnek PDF'i şifrelemez veya imzalamaz ve etiketli, erişilebilir PDF üretimini göstermez.

---

## 🏁 Sonuç

PDFBox ile açık koordinatlar ve gömülü bir yazı tipi kullanarak sayfalı bir rapor oluşturabilir, dosyayı yeniden açarak yapısal bir kontrol yapabilirsiniz. Üretim verileri için gereksinimlerinize uygun değişken uzunluklu yerleşim, erişim kontrolleri ve görsel ve erişilebilirlik kontrolleri ekleyin.
