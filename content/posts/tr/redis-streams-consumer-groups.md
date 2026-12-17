---
title: 'Redis Streams ve Consumer Group’larla Basit İş Kuyruğu Kurmak'
publishedDate: '2026-09-17'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Redis Stream’e işler yazın, bir group ile tüketip tamamlananları onaylayın ve çöken worker’ın pending bıraktığı kayıtları geri alın.'
thumbnail: '/images/redis-streams-consumer-groups-thumbnail.webp'
topics:
  - id: 'redis'
    name: 'Redis'
    color: 'orange'
  - id: 'messaging'
    name: 'Mesajlaşma'
    color: 'brown'
---

Redis Streams eklemeli bir kayıt dizisini tutabilir; consumer group ise her kaydı hangi worker’ların aldığını izler. Bu özellik Streams’i tekrar deneme, onay ve saklama planı olan küçük iş kuyrukları için kullanışlı kılar. Bu eğitimde redis-cli ile e-posta işleri için bir kuyruk kuracağız.

## 🌟 Neler Yapacağız

Bir stream ve consumer group oluşturacak, iş ekleyecek, yeni kayıtları worker olarak okuyacak, tamamlanan işleri onaylayacak ve pending kayıtları inceleyeceksiniz. Ardından onay vermeden duran bir worker’ın geride bıraktığı kaydı başka bir worker’a devredeceksiniz.

```mermaid
flowchart LR
  accTitle: Redis Stream bekleyen kayıt kurtarma
  accDescr: Worker bir stream kaydını okur ve başarıyı onaylar. Worker durursa boşta bekleyen kayıt başka bir worker tarafından devralınıp işlemden sonra onaylanabilir.
  A[Stream kaydı] -->|XREADGROUP| B[Worker 1 için pending]
  B -->|Başarı sonrası XACK| C[Pending listesinden çıkarılır]
  B -->|Worker durur| D[Pending kayıt boşta kalır]
  D -->|XAUTOCLAIM| E[Worker 2 için pending]
  E -->|Başarı sonrası XACK| C
```

## 📋 Gereksinimler

- redis-cli üzerinden erişilebilen bir Redis sunucusu.
- Key-value depoları ve komut satırı araçları hakkında temel bilgi.
- İş etkisini uygulamadan önce yinelenen job ID’lerini güvenle tanıyabilen bir handler.

## 🛠️ Adım 1: Stream ve Consumer Group Oluşturun

Group’u 0-0 konumunda oluşturun; böylece stream’deki mevcut kayıtları ve sonradan eklenecek olanları okuyabilir. MKSTREAM, anahtar henüz yoksa boş bir stream oluşturur.

```bash
redis-cli XGROUP CREATE email:jobs email-workers 0-0 MKSTREAM
```

Redis OK yanıtı vermelidir. Group’un yalnızca mevcut kayıtlardan sonraki işleri almasını istiyorsanız 0-0 yerine $ kullanın. Her consumer group kendi teslim konumunu tuttuğu için başka bir group aynı stream’i bağımsız işleyebilir.

## 🛠️ Adım 2: İş Ekleyip Yeni Kayıtları Okuyun

XADD her kayda bir ID atar ve adlandırılmış alanları saklar. XREADGROUP içindeki > ID’si, group içinde daha önce hiçbir consumer’a teslim edilmemiş kayıtları ister.

```bash
redis-cli XADD email:jobs '*' \
  jobId job-101 recipient alex@example.com template welcome
redis-cli XADD email:jobs '*' \
  jobId job-102 recipient sam@example.com template receipt

redis-cli XREADGROUP GROUP email-workers worker-1 \
  COUNT 2 BLOCK 5000 STREAMS email:jobs '>'
```

Okuma, üretilen stream ID’leri ve alanlarıyla en fazla iki kayıt döndürmelidir. Worker bir kaydı ancak iş etkisi tamamlandıktan sonra onaylamalıdır. E-postayı gönderdikten sonra ama onay vermeden çökerse kayıt yeniden teslim edilebilir. Kalıcı job ID’sini, bunu destekleyen bir e-posta sağlayıcısında idempotency anahtarı olarak kullanın. Yerel bir deduplication kaydı tek başına harici e-posta gönderimini atomik olarak kapsayamaz: gönderim ile sonucun kaydedilmesi arasında çökme olursa e-posta yine yinelenebilir. Sağlayıcı yinelenen gönderimleri engelleyemiyorsa olası yinelenen ve kaybolan e-postalar arasındaki tercihi belirleyip belgeleyin.

## 🛠️ Adım 3: İşi Onaylayıp Pending Listesini İnceleyin

XACK kaydı stream’den silmez; yalnızca ilgili group’un Pending Entries List (PEL) listesinden çıkarır. ENTRY_ID değişkenine okuma yanıtındaki ID’yi kopyalayın ve başarılı işlemden sonra onaylayın.

```bash {2}
ENTRY_ID='okuma-yanitindaki-stream-id'
redis-cli XACK email:jobs email-workers "$ENTRY_ID"
redis-cli XPENDING email:jobs email-workers
```

Kayıt group için pending durumdaysa onay komutu 1 döndürmelidir. XPENDING özet biçimi kalan kayıt sayısını ve hangi consumer’ların sahibi olduğunu gösterir. Pending sayısının sıfır olması group’un bekleyen onayı olmadığını gösterir; stream’in boş olduğu anlamına gelmez.

## 🛠️ Adım 4: Duran Worker’ın Kaydını Kurtarın

Worker okuma yaptıktan sonra XACK öncesinde çökerse kayıt o consumer’a ait pending durumda kalır. Normal işlem süresinden uzun bir eşikten sonra başka bir worker, yeterince uzun süredir boşta olan kayıtları XAUTOCLAIM ile üstlenebilir.

```bash
redis-cli XAUTOCLAIM email:jobs email-workers worker-2 \
  60000 0-0 COUNT 10
redis-cli XPENDING email:jobs email-workers
```

İlk komut pending ID’leri 0-0 konumundan tarar ve uygun kayıtları worker-2 sahibine aktarır; yanıt devam ID’sini ve devralınan kayıtları içerir. Bu kayıtları aynı deduplication kuralıyla işleyip tamamlanan her ID için XACK çalıştırın. Sağlıklı ama yavaş bir worker’ın işi eşzamanlı devralınmasın diye normal işlem süresinden kısa bir eşik seçmeyin. [Redis Streams rehberi](https://redis.io/docs/latest/develop/data-types/streams/) ile [XREADGROUP](https://redis.io/docs/latest/commands/xreadgroup/) ve [XAUTOCLAIM](https://redis.io/docs/latest/commands/xautoclaim/) belgeleri group ve kurtarma komutlarını açıklar.

## 🛠️ Adım 5: Saklama ve Hata Yönetimini Planlayın

Onay vermek teslimatı PEL’den çıkarır, stream kaydını silmez. Kayıtların denetim veya tekrar oynatma için ne kadar saklanacağını belirleyin; geciken group’ları ve pending işleri hesaba katan bir politika olmadan trim uygulamayın. Stream uzunluğunu, group gecikmesini, pending sayısını, en eski pending kaydın boşta kalma süresini ve başarısız iş oranını izleyin.

Tekrarlanan hatalar için sınırlı retry ekleyip tükenen işleri özgün stream ID’si, hata nedeni ve deneme sayısıyla dead-letter stream’e yönlendirin. Bu akışı gözlemlenebilir tutun ve denetim kaydı bırakan bir tekrar oynatma prosedürü hazırlayın. Redis Streams teslimat takibi sağlar, iş etkileri için tam olarak bir kez garantisi vermez; handler yine de yan etkilerini idempotent yapmalıdır.

---

## 🏁 Sonuç

Consumer group’lar Redis Streams kayıtlarını dağıtır ve onayları izler; PEL ise tamamlanmamış işleri görüp kurtarmayı sağlar. Üretime geçmeden önce iş etkilerini idempotent yapın, worker çökmesi ve kayıt devri yarışlarını test edin, güvenli kurtarma için gerekli kanıtları koruyan saklama ve dead-letter politikaları belirleyin.
