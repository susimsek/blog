---
title: 'Kubernetes PVC Yedekleme ve Geri Yükleme'
publishedDate: '2026-10-25'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Yalıtılmış bir Kubernetes örneğinde CSI snapshot ve ayrı bir dosya arşivi oluşturun, PVC geri yükleyin ve veriyi doğrulayın.'
thumbnail: '/images/kubernetes-pvc-backup-restore-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'persistent-storage'
    name: 'Kalıcı Depolama'
    color: 'green'
---

PersistentVolumeClaim (PVC), veriyi Pod'dan ayırır; ancak yanlışlıkla silinmeye veya depolama arızasına karşı korumaz. Bu yazıda belirli bir andaki CSI snapshot'ını alacak, yeni bir PVC'ye geri yükleyecek ve küme dışında saklanan küçük bir dosya arşivinden kurtarma alıştırması yapacağız.

## 🌟 Ne Oluşturacağız?

Örnekte dosya sistemi kullanan bir PVC'ye işaret dosyası yazacağız, `VolumeSnapshot` oluşturacağız ve snapshot hazır olduktan sonra kaynak dosyayı değiştireceğiz. Snapshot'tan oluşturulan ikinci PVC'deki dosyanın önceki değeri içermesi gerekir. Ayrıca kaynak dosyaları iş istasyonuna aktaracak ve ayrı bir dosya düzeyinde kurtarma yolunu doğrulamak için arşivi ikinci PVC'ye geri yükleyeceğiz.

Snapshot otomatik olarak bağımsız bir yedek değildir: saklandığı yer, arıza alanı, saklama süresi ve taşınabilirliği sağlayıcıya bağlıdır. Bu örnekteki arşiv basit bir gösterimdir; otomatik veya veritabanının tutarlılığını gözeten bir yedekleme sistemi değildir. Veritabanları ve diğer durumlu uygulamalar için uygulamaya özgü yedekleme yöntemini veya belgelenmiş yazma işlemlerini durdurma prosedürünü kullanın.

## 📋 Gereksinimler

- Deneme amacıyla ayrılmış, silinebilir bir Kubernetes kümesi ve ona bağlı `kubectl`. Başlamadan önce `kubectl config current-context` ile bağlamı doğrulayın. Komutlar `pvc-recovery-lab` namespace'ini oluşturur ve siler; bu adda mevcut bir namespace'i kullanmayın.
- Namespace, Pod, PVC ve `VolumeSnapshot` oluşturma; Pod içinde komut çalıştırma (`pods/exec`); StorageClass ve VolumeSnapshotClass inceleme izinleri. `busybox:1.37` imajına erişim gerekir. Helm chart'ı veya uygulama bağımlılığı gerekmez.
- Dosya sistemi birimlerini dinamik sağlayabilen ve snapshot'tan geri yüklemeyi destekleyen bir CSI StorageClass, snapshot CRD'leri ve controller'ı, uyumlu bir CSI snapshotter ve aynı CSI sürücüsüne ait mevcut bir `VolumeSnapshotClass`. Standart bir yerel küme bunları sağlamayabilir. Desteklenen kurulum için küme yöneticisine veya depolama sağlayıcısına başvurun.
- POSIX shell, yerel `tar` ve arşiv için iş istasyonunda yeterli özel disk alanı. Örnek iki adet `1Gi` PVC oluşturur; gerçek alan kullanımı, snapshot ücretleri ve sınırlar sağlayıcıya bağlıdır.

Kullanılabilir sınıfları inceleyin:

```bash
kubectl get storageclass
kubectl get volumesnapshotclass
```

Yöneticinizin sağladığı CSI StorageClass ve VolumeSnapshotClass'ı seçin. StorageClass `provisioner` değeri ile snapshot sınıfının `driver` değerini karşılaştırın; ikisi aynı CSI sürücüsünü belirtmelidir. Temizlikten önce snapshot sınıfının `deletionPolicy` ve StorageClass'ın `reclaimPolicy` değerlerini inceleyin. Aşağıdaki örnek varsayılan sınıfı değil, açıkça belirtilen sınıf adlarını kullanır. Snapshot kaynağı tanınmıyorsa CRD'ler/controller kullanılamıyordur; küme bunları destekleyene kadar devam etmeyin.

## 🛠️ Adım 1: Kaynak Birimi Oluşturun

`source.yaml` dosyasını kaydedin ve `REPLACE_STORAGE_CLASS` değerini seçtiğiniz sınıf adıyla değiştirin. Pod boşta bekler; aşağıdaki komutlar onun tek yazıcısıdır. Bu çalışmada yalnızca örnek veri kullanın.

```yaml filename="source.yaml"
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: source-data
spec:
  storageClassName: REPLACE_STORAGE_CLASS
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: source
spec:
  restartPolicy: Never
  containers:
    - name: tools
      image: busybox:1.37
      command: ['sh', '-c', 'sleep 36000']
      volumeMounts:
        - name: data
          mountPath: /data
  volumes:
    - name: data
      persistentVolumeClaim:
        claimName: source-data
```

Namespace'i oluşturun. Bu komut, namespace'in zaten var olması dahil herhangi bir nedenle başarısız olursa durun ve devam etmek yerine yeni bir deneme ortamı seçin.

```bash
kubectl create namespace pvc-recovery-lab
```

Manifesti uygulayın ve PVC'yi incelemeden önce Pod'un hazır olmasını bekleyin. Önce Pod'u oluşturmak, `WaitForFirstConsumer` bağlama modunu kullanan StorageClass'ı da destekler.

```bash
kubectl -n pvc-recovery-lab apply -f source.yaml
kubectl -n pvc-recovery-lab wait --for=condition=Ready pod/source --timeout=180s
kubectl -n pvc-recovery-lab get pvc source-data
kubectl -n pvc-recovery-lab exec source -- sh -c 'printf "before-snapshot\n" > /data/marker.txt && sync'
kubectl -n pvc-recovery-lab exec source -- cat /data/marker.txt
```

PVC `Bound` durumunda olmalı ve dosya `before-snapshot` yazdırmalıdır. Pod hazır değilse `kubectl -n pvc-recovery-lab describe pod source` ve `kubectl -n pvc-recovery-lab describe pvc source-data` çıktılarını inceleyin; birim sağlama, zamanlama, imaj indirme veya birimi bağlama sorunları hazırlığı engelleyebilir.

## 🛠️ Adım 2: Snapshot Alın

`snapshot.yaml` dosyasını kaydedin ve `REPLACE_SNAPSHOT_CLASS` değerini eşleşen sınıf adıyla değiştirin. Snapshot hazır olana kadar kaynağı değiştirmeyin.

```yaml filename="snapshot.yaml"
apiVersion: snapshot.storage.k8s.io/v1
kind: VolumeSnapshot
metadata:
  name: source-snapshot
spec:
  volumeSnapshotClassName: REPLACE_SNAPSHOT_CLASS
  source:
    persistentVolumeClaimName: source-data
```

```bash
kubectl -n pvc-recovery-lab apply -f snapshot.yaml
kubectl -n pvc-recovery-lab wait --for=jsonpath='{.status.readyToUse}'=true volumesnapshot/source-snapshot --timeout=300s
kubectl -n pvc-recovery-lab get volumesnapshot source-snapshot -o yaml
```

`status.readyToUse: true` değerini doğrulayın ve `status.restoreSize` değerini inceleyin. Bu değer `1Gi` üzerindeyse aşağıdaki `restore.yaml` isteğini en az bu boyuta çıkarın ve sağlayıcının koşullarına uyun. Hazırlık bekleme süresi dolarsa `kubectl -n pvc-recovery-lab describe volumesnapshot source-snapshot` çıktısını ve snapshot controller ile CSI sürücüsü olaylarını inceleyin; kullanılabilir bir snapshot varmış gibi devam etmeyin.

Bu örnek snapshot isteğinden önce yazmayı durdurur ve `sync` çağırır. Bu işlem veritabanı için uygulama tutarlılığı sağlamaz, birden fazla birimin eşgüdümlü kurtarılmasını garanti etmez ve farklı bir konumda kopya oluşturmaz. Yazıcıların dondurulması, verinin diske yazdırılması veya güvenle durdurulması için uygulamanın ve depolama sağlayıcısının talimatlarını izleyin; yazma işlemlerini yalnızca prosedürün uygun aşamasında sürdürün.

## 🛠️ Adım 3: Ayrı Bir Dosya Arşivi Oluşturun

Snapshot'tan sonra kaynak dosyayı değiştirin ve iş istasyonunuza bir arşiv yazın. Bu komutlar yerelde çalışır; yönlendirme arşivi Pod içinde değil, iş istasyonunda oluşturur.

```bash
kubectl -n pvc-recovery-lab exec source -- sh -c 'printf "after-snapshot\n" > /data/marker.txt && sync'
umask 077
kubectl -n pvc-recovery-lab exec source -- tar -C /data -cf - . > pvc-recovery-lab.tar
tar -tf pvc-recovery-lab.tar
```

Listede `./marker.txt` bulunmalıdır. Arşive güvenmeden önce `kubectl exec` komutunun başarılı olduğunu kontrol edin; başarısızsa eksik dosyayı silip yeniden deneyin. Arşivi aktarım ve saklama sırasında hassas veri olarak koruyun. Gerçek yedekler için farklı bir arıza alanında bulunan, onaylı, şifrelenmiş ve erişimi denetlenen bir hedef kullanın; saklama ve kurtarma hedeflerini kaydedin, hataları izleyin ve kopyayı test edin. İş istasyonundaki bir dosya, iş istasyonuyla birlikte kaybolabilir.

:::warning
Bu tar örneği, yazma işlemleri durmuş tek bir dosya sistemindeki sıradan dosyaları kopyalar. Veritabanı tutarlılığını, ham blok birimlerini veya ACL ve genişletilmiş öznitelikler gibi tüm dosya sistemi özelliklerinin güvenilir biçimde korunmasını göstermez. Verinize ve depolama sağlayıcınıza uygun bir yedekleme aracı seçip test edin.
:::

## 🧪 Adım 4: Geri Yükleyin ve Doğrulayın

`restore.yaml` dosyasını kaydedin. `REPLACE_STORAGE_CLASS` değerini kaynakla aynı uyumlu sınıfla değiştirin. Geri yükleme yeni bir birim oluşturur; özgün birimin üzerine yazmaz. Bu `dataSource` örneğinde snapshot ve hedef PVC aynı namespace içinde olmalıdır.

```yaml filename="restore.yaml"
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: restored-data
spec:
  storageClassName: REPLACE_STORAGE_CLASS
  accessModes: [ReadWriteOnce]
  dataSource:
    apiGroup: snapshot.storage.k8s.io
    kind: VolumeSnapshot
    name: source-snapshot
  resources:
    requests:
      storage: 1Gi
---
apiVersion: v1
kind: Pod
metadata:
  name: restored
spec:
  restartPolicy: Never
  containers:
    - name: tools
      image: busybox:1.37
      command: ['sh', '-c', 'sleep 36000']
      volumeMounts:
        - name: data
          mountPath: /data
  volumes:
    - name: data
      persistentVolumeClaim:
        claimName: restored-data
```

```bash
kubectl -n pvc-recovery-lab apply -f restore.yaml
kubectl -n pvc-recovery-lab wait --for=condition=Ready pod/restored --timeout=180s
kubectl -n pvc-recovery-lab get pvc restored-data
kubectl -n pvc-recovery-lab exec restored -- cat /data/marker.txt
kubectl -n pvc-recovery-lab exec restored -- sh -c 'test "$(cat /data/marker.txt)" = before-snapshot'
kubectl -n pvc-recovery-lab exec source -- sh -c 'test "$(cat /data/marker.txt)" = after-snapshot'
```

Geri yüklenen PVC `Bound` durumunda olmalı ve işaret dosyası `before-snapshot` yazdırmalıdır; iki `test` komutu da çıktı üretmeden başarılı olmalıdır. Geri yükleme için birim sağlanamazsa hedef PVC'yi ve olayları, istenen boyutu, sınıf uyumluluğunu, topolojiyi ve sağlayıcı desteğini inceleyin.

Şimdi ayrı olarak alınan arşivi test edin. Sonraki komut işaret dosyasını kaynaktan değil, geri yüklenmiş örnek birimden bilerek siler. Bu komutu ihtiyacınız olan verileri içeren bir birimde asla çalıştırmayın.

```bash
kubectl -n pvc-recovery-lab exec restored -- rm /data/marker.txt
kubectl -n pvc-recovery-lab exec -i restored -- tar -C /data -xf - < pvc-recovery-lab.tar
kubectl -n pvc-recovery-lab exec restored -- sh -c 'test "$(cat /data/marker.txt)" = after-snapshot'
kubectl -n pvc-recovery-lab exec restored -- cat /data/marker.txt
```

Son komut `after-snapshot` yazdırır ve doğrulama başarıyla tamamlanır. Arşiv açma işlemi dosyaların üzerine yazabilir; güvenilmeyen arşivler tehlikeli yollar veya bağlantılar içerebilir. Kaynağı inceleyin ve yalnızca güvenilir arşivleri yalıtılmış bir hedefe geri yükleyin. Bu gösterim hedef olarak snapshot'tan geri yüklenen birimi kullanır; gerçek bir felaket kurtarma testi, özgün snapshot'a bağlı kalmadan ayrı bir hedef oluşturup doğrulamalıdır.

## 🛠️ Adım 5: Temizlik ve Kurtarma Planı

Bu namespace'in silinmesi Pod'larını, PVC'lerini ve snapshot nesnelerini siler. PV geri kazanım politikasına ve snapshot silme politikasına bağlı olarak arka plandaki birimler veya snapshot'lar kalıcı olarak silinebilir ya da saklanıp ücretlendirilebilir. Önce politikaları ve sağlayıcı kaynaklarını inceleyin; bu temizlik işlemini gerçek veriler için kullanmayın.

```bash
kubectl delete namespace pvc-recovery-lab
rm -i pvc-recovery-lab.tar
```

Sağlayıcı tarafında saklanan birim veya snapshot olup olmadığını kontrol edin ve yalnızca örneğe ait kaynakları sağlayıcının prosedürüne göre kaldırın. Üretimde kurtarma noktası hedefini (kabul edilebilir veri kaybı) ve kurtarma süresi hedefini (kabul edilebilir kesinti) takip edin; uygulama yapılandırmasını ve gizli bilgileri arşivlerde açığa çıkarmadan kurtarma planına dahil edin ve yalıtılmış bir ortamda kurtarma provası yapın. Snapshot'ın hazır olması tek başına geri yükleme testi değildir.

### Resmi belgeler

- [Kubernetes volume snapshot'ları](https://kubernetes.io/docs/concepts/storage/volume-snapshots/)
- [VolumeSnapshotClass'lar](https://kubernetes.io/docs/concepts/storage/volume-snapshot-classes/)
- [Persistent volume'ler ve snapshot'tan geri yükleme](https://kubernetes.io/docs/concepts/storage/persistent-volumes/)
- [StorageClass'lar ve birim bağlama](https://kubernetes.io/docs/concepts/storage/storage-classes/)

---

## 🏁 Sonuç

CSI snapshot'ından yeni bir PVC'yi geri yükledik ve daha sonraki değeri içeren ayrı bir dosya arşivini doğruladık. Bu yaklaşımı gerçek iş yüklerine uygulamadan önce bağımsız bir yedekleme hedefi seçin ve CSI sürücünüzle yedekleme araçlarınızı kullanarak uygulama tutarlılığını gözeten kurtarma provası yapın.
