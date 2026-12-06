---
title: 'Java Error Handling: Custom Exceptions and try-with-resources'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Import inventory rows with a checked custom exception and try-with-resources, then distinguish malformed input from file access failures.'
thumbnail: '/images/java-exception-handling-resources-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
---

File imports can fail for different reasons: a path may be unreadable, or a row may violate the application’s format. This tutorial separates those failures with a custom checked exception and lets `try-with-resources` close the reader reliably.

## 🌟 What You'll Build

The importer reads a CSV-like file containing `sku,quantity` rows and returns quantities keyed by SKU. Invalid columns, quantities, and duplicate SKUs become `InvalidImportException`; operating-system file errors remain `IOException`.

That distinction gives callers actionable choices. They can show a row-specific validation message without misreporting a missing file as bad user data.

## 📋 Prerequisites

- JDK 17 or newer and a terminal.
- Basic familiarity with methods, exceptions, and text files.

## 🛠️ Step 1: Define the Importer and Custom Exception

Save the program as `ImportDemo.java`. The checked exception extends `Exception`, so callers must catch it or declare it. Its second constructor preserves the original number-parsing failure as the cause.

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

The reader is declared inside the `try` parentheses. Java closes it after the block finishes, including when parsing throws. The returned unmodifiable copy also prevents callers from changing the import result through the returned map.

## 🛠️ Step 2: Prepare a Valid Input File

Create `inventory.csv` beside `ImportDemo.java`. Each nonblank line must contain exactly one SKU and one non-negative integer quantity, separated by a comma.

```csv filename="inventory.csv"
KB-1,8
CB-2,20
MS-3,4
```

Compile and run the importer:

```bash
javac ImportDemo.java
java ImportDemo inventory.csv
```

Expected output:

```text
{KB-1=8, CB-2=20, MS-3=4}
```

The `LinkedHashMap` makes the printed order match the file. The result is wrapped in an unmodifiable copy after the reader closes successfully.

## 🧪 Step 3: Verify Error Paths

Change `CB-2,20` to `CB-2,many` and rerun the command. The program reports `Import failed: Line 2: quantity must be an integer`. The underlying `NumberFormatException` remains available as the cause for logs or diagnostics.

Now pass a nonexistent file path. You should see `Cannot read file` rather than a row validation message. The checked custom exception represents a recoverable input problem; `IOException` represents a failure to read the source. Keep these categories distinct when your application decides whether to ask for corrected data, retry, or alert an operator.

---

## 🏁 Conclusion

The importer reports domain validation with a checked exception and treats file access as an I/O failure; `try-with-resources` owns the reader lifecycle. Before production use, cap file size and row count, define CSV escaping rules, and add tests for malformed rows, duplicate SKUs, and unreadable paths.
