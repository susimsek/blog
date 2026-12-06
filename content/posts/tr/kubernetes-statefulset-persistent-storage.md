---
title: 'Kubernetes StatefulSet ile Kalıcı Depolama'
publishedDate: '2026-08-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'StatefulSet ile Pod başına PVC oluşturun, varsayılan StorageClass ön koşulunu anlayın ve Pod yenilendiğinde verinin korunduğunu doğrulayın.'
thumbnail: '/images/kubernetes-statefulset-persistent-storage-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'persistent-storage'
    name: 'Kalıcı Depolama'
    color: 'green'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Bir konteynerin yazılabilir katmanı uygulama verisini kalıcı tutmak için uygun değildir; Pod yenilendiğinde bu katman da kaybolur. Kubernetes depolamayı iş yükünden ayırırken StatefulSet her çoğaltmaya öngörülebilir bir kimlik ve kendi depolama talebini verir. Bu rehberde tek Pod'lu bir örnek kurup Pod silinip yeniden oluşturulduktan sonra işaret dosyasının kaldığını doğrulayacağız.

## 🌟 Ne Oluşturacağız?

Örnekte StatefulSet, headless Service ve `volumeClaimTemplates` birlikte kullanılıyor. Kubernetes, `ledger-0` Pod'u için `data-ledger-0` adlı bir PVC oluşturuyor; talep oluşturulurken StorageClass arka plandaki birimi sağlıyor. Pod yenilendiğinde aynı PVC'nin yeniden bağlanması bekleniyor.

Bu kaynaklar iş yükü kimliği ve depolama bağlantısı sağlar; veriyi korumaz. StatefulSet ve PVC kendi başlarına yedek oluşturmaz, uygulama verisini çoğaltmaz ve tek kopyalı bir servisi yüksek erişilebilir hâle getirmez.

## 📋 Gereksinimler

- Çalışan bir Kubernetes kümesi ve Service, StatefulSet ile PVC oluşturma yetkisi olan bir `kubectl` bağlamı.
- Dinamik olarak birim sağlayabilen varsayılan bir StorageClass veya taleple eşleşen, önceden oluşturulmuş bir PersistentVolume. `kubectl get storageclass` ile kontrol edin.
- İstenen `1Gi` birimi karşılayabilecek sağlıklı bir depolama sağlayıcısı.

Varsayılan StorageClass ve eşleşen önceden oluşturulmuş birim yoksa PVC `Pending` durumda kalabilir. Bu durumda kümenin desteklediği bir StorageClass kullanın veya küme yöneticisinden eşleşen bir PersistentVolume sağlamasını isteyin.

## 🛠️ Adım 1: Headless Service ve StatefulSet Tanımlayın

Aşağıdaki bildirimi `ledger.yaml` adıyla kaydedin. Service adı `spec.serviceName` ile aynı olmalıdır; `clusterIP: None` bu Service'i headless yapar ve StatefulSet Pod'ları için kararlı DNS kimlikleri sağlar.

```yaml filename="ledger.yaml"
apiVersion: v1
kind: Service
metadata:
  name: ledger
spec:
  clusterIP: None
  selector:
    app: ledger
  ports:
    - name: peer
      port: 80
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: ledger
spec:
  serviceName: ledger
  replicas: 1
  selector:
    matchLabels:
      app: ledger
  template:
    metadata:
      labels:
        app: ledger
    spec:
      containers:
        - name: writer
          image: busybox:1.37
          command: ['/bin/sh', '-c']
          args:
            - >-
              if [ ! -f /data/marker.txt ]; then date -u +%FT%TZ > /data/marker.txt; fi;
              while true; do sleep 3600; done
          volumeMounts:
            - name: data
              mountPath: /data
  volumeClaimTemplates:
    - metadata:
        name: data
      spec:
        accessModes: ['ReadWriteOnce']
        resources:
          requests:
            storage: 1Gi
```

StatefulSet Pod'a `ledger-0` kimliğini verir. Claim şablonu `data-ledger-0` PVC'sini oluşturur ve bu PVC `/data` dizinine bağlanır. `storageClassName` belirtilmediği için yapılandırılmışsa varsayılan StorageClass kullanılır; aksi durumda eşleşen, önceden sağlanmış bir birim gerekir. Gerçek ortamda örnek imajı kurumunuzun onayladığı ve sürüm politikanıza göre sabitlediğiniz bir imajla, erişim modunu ve depolama sınıfını da uygulamanızın ve kümenizin destekledikleriyle değiştirin.

## ▶️ Adım 2: İş Yükünü Oluşturun ve Depolamayı İnceleyin

Bildirimi uygulayın ve Pod hazır olana kadar bekleyin:

```bash
kubectl apply -f ledger.yaml
kubectl rollout status statefulset/ledger --timeout=120s
kubectl get pods
kubectl get pvc
```

Beklenen Pod adı `ledger-0`, PVC adı `data-ledger-0` ve talep durumu `Bound` olmalıdır. Talep `Pending` ise Pod'u incelemeden önce `kubectl describe pvc data-ledger-0` ve `kubectl get storageclass` çıktısını kontrol edin. Gerekli birim kullanılabilir olana kadar zamanlayıcı Pod'u başlatamaz.

## 🧪 Adım 3: Pod'u Yenileyip Veriyi Doğrulayın

Birimde oluşturulan dosyayı okuyun, yalnızca Pod'u silin ve yerine yenisinin gelmesini bekleyin:

```bash
kubectl exec ledger-0 -- cat /data/marker.txt
kubectl delete pod ledger-0
for i in $(seq 1 120); do
  kubectl get pod ledger-0 >/dev/null 2>&1 && break
  sleep 1
done
kubectl wait --for=condition=Ready pod/ledger-0 --timeout=120s
kubectl exec ledger-0 -- cat /data/marker.txt
kubectl get pvc data-ledger-0
```

Sınırlı döngü, hazır olma durumunu beklemeden önce denetleyiciye `ledger-0` Pod'unu yeniden oluşturması için zaman tanır; Pod hiç oluşmazsa StatefulSet'i ve event kayıtlarını inceleyin. Aynı `data-ledger-0` talebi tekrar bağlanır. Silme öncesi ve sonrası yazdırılan zaman damgası aynı, PVC durumu da `Bound` olmalıdır. Bu test yalnızca Pod yenilenirken verinin kaldığını gösterir; düğüm arızasını, depolama arızasını veya yedekten geri yüklemeyi sınamaz.

## 🛠️ Adım 4: Sağlanan ve Sağlanmayan Güvenceleri Ayırın

StatefulSet, `ledger-0` ve `ledger-1` gibi öngörülebilir kimlikler sağlar. Bağlı headless Service kararlı ağ kimliklerini yayımlar; `volumeClaimTemplates` ise her Pod için ayrı bir PVC ister. PersistentVolumeClaim bir depolama talebidir; StorageClass kümenin bu depolamayı nasıl sağlayacağını tanımlar.

Pod silindiğinde PVC normalde yerinde kalır ve yeni Pod aynı veriyi yeniden bağlayabilir. PVC'yi silmek farklı bir işlemdir: alttaki PersistentVolume'un akıbeti reclaim policy'ye ve depolama sağlayıcısına bağlıdır. Temizleme öncesinde bu politikaları inceleyin; ihtiyacınız olan veriyi içeren bir talebi silmeyin.

StatefulSet de PVC de yedekleme sistemi veya erişilebilirlik garantisi değildir. Her Pod'un ayrı birimi olabilir ve bu birimler uygulama verisini otomatik olarak çoğaltmaz. Üretim sistemlerinde test edilmiş yedekleme ve geri yükleme, uygun bir çoğaltma veya devralma tasarımı, izleme ve depolama arızası planı ayrıca gerekir.

### Resmi dokümantasyon

Aşağıdaki Kubernetes kaynakları örnekte kullanılan iş yükü, depolama talebi ve depolama sınıfı davranışlarını açıklar.

- [StatefulSet](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/)
- [PersistentVolume ve PersistentVolumeClaim](https://kubernetes.io/docs/concepts/storage/persistent-volumes/)
- [StorageClass](https://kubernetes.io/docs/concepts/storage/storage-classes/)
- [Headless Service](https://kubernetes.io/docs/concepts/services-networking/service/#headless-services)

İşiniz bitince örnek StatefulSet ve Service'i kaldırın. Talep varsayılan olarak korunur; ayrıca silmeye karar vermeden önce içeriğini ve birimin reclaim policy'sini inceleyin.

```bash
kubectl delete -f ledger.yaml
kubectl get pvc data-ledger-0
```

---

## 🏁 Sonuç

Bu örnek StatefulSet kimliğini Pod başına PVC ile birleştiriyor ve Pod yenilendiğinde talebin aynı veriyi koruduğunu doğruluyor. Üretim verisi için kullanmadan önce açık bir depolama ve saklama politikası belirleyin; ardından yedekten geri yüklemeyi ve uygulamanızın karşılaması gereken arıza senaryolarını prova edin.
