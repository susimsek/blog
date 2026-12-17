---
title: 'Kafka Partition ve Mesaj Sıralaması'
publishedDate: '2026-11-17'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Anahtarlı olayları Kafka partitionlarına yönlendirin, offsetleri inceleyin ve sıralama garantisinin sınırlarını öğrenin.'
thumbnail: '/images/kafka-partitions-message-ordering-thumbnail.webp'
topics:
  - id: 'kafka'
    name: 'Kafka'
    color: 'orange'
---

Bir sipariş oluşturuldu, ödendi ve gönderildi durumlarından geçebilir; bu olayları farklı sırada okumak yanlış bir duruma yol açabilir. Kafka, topic genelinde tek bir sıralama değil, her partition içinde sıralı bir log sağlar. Sabit bir anahtar seçerek ilişkili olayları aynı loga yerleştirebilirsiniz.

## 🌟 Neler Öğreneceksiniz

Üç partitionlı bir topic oluşturacak, sipariş kimliğiyle anahtarlanmış olaylar yayımlayacak ve her kaydın partition ve offset bilgisini inceleyeceksiniz. Ardından Kafka partition logunu sıralı tutsa bile uygulamanın beklediği sırayı bozabilecek producer, consumer ve ölçekleme kararlarını ele alacaksınız.

## 📋 Gereksinimler

- Çalışan Docker daemon'u, `apache/kafka:4.4.0` imajını indirmek için ağ erişimi ve `printf` içeren bir kabuk.
- Boş bir yerel `9092` portu ve `kafka-ordering-demo` adlı mevcut bir container olmaması.
- Topic, producer ve consumer kavramlarına temel aşinalık. Bu alıştırmadaki Kafka araçlarının tamamı container içinde çalışır; yerel Java kurulumu veya uygulama bağımlılığı gerekmez.

:::warning
Bu ortam yalıtılmış, geçici ve tek brokerlı bir laboratuvardır. Düz metin listener kimlik doğrulama veya şifreleme kullanmaz; port yalnızca loopback adresine bağlanır. Ortamı ağa açmayın veya gerçek müşteri verisi kullanmayın. Tek replica, broker arızasına karşı dayanıklılık sağlamaz.
:::

## ▶️ Adım 1: Broker Başlatın ve Topic Oluşturun

[Resmi Kafka imajını](https://kafka.apache.org/quickstart/) başlatın ve topic komutu başarılı olana kadar bekleyin. İlk açılış biraz sürebilir; hazır hale gelmezse `docker logs kafka-ordering-demo` çıktısını inceleyin.

```bash
docker run -d --name kafka-ordering-demo \
  -p 127.0.0.1:9092:9092 apache/kafka:4.4.0

docker exec kafka-ordering-demo /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 --list
```

Broker hazır olduktan sonra bir topic oluşturup inceleyin:

```bash
docker exec kafka-ordering-demo /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 --create \
  --topic ordering-orders --partitions 3 --replication-factor 1

docker exec kafka-ordering-demo /opt/kafka/bin/kafka-topics.sh \
  --bootstrap-server localhost:9092 --describe --topic ordering-orders
```

Çıktıda `PartitionCount: 3` ve `ReplicationFactor: 1` değerlerini kontrol edin. Partition, kayıtların sona eklendiği sıralı bir logdur; offset yalnızca bir partition içindeki konumu belirtir. Bu nedenle partition `0` içindeki `2` offseti ile partition `1` içindeki `2` offseti kronolojik olarak karşılaştırılamaz.

## 🛠️ Adım 2: Anahtarlı Olaylar Yayımlayın

Altı satırın tamamını tek bir producer süreci üzerinden gönderin. Console producer her satırı ilk `:` karakterinden anahtar ve değer olarak ayırır. Bu sürümün varsayılan partitioner'ı, null olmayan serileştirilmiş anahtarı kullanarak partition seçer; örnekte açık partition veya özel partitioner belirtmeyin.

```bash
printf '%s\n' \
  'order-101:created' \
  'order-202:created' \
  'order-101:paid' \
  'order-202:paid' \
  'order-101:shipped' \
  'order-202:shipped' \
  | docker exec -i kafka-ordering-demo /opt/kafka/bin/kafka-console-producer.sh \
      --bootstrap-server localhost:9092 --topic ordering-orders \
      --property parse.key=true --property key.separator=: \
      --producer-property enable.idempotence=true \
      --producer-property acks=all
```

Partition sayısı sabit kaldığında ve anahtar serileştirme ile partition seçimi tutarlı olduğunda, her siparişin olayları aynı partitiona gider. Farklı anahtarlar aynı partitiona eşlenebilir; farklı partitionlara gitmeleri garanti değildir. Null anahtar, anahtar başına bu yönlendirmeyi sağlamaz. Devam etmeden önce producer'ın çıkış durumunu ve hatalarını kontrol edin. Komutu tekrarlarsanız topic'e yeni kayıtlar eklenir; aşağıdaki altı kayıtlık doğrulama artık yeni bir çalıştırmayı temsil etmez.

## 🧪 Adım 3: Partition Sırasını İnceleyin

Altı kaydı baştan okuyun ve her kaydın partition, offset, anahtar ve değerini yazdırın:

```bash
docker exec kafka-ordering-demo /opt/kafka/bin/kafka-console-consumer.sh \
  --bootstrap-server localhost:9092 --topic ordering-orders \
  --from-beginning --max-messages 6 \
  --property print.partition=true --property print.offset=true \
  --property print.key=true
```

Çıktıda altı satır bulunur. Her anahtar için üç satırın aynı partitionda olduğunu ve o partitionda artan offsetlerin `created`, `paid`, ardından `shipped` sırasını gösterdiğini doğrulayın. Partition numaraları ve farklı partitionların çıktıdaki iç içe geçiş sırası sabit değildir; iki anahtar aynı partitionı da paylaşabilir. Komut altı kayıttan sonra durur. Beklemeye devam ederse Ctrl+C ile durdurup producer ve broker loglarını kontrol edin.

Log, kayıtları partitiona eklenme sırasına göre sıralar. Eş zamanlı producer'ların iş sırasını bilmez: iki servis aynı anahtara yazmak için yarışırsa Kafka geliş sırasını kaydeder; bu sıra beklenen iş sırası olmayabilir. Yazıcıları koordine edin veya bir varlık sürümü ekleyerek sırası bozuk olayları uygulamada reddedin ya da uzlaştırın.

## 🛠️ Adım 4: Demo Dışında Sıralamayı Koruyun

- Producer tekrar denemeleri: idempotence açıkken uyumlu tekrar deneme ayarları sıralamayı korur ve producer'ın aynı oturumdaki kendi tekrar denemelerinin oluşturduğu kopyaları önler. Kafka, `acks=all`, sıfırdan büyük `retries` ve en fazla beş `max.in.flight.requests.per.connection` gerektirir. Ayrıntılar [producer yapılandırmasında](https://kafka.apache.org/44/configuration/producer-configs/) yer alır. Yeni bir uygulama seviyesindeki gönderim veya yeni bir producer oturumu bu garantiyle tekilleştirilmez.
- Consumer'lar: bir consumer grubu içinde her partition aynı anda en fazla bir üyeye atanır. Yan etkilerin sırası önemliyse bir partitionın kayıtlarını sırayla işleyin; kayıtları eş zamanlı işçilere dağıtmak tamamlanma sırasını değiştirebilir. Offsetleri yalnızca başarılı işlemeden sonra commit edin ve hata veya rebalance sonrasında tekrar okumaya dayanıklı yan etkiler tasarlayın. Kafka sıralaması tek başına harici bir veritabanında exactly-once işleme sağlamaz.
- Ölçekleme: partition eklemek anahtarın partition eşlemesini değiştirebilir; dolayısıyla aynı anahtarın eski ve yeni olayları farklı partitionlarda bulunup sıra dışı işlenebilir. Sayıyı artırmadan önce yazıcı geçişi ve mevcut kayıtların tüketilmesini veya başka bir açık sıralama stratejisini içeren bir geçiş planlayın. Daha fazla partition, grupta daha fazla üyenin paralel çalışmasına izin verir; ancak yoğun bir anahtar tek partition ile sınırlı kalır.
- Dayanıklılık ve güvenlik: bu tek replicalı laboratuvarda `acks=all` yalnızca eş zamanlı replicasını bekler; bu, production ortamındaki çoğaltılmış dayanıklılığa eşdeğer değildir. Gerçek bir cluster için hata gereksinimlerinize uygun replication ve `min.insync.replicas` seçin, TLS ve kimlik doğrulamayı etkinleştirin ve yetkilendirme ile erişimi sınırlayın. Bir partition sayısının performansı garanti ettiğini varsaymak yerine kendi iş yükünüzde throughput ve gecikmeyi ölçün.

Grup sahipliği ve offsetler için [Kafka Consumer Groups and Offsets](/posts/kafka-consumer-groups-offsets) yazısına ve [Kafka tasarım dokümantasyonuna](https://kafka.apache.org/44/design/design/) bakın.

## 🧪 Adım 5: Temizleyin

Yalnızca bu alıştırma için oluşturulan geçici container'ı kaldırın. Bu işlem container içindeki topic verisini de siler; indirilmiş imajı silmez.

```bash
docker rm -f kafka-ordering-demo
```

---

## 🏁 Sonuç

Her siparişin olaylarını tek bir partitiona yönlendirdiniz ve sıralarını offsetlerle kontrol ettiniz. Gerçek bir sistemde sabit anahtar ve partition eşlemesini koruyun, eş zamanlı yazıcıları koordine edin ve işleme ile kurtarma süreçlerinin aynı iş sırasına uymasını sağlayın.
