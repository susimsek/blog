---
title: 'Kafka Consumer Group ve Offset’leri'
publishedDate: '2026-09-18'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Yerel Kafka topic’i oluşturun, kayıtları bir group ile tüketin, commit edilmiş offset ve lag değerlerini inceleyip reset işlemini önce önizleyin.'
thumbnail: '/images/kafka-consumer-groups-offsets-thumbnail.webp'
topics:
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
  - id: 'messaging'
    name: 'Mesajlaşma'
    color: 'brown'
---

Kafka kayıtları bölümlenmiş log’larda saklar; bir consumer group bu partition’ları okumak için işi paylaşır. Bir group’u güvenle işletmek için hangi üyenin hangi partition’ı aldığını ve offset’in tamamlanmış iş hakkında ne söylediğini bilmek gerekir. Bu eğitimde birkaç kaydı yerel bir topic’te izleyip group ilerlemesini kontrol edeceğiz.

## 🌟 Neler Öğreneceksiniz

Üç partition’lı bir topic oluşturacak, kayıtları tek bir group ile tüketecek, group offset’lerini ve lag değerlerini inceleyecek, uygulamadan önce reset işlemini önizleyeceksiniz. Örnekler `localhost:9092` adresindeki yerel broker’a bağlanan Kafka komut satırı araçlarını kullanır.

## 📋 Gereksinimler

- `localhost:9092` adresinden erişilebilen yerel Kafka broker’ı.
- `PATH` üzerinde kullanılabilir Kafka komut satırı araçları.
- Topic, partition ve kabuk komutları hakkında temel bilgi.

## 🛠️ Adım 1: Topic Oluşturup Kayıt Üretin

Partition sıralı bir log’dur; farklı partition’lar tek bir genel sıralamayı paylaşmaz. Bu yerel örnek üç partition ve tek broker alıştırması için uygun olan bir replication factor kullanır; üretim kümesi için uygun değildir.

```bash
kafka-topics.sh --bootstrap-server localhost:9092 \
  --create --topic orders --partitions 3 --replication-factor 1

printf '%s\n' \
  '{"orderId":"o-101"}' \
  '{"orderId":"o-102"}' \
  '{"orderId":"o-103"}' \
  | kafka-console-producer.sh \
      --bootstrap-server localhost:9092 \
      --topic orders
```

Topic komutu `orders` oluşturulduğunu bildirmeli, producer da hata vermeden tamamlanmalıdır. Key verilmediğinde producer partition’ı kendisi seçer; bu kayıtların giriş sırasından iş açısından anlamlı bir genel sıra çıkarmayın.

## ▶️ Adım 2: Kayıtları Bir Group Olarak Tüketin

Group ID, Kafka’ya bu consumer’ların ilerleme bilgisini ortak kullandığını söyler. İlk çalıştırmada yeni bir group ve `--from-beginning` kullanılır; böylece group’un henüz commit edilmiş konumu yoksa topic’te önceden bulunan kayıtlar okunabilir.

```bash
kafka-console-consumer.sh \
  --bootstrap-server localhost:9092 \
  --topic orders \
  --group billing-v1 \
  --from-beginning \
  --max-messages 3
```

Üretilmiş her kayıt için bir tane olmak üzere üç JSON satırı bekleyin. Aynı group ID ile ikinci bir consumer çalıştırıldığında Kafka partition’ları etkin üyeler arasında dağıtır. Bir group içinde her partition aynı anda en fazla bir üyeye atanır; group’ta partition’dan fazla consumer varsa bazıları boşta kalabilir. Farklı group ID kendi ilerlemesini tutar ve aynı kayıtları bağımsız okuyabilir.

## 🛠️ Adım 3: Offset ve Lag Değerlerini İnceleyin

Consumer çıktıktan sonra group’u açıklayarak topic ve partition başına konumunu görün. Consumer çalışırken de üyeleri ve partition bilgilerini raporladığı için bu komut kullanılabilir.

```bash
kafka-consumer-groups.sh \
  --bootstrap-server localhost:9092 \
  --describe \
  --group billing-v1
```

Çıktıda her partition için commit edilmiş mevcut offset ile log’un son offset’i bulunur. Aralarındaki fark offset lag’dir; mutlaka işlenecek kayıt sayısına eşit değildir. Compaction ve transaction kayıtları, consumer’ın gördüğü offset’lerde boşluklar oluşturabilir. Offset’ler iş kaydı kimliğini değil, log içindeki konumu belirtir; commit edilmiş bir offset genellikle group’un sonraki okuyacağı konumu gösterir. Group boşsa veya henüz offset commit edilmemişse eksik satırdan sonuç çıkarmadan önce group durumunu inceleyin.

## 🛠️ Adım 4: Offset Reset İşlemini Önizleyin

Group offset’ini resetlemek kayıtları silmez; consumer’ın nereden devam edeceğini değiştirir. Önce group’taki tüm consumer’ları durdurun. Kafka reset komutu varsayılan olarak değişikliği önizler; `--execute` ise uygular.

```bash
kafka-consumer-groups.sh \
  --bootstrap-server localhost:9092 \
  --group billing-v1 \
  --topic orders \
  --reset-offsets \
  --to-earliest

# Önizlemeyi inceleyip group'un kapalı olduğunu doğruladıktan sonra uygulayın.
kafka-consumer-groups.sh \
  --bootstrap-server localhost:9092 \
  --group billing-v1 \
  --topic orders \
  --reset-offsets \
  --to-earliest \
  --execute
```

:::warning
Önizleme, etkilenen her partition için yeni konumu listelemelidir. Saklanan en eski offset’e resetlemek iş etkilerini yeniden oynatabilir. Bu nedenle sonraki yazımların idempotent olduğunu ve istenen kayıtların hâlâ retention süresinde bulunduğunu doğrulayın. [Kafka belgeleri](https://kafka.apache.org/documentation/), consumer group inceleme ve offset yönetimini açıklar.
:::

## 🛠️ Adım 5: İşleme ve Commit Sınırını Belirleyin

Offset consumer ilerlemesini kaydeder; veritabanı yazımını veya harici API çağrısını atomik olarak commit etmez. Consumer veritabanına yazıp offset’i commit etmeden durursa Kafka kaydı yeniden iletebilir. Önce offset’i commit edip sonra yazımdan önce durursa iş etkisi kaybolabilir.

Veritabanı kullanan bir consumer’da iş değişikliğini ve yinelenen kayıtları tanıyan bir deduplication kaydını aynı veritabanı transaction’ında commit edin, ardından Kafka kaydını onaylayın. Harici etkiler için karşı sistemin idempotency mekanizmasını veya outbox akışını kullanın. Group rebalance’lerini olağan durum olarak ele alın: sahiplik bırakılmadan önce devam eden işi tamamlayın ya da güvenle iptal edin; yalnızca toplam lag’i değil partition başına lag’i de izleyin.

---

## 🏁 Sonuç

Consumer group partition sahipliğini paylaşır ve ilerlemeyi offset’lerle saklar; lag ise her partition’ın ne kadar geride olduğunu gösterir. Üretime geçmeden önce gerçekçi kayıtlarla yeniden başlama ve rebalance senaryolarını test edin, sonraki iş etkilerini idempotent yapın ve operasyonel offset resetlerinde önizleme ile onay şartı koyun.
