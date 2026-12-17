---
title: 'Generate a PDF Report with Java and PDFBox'
publishedDate: '2026-11-18'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Create and verify a paginated PDF report in Java with Apache PDFBox and an embedded Unicode font.'
thumbnail: '/images/java-pdf-report-generation-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'beginner-guide'
    name: 'Beginner Guide'
    color: 'pink'
---

A PDF report needs more than a file extension: text must fit on a page, fonts must contain the characters you use, and resources must be closed. This example creates a small inventory report with Apache PDFBox and checks the saved document.

## 🌟 What You'll Build

The program writes 45 sample rows across two A4 pages, repeats the heading, and displays the total quantity on the last page. It embeds a subset of a TrueType font so Turkish characters can be displayed without relying on fonts installed on the reader's machine. PDFBox draws at explicit coordinates; it does not automatically lay out this report or wrap its text.

## 📋 Prerequisites

- JDK 17 or later, Maven 3.9, and a terminal with internet access to Maven Central.
- A licensed TrueType `.ttf` font that contains the example's Turkish characters, such as DejaVu Sans. Check the font's license before distributing it in a PDF. This example uses a local font and does not download one.
- Basic Java and Maven knowledge. The commands below use a Unix-like shell and run in a new, empty directory.

## 🛠️ Step 1: Set Up the Project

Create a directory named `pdf-report`, enter it, and create `src/main/java/example`. Put this file at `pom.xml`:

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

PDFBox and its transitive dependencies are resolved by Maven. See the [PDFBox getting-started guide](https://pdfbox.apache.org/3.0/getting-started.html) and [Exec Maven Plugin usage](https://www.mojohaus.org/exec-maven-plugin/usage.html) for their configuration.

## 🛠️ Step 2: Write and Verify the Report

Create `src/main/java/example/PdfReport.java` with the complete program below. The input font is supplied as an argument; the output is the fixed path `report.pdf` in the working directory.

> [!WARNING]
> An existing `report.pdf` will be overwritten.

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

Each page gets its own content stream, which closes before the document is saved. The document and verification reader also close through try-with-resources. The font must contain every character passed to `showText`; a missing glyph causes an error. The width and bottom-margin checks reject lines that do not fit rather than silently clipping them. The fixed row count and short sample strings make this layout predictable; arbitrary data would need wrapping and dynamic page breaks.

## ▶️ Step 3: Run and Inspect

Copy your chosen font to the project directory as `font.ttf`, then run:

```bash
mvn compile exec:java -Dexec.mainClass=example.PdfReport -Dexec.args=font.ttf
```

The final program message should be:

```text
Verified report.pdf: 2 pages, total quantity 1035
```

Open `report.pdf` in a PDF viewer and check that both headings, `Ürün` rows, and the total are visible. The program reopens the file and checks page count and extracted text, but that check does not prove visual layout or PDF accessibility. A font lacking the required glyphs fails during generation; use a font that includes them. Delete the generated output and build files with `rm -rf report.pdf target` when finished. Remove `font.ttf` only if it is the copy you made for this example.

## 🛠️ Step 4: Adapt It Safely

The example uses trusted, fixed data and writes to a local fixed path. For real reports, validate and bound row counts and text lengths, choose fonts with the required glyphs, and implement wrapping and pagination for variable content. Do not allow an untrusted request to choose an arbitrary filesystem path; write to a controlled location with appropriate permissions, avoid exposing sensitive report contents in logs, and delete temporary files according to your retention policy. This sample neither encrypts nor signs its PDF, and it does not demonstrate tagged, accessible PDF output.

---

## 🏁 Conclusion

PDFBox can create a paginated report using explicit coordinates and an embedded font, and reopening the file provides a useful structural check. For production data, add variable-length layout, access controls, and visual and accessibility checks appropriate to your requirements.
