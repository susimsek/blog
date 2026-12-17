---
title: 'Java CompletableFuture ile Paralel İşlemler'
publishedDate: '2026-11-19'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Çalışan bir örnekle bağımsız Java görevlerini birleştirin, hata ve zaman aşımlarını yönetin ve executor kaynağını kapatın.'
thumbnail: '/images/java-completablefuture-parallel-operations-thumbnail.webp'
topics:
  - id: 'java'
    name: 'Java'
    color: 'red'
  - id: 'beginner-guide'
    name: 'Başlangıç Rehberi'
    color: 'pink'
---

Bir yanıt bağımsız işlemlerden gelen verilere ihtiyaç duyduğunda, sonraki işlemi başlatmadan önce her işlemin bitmesini beklemek zaman kaybettirebilir. `CompletableFuture`, işleri ayrı ayrı başlatıp sonuçların nasıl birleştirileceğini tanımlamamızı ve bağımlı işleri zincirde tutmamızı sağlar.

## 🌟 Ne Oluşturacağız?

Bağımsız fiyat ve stok sorgularından bellekte bir sipariş özeti oluşturacak, ardından stok sonucuna bağlı bir etiket alacağız. Eksiksiz program ayrıca bir alternatif değeri ve zaman aşımını kontrol eder. Sorgular simüle edildiği için bu örnek bir birleştirme örneğidir; performans karşılaştırması veya ağ istemcisi değildir.

`supplyAsync` değer üreten bir görev gönderir. `thenCombine` iki başarılı sonucu birleştirir; `thenCompose` kendisi de future döndüren bir işlemi düzleştirir. Bunların hiçbiri bağımlı işleri bağımsız hâle getirmez. Gerçek örtüşme, kullanılabilir executor iş parçacıklarına ve yapılan işe bağlıdır.

## 📋 Gereksinimler

- `java` ve `javac` komutları `PATH` üzerinde bulunan JDK 17 veya üzeri.
- Java metotları, lambda ifadeleri, istisnalar ve temel eşzamanlılık bilgisi. Derleme aracı, harici bağımlılık, kimlik bilgisi veya servis gerekmez.

## 🛠️ Adım 1: Programı Oluşturma

Boş bir çalışma dizininde aşağıdaki kaynak kodun tamamıyla `ParallelOrder.java` dosyasını oluşturun. Değerler sabit ve güvenilirdir; fiyatlar kuruş cinsinden tam sayıdır. Sınırlı kuyruk ve reddetme politikası, sınırsız iş kabul etmek yerine aşırı yükü görünür kılar.

```java filename="ParallelOrder.java"
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

public class ParallelOrder {
    record Summary(int priceCents, int stock, String label) {}

    static CompletableFuture<Summary> loadSummary(ExecutorService executor) {
        CompletableFuture<Integer> price = CompletableFuture.supplyAsync(() -> 1299, executor);
        CompletableFuture<Integer> stock = CompletableFuture.supplyAsync(() -> 3, executor);

        CompletableFuture<String> label = stock.thenCompose(count ->
            CompletableFuture.supplyAsync(() -> count > 0 ? "available" : "sold out", executor)
        );

        return price.thenCombine(stock, (cents, count) -> new Summary(cents, count, ""))
            .thenCombine(label, (partial, text) ->
                new Summary(partial.priceCents(), partial.stock(), text));
    }

    static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    public static void main(String[] args) throws InterruptedException {
        ExecutorService executor = new ThreadPoolExecutor(
            2, 2, 0L, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(16), new ThreadPoolExecutor.AbortPolicy());
        try {
            CompletableFuture<Summary> summary = loadSummary(executor);
            CompletableFuture<String> region = CompletableFuture.supplyAsync(() -> "EU", executor);
            CompletableFuture.allOf(summary, region).join();
            Summary result = summary.join();
            check(result.equals(new Summary(1299, 3, "available")), "Unexpected summary");
            check(region.join().equals("EU"), "Unexpected region");
            System.out.println("Summary: " + result + ", region=" + region.join());

            CompletableFuture<Integer> failed = CompletableFuture.supplyAsync(() -> {
                throw new IllegalStateException("lookup failed");
            }, executor);
            int fallback = failed.exceptionally(error -> 0).join();
            check(fallback == 0, "Fallback failed");
            System.out.println("Fallback stock: " + fallback);

            CompletableFuture<String> pending = new CompletableFuture<>();
            try {
                pending.orTimeout(100, TimeUnit.MILLISECONDS).join();
                throw new AssertionError("Expected timeout");
            } catch (CompletionException error) {
                check(error.getCause() instanceof TimeoutException, "Unexpected failure");
                System.out.println("Timeout observed");
            }
            System.out.println("All checks passed");
        } finally {
            executor.shutdown();
            try {
                if (!executor.awaitTermination(5, TimeUnit.SECONDS)) {
                    executor.shutdownNow();
                    if (!executor.awaitTermination(5, TimeUnit.SECONDS)) {
                        System.err.println("Executor did not terminate");
                    }
                }
            } catch (InterruptedException error) {
                executor.shutdownNow();
                Thread.currentThread().interrupt();
                throw error;
            }
        }
    }
}
```

Herhangi bir sonuç beklenmeden fiyat ve stok görevleri gönderilir. Etiket yalnızca stok başarılı olduktan sonra başlar. `allOf`, hem özet hem de bölge future'larının bitmesini bekler; birleştirilmiş değerler döndürmez, bu yüzden program tamamlandıktan sonra her sonucu okur. İkisinden biri başarısız olursa `join()` kısmi özet üretmek yerine istisna fırlatır. `join()` hataları `CompletionException` ile bildirir ve çağıran iş parçacığını bloklar; aynı sınırlı executor'a ihtiyaç duyan bir görevin içinde değil, uygulama sınırında bekleyin.

## ▶️ Adım 2: Derleme ve Doğrulama

Kaynak dosyanın bulunduğu dizinde şu komutları çalıştırın:

```bash
javac --release 17 ParallelOrder.java
java ParallelOrder
```

Kontroller JVM assertion özelliğini açmadan çalışır. Beklenen çıktı:

```text
Summary: Summary[priceCents=1299, stock=3, label=available], region=EU
Fallback stock: 0
Timeout observed
All checks passed
```

Alternatif değer, gösterim için başarısız bir sorguyu sıfıra dönüştürür. Gerçek bir envanter sisteminde bilinmeyen stok mutlaka sıfır değildir: bu ayrım önemliyse hatayı koruyun veya açık bir erişilemiyor durumu döndürün. `exceptionally`, iptal dâhil istisnai tamamlanmayı görür; kayıt tutmadan veya bilinçli bir kurtarma politikası olmadan hataları gizlemeyin.

## 🧪 Adım 3: Zaman Aşımı ve Kaynak Sınırlarını Anlama

> [!WARNING]
> Bekleyen future normal olarak hiç tamamlanmadığı için `orTimeout`, sürenin sonunda aynı future'ı istisnayla tamamlar. `CompletableFuture` üzerinde zaman aşımı veya `cancel(true)`, alttaki işin duracağını ya da iş parçacığının kesileceğini **garanti etmez**. Gerçek HTTP istemcisinde, veritabanı sürücüsünde veya diğer işlemde de zaman aşımı ve iptali yapılandırın; iş durana kadar executor'ı açık tutun. `allOf`, bir giriş başarısız olduğunda bile tüm girişleri bekler ve diğerlerini otomatik iptal etmez.

Örnek kendi executor'ına sahiptir; `finally` içinde kapatır, tamamlanmasını bekler ve gerekirse kesinti ister. Kesinti iş birliğine bağlıdır: kod ve harici istemciler buna yanıt vermelidir. Paylaşılan bir uygulama executor'ını ise uygulama kapanırken sahibi kapatmalıdır. Açık bir executor verilmediğinde async metotlar genellikle ortak fork-join havuzunu kullanır; async olmayan devam işlemleri tamamlayan iş parçacığında veya başka bir çağıranda çalışabilir. Bloklayan işler için uygun bir executor kullanın, iş parçacıklarını ve kuyruğu bağımlı sistemlerin kapasitesine göre boyutlandırın ve yük altında iş gönderirken `RejectedExecutionException` hatasını yönetin.

Gerçek girdiler için kimlikleri doğrulayın, istek ve eşzamanlılık sınırları uygulayın. Kimlik bilgilerini kaynak koddan ve kayıtlardan uzak tutun, kimlik doğrulamalı şifreli bağlantılar kullanın ve iç istisna ayrıntılarını çağıranlara göstermeyin. Bu küçük bellek içi örnekten hızlanma sonucu çıkarmayın; havuz boyutu seçmeden önce gerçekçi iş yüklerini ve bağımlı sistem sınırlarını ölçün.

İşiniz bittiğinde örnek dosyalarını kaldırın:

```bash
rm -f ParallelOrder.java ParallelOrder*.class
```

---

## 🏁 Sonuç

`CompletableFuture`, gönderimler arasında sırayla beklemeden bağımsız görevleri birleştirebilir ve bağımlı görevleri zincirleyebilir. Bu örnek bellek içi değerler kullanır; gerçek servisler için işlem düzeyinde zaman aşımları, açık bir hata politikası, kapasite sınırları ve yaşam döngüsü yönetimi gerekir.

API ayrıntıları için Oracle'ın [CompletableFuture belgelerine](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/CompletableFuture.html) ve [ExecutorService belgelerine](https://docs.oracle.com/en/java/javase/17/docs/api/java.base/java/util/concurrent/ExecutorService.html) bakın.
