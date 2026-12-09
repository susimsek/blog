---
title: 'Docker Volume Yedekleme ve Geri Yükleme'
publishedDate: '2026-10-21'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Docker named volume içeriğini arşivleyin, yeni bir volume üzerine geri yükleyin ve uygulama tutarlılığı ile yedek güvenliğini dikkate alarak doğrulayın.'
thumbnail: '/images/docker-volume-backup-restore-thumbnail.webp'
topics:
  - id: 'docker'
    name: 'Docker'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Docker volume, kendisine veri yazan container'dan daha uzun yaşayabilir; ancak verinin tek bir sunucuda kalması onu yedek yapmaz. Yanlışlıkla silme, disk arızası veya hatalı bir taşıma yine veri kaybına yol açabilir. Bu yazıda named volume içeriğini arşivleyecek, ayrı bir volume üzerine geri yükleyecek ve arşive güvenmeden önce sonucu kontrol edeceğiz.

## 🌟 Ne Oluşturacaksınız?

Örnekte kısa ömürlü bir Alpine container'ı örnek dosyaları yazar, ikinci bir container sıkıştırılmış tar arşivini oluşturur ve geri yükleme yeni bir named volume üzerine yapılır. Docker'ın [volume yedekleme ve geri yükleme rehberindeki](https://docs.docker.com/engine/storage/volumes/#back-up-restore-or-migrate-data-volumes) yardımcı container yaklaşımını kullanıyor, ancak her named volume'ü açıkça bağlıyoruz.

Örnekte çalışan bir veritabanı değil, sıradan dosyalar var. Çalışan bir veritabanının dosyalarını başarıyla arşivlemek işlemsel tutarlılığı kanıtlamaz: veriyi almadan önce tüm yazan süreçleri düzgün biçimde durdurun veya veritabanının belgelenmiş yedekleme ya da snapshot yöntemini kullanın. İlişkili volume'leri tek bir uygulama kurtarma noktası oluşturacak şekilde koordine edin.

## 📋 Gereksinimler

- Çalışan bir daemon'a sahip Docker Desktop veya Docker Engine ve container ile volume oluşturma izni. Komutlar macOS veya Linux üzerinde POSIX uyumlu bir shell kullanır.
- Yerelde bulunmuyorsa `alpine:3.22` imajını çekmek için ağ erişimi. Örnekte BusyBox shell, `tar` ve `gzip` kullanılır; uygulama kodu veya ek paket gerekmez. Etiket zamanla değişebilir; tekrarlanabilir işlemler için güvenilir bir imaj digest'i sabitleyin.
- Yerel bir daemon veya çalışma dizini daemon ile paylaşılmış Docker Desktop. Bind mount yolları CLI makinesine değil daemon sunucusuna göre çözülür. `--mount` virgülleri ayırıcı olarak kullandığından mutlak yolunda virgül bulunmayan bir dizin seçin.
- Arşiv ve geri yüklenen veri için yeterli boş alan. Aşağıdaki sabit isimler, saklamak istediğiniz mevcut volume'lere ait olmamalı. Production verisi yerine izole bir test ortamı kullanın.

## 🛠️ Adım 1: Örnek Veriyi Oluşturun

Önce isimleri kontrol edin. İlk komut eşleşen volume'leri listeler; iki tam isimden biri zaten varsa durun ve rehber boyunca tutarlı biçimde farklı isimler kullanın. `docker volume create` mevcut bir volume'ü temizlemek yerine onu döndürebilir.

```bash
docker volume ls --filter name=volume-backup-demo
```

Listede `volume-backup-demo-source` veya `volume-backup-demo-restored` bulunmamalı. Ardından yeni bir dizin oluşturup içine girin. `mkdir` dizin zaten bulunduğu için başarısız olursa durun ve boş bir konum seçin.

```bash
mkdir volume-backup-demo && cd volume-backup-demo && chmod 700 .
```

Yeni dizine girdikten sonra kaynak volume'ü ve örnek dosyaları oluşturun:

```bash
docker volume create volume-backup-demo-source
docker run --rm \
  --mount type=volume,src=volume-backup-demo-source,dst=/data,volume-nocopy \
  alpine:3.22 sh -c 'mkdir -p /data/reports; printf "hello volume\n" > /data/reports/message.txt; printf "private setting\n" > /data/.settings'
```

Örnek, olası eksikleri görebilmek için iç içe bir dosya ve gizli bir dosya içerir. `volume-nocopy`, mount noktasındaki imaj içeriğinin boş volume'e kopyalanmasını engeller.

Kaynağı inceleyin ve gerçek veriyi yedeklemeden önce onu kullanan container'ları kontrol edin:

```bash
docker volume inspect volume-backup-demo-source
docker ps -a --filter volume=volume-backup-demo-source
```

Yardımcı container zaten kaldırıldığı için bu örnekte ikinci komut container göstermemeli. Mevcut bir uygulamada mount'ları inceleyin ve uygulamanın yönergelerine göre bu volume'e yazan tüm süreçleri durdurun veya yazmayı güvenli şekilde askıya alın. Bir container'ı durdurmanın diğer tüm yazıcıları da durdurduğunu varsaymayın.

## 🛠️ Adım 2: Arşivi Oluşturun ve İnceleyin

Yeni çalışma dizinindeyken kaynağı salt okunur bağlayarak volume içeriğini arşivleyin. Bind mount, mevcut sunucu dizinini yardımcı container içinde `/backup` olarak sunar. Çıktı bu dizindeki `volume.tar.gz` dosyasıdır.

```bash
docker run --rm \
  --mount type=volume,src=volume-backup-demo-source,dst=/data,readonly,volume-nocopy \
  --mount type=bind,src="$(pwd)",dst=/backup \
  alpine:3.22 tar -czf /backup/volume.tar.gz -C /data .

docker run --rm \
  --mount type=bind,src="$(pwd)",dst=/backup,readonly \
  alpine:3.22 tar -tzf /backup/volume.tar.gz
```

Listede `./reports/message.txt` ve `./.settings` bulunmalı. `-C /data .` gizli dosyaları da kapsar ve yolları volume köküne göre kaydeder. Listeleme arşivi okur; bir uygulamanın geri yüklenen veriyi kullanabildiğini kanıtlamaz. Arşivleme başarısız olursa devam etmeden önce eksik dosyayı atın ve hatayı inceleyin.

Arşiv kimlik bilgileri ve kişisel veriler içerebilir. Dizine ve dosyaya erişimi kısıtlayın, yedekleri aktarımda ve saklama sırasında kurumunuzun onayladığı araçlarla şifreleyin ve kaynak sunucudan ayrı, erişimi kontrol edilen bağımsız bir kopya tutun. Ayrı saklanan bir checksum kazara bozulmayı tespit edebilir; saldırgan hem arşivi hem checksum'ı değiştirebiliyorsa arşivin gerçekliğini doğrulamaz.

## 🛠️ Adım 3: Yeni Bir Volume'e Geri Yükleyin

:::warning
Yalnızca güvenilir kaynaktan gelen arşivleri açın. Kötü amaçlı bir tar dosyası güvensiz yollar, bağlantılar veya metadata içerebilir; listelemek tek başına güvenlik incelemesi değildir. Etkin bir volume'ün üzerine geri yükleme yapmayın ve arşivde bulunmayan dosyaların açma işlemiyle silineceğini varsaymayın. Bu örnekte hedef, Adım 1'de kontrol edilen kullanılmamış isim olmalı:
:::

```bash
docker volume create volume-backup-demo-restored
docker run --rm \
  --mount type=volume,src=volume-backup-demo-restored,dst=/data,volume-nocopy \
  --mount type=bind,src="$(pwd)",dst=/backup,readonly \
  alpine:3.22 tar -xzf /backup/volume.tar.gz -C /data
```

Yardımcı container orijinal volume'e değil yeni volume'e yazar. Veriyi, sahipliği, izinleri ve uygulamaya özgü kurtarma adımlarını kontrol etmeden uygulamayı ona bağlamayın. Bu basit BusyBox tar örneği ACL'leri, genişletilmiş öznitelikleri, özel dosyaları, volume driver snapshot'larını veya tüm sahiplik eşlemelerini koruyan genel bir reçete değildir; dosya sisteminize ve ortamınıza uygun araçları seçip test edin.

## 🧪 Adım 4: Geri Yüklemeyi Doğrulayın

Hiçbirine yazılmıyorken iki dosya ağacını karşılaştırın, ardından beklenen örnek içeriği kontrol edin:

```bash
docker run --rm \
  --mount type=volume,src=volume-backup-demo-source,dst=/original,readonly,volume-nocopy \
  --mount type=volume,src=volume-backup-demo-restored,dst=/restored,readonly,volume-nocopy \
  alpine:3.22 sh -c 'diff -r /original /restored && test "$(cat /restored/reports/message.txt)" = "hello volume" && test "$(cat /restored/.settings)" = "private setting" && echo "Restore verified"'
```

Komut `Restore verified` yazdırıp sıfır çıkış koduyla tamamlanmalı. Sıfır olmayan çıkış kodu veya `diff` çıktısı kontrolün başarısız olduğu anlamına gelir; bu durumda arşivi başarılı bir kurtarma olarak kabul etmeyin. Bu kontrol örnekteki dosya içeriklerini karşılaştırır, tüm dosya sistemi metadata'sını veya veritabanı doğruluğunu değil. Gerçek bir serviste geçişten önce geri yüklenen veriyle izole bir örnek başlatın ve servisin kendi bütünlük ve işlev kontrollerini çalıştırın.

## 🛠️ Adım 5: Temizlik ve Kurtarma Planı

Doğrulamadan sonra ve yalnızca bunlar atılabilir örnek volume'leriyse iki volume'ü ve arşivi kaldırın. Bu işlem örnek veriyi kalıcı olarak siler. Komutları `volume-backup-demo` dizininden çalıştırın; Docker hâlâ bir container tarafından kullanılan volume'ü kaldırmaz.

```bash
docker volume rm volume-backup-demo-source volume-backup-demo-restored
rm volume.tar.gz
cd ..
rmdir volume-backup-demo
```

Gerçek bir kurtarma planında volume isimlerini, uygulama sürümlerini, yapılandırmayı, gizli bilgilerin kurtarılmasını, yedekleme takvimini, saklama süresini ve hedefi belgeleyin. Ayrı bir sunucuda düzenli geri yükleme testleri yapın ve kurtarma süresini ölçün. Volume arşivi tek başına container imajlarını, Compose dosyalarını, ortam değişkenlerini veya harici servisleri kapsamaz.

---

## 🏁 Sonuç

Salt okunur bir volume mount'undan arşiv oluşturdunuz, onu ayrı bir volume'e yüklediniz ve geri yüklenen dosyaları karşılaştırdınız. Bu yaklaşımı uygun dosya verilerinde kullanın; kurtarma için ona güvenmeden önce uygulamaya özgü tutarlılık ve düzenli geri yükleme testleri ekleyin.
