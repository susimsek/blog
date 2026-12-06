---
title: 'Kubernetes DaemonSet ile Her Node’da Log Toplama'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Fluent Bit’i DaemonSet olarak çalıştırın, örnek iş yükünün node üzerindeki konteyner loglarını toplayın ve sonucu uygun her node’da doğrulayın.'
thumbnail: '/images/kubernetes-daemonset-log-collection-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'cyan'
---

Konteyner logları, Pod'un çalıştığı node üzerine yazılır. İş yükleri node'lar arasında taşındığında yalnızca bir node'da çalışan toplayıcı tüm bu dosyaları göremez. Bu yazıda uygun her Linux node'unda bir toplayıcı ve örnek log üreteci çalıştıracak, ardından kayıtları toplayıcıların kendi loglarında kontrol edeceğiz.

## 🌟 Neden DaemonSet Kullanılır?

Bir [DaemonSet](https://kubernetes.io/docs/concepts/workloads/controllers/daemonset/), sonradan eklenenler dahil uygun her node üzerinde bir Pod bulunmasını sağlar. Kubelet normalde konteynerlerin stdout ve stderr çıktılarını `/var/log/pods` altına yazar; küme yöneticisi bu konumu değiştirebilir. Kubernetes, node düzeyindeki bu yaklaşımı [loglama mimarisi](https://kubernetes.io/docs/concepts/cluster-administration/logging/) dokümanında açıklar.

Bu örnekte Fluent Bit yalnızca laboratuvar üretecinin CRI log dosyalarını izler ve ayrıştırılmış kayıtları kendi stdout çıktısına yazar. Bu işlem merkezi depolamayı değil, node üzerinde toplamayı gösterir. Örnek üreteç de DaemonSet olarak çalışır; böylece uygun her node'da kontrol edilecek yerel bir kaynak bulunur.

## 📋 Gereksinimler

- Linux node'larına, CRI uyumlu bir çalışma zamanına ve varsayılan `/var/log/pods` dizin yapısına sahip geçici bir Kubernetes kümesi. Bu laboratuvarı ortak kullanılan veya üretim kümesinde çalıştırmayın.
- O küme için yapılandırılmış `kubectl` ve namespace, ConfigMap ve DaemonSet oluşturma izinleri. Devam etmeden önce `kubectl config current-context` ile bağlamı kontrol edin.
- `busybox:1.36.1` ve `cr.fluentbit.io/fluent/fluent-bit:3.2.10` imajlarını çekebilme ve toplayıcının salt okunur hostPath bağlantısına ve root kullanıcısına izin veren küme politikası. Pod Security Standards `baseline` ve `restricted`, hostPath kullanımını yasaklar; ortak bir namespace'in politikasını gevşetmek yerine uygun politikaya sahip izole bir laboratuvar namespace'i kullanın.
- Kendi makinenizde POSIX uyumlu bir kabuk. Harici bir log sunucusu veya toplayıcı için Kubernetes API izni gerekmez.

Örnek Linux node'larını seçer ve standart control-plane `NoSchedule` taint'ini tolere eder. Özel taint'ler, admission politikaları, kaynak yetersizliği, erişilemeyen log yolları veya imaj çekme hataları yine de node'ları dışarıda bırakabilir ya da Pod'ların hazır olmasını engelleyebilir. DaemonSet controller bazı koşul toleration'larını otomatik ekler; tüm özel taint'leri tolere etmez.

## 🛠️ Adım 1: Laboratuvar Namespace'ini Oluşturun

Bağlamı kontrol edin ve yeni bir namespace oluşturun. Bu ad zaten varsa durun ve manifest ile komutların tamamında başka bir ad seçin; temizlik adımı namespace'in tamamını siler.

```bash
kubectl config current-context
kubectl create namespace logging-lab
```

## 🛠️ Adım 2: Üreteci ve Toplayıcıyı Dağıtın

Manifestin tamamını çalışma dizininize `logging-lab.yaml` adıyla kaydedin:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: fluent-bit-config
  namespace: logging-lab
data:
  fluent-bit.conf: |
    [SERVICE]
        Flush 1
        Log_Level info

    [INPUT]
        Name tail
        Tag lab.logs
        Path /var/log/pods/logging-lab_log-generator-*/*/*.log
        DB /state/tail.db
        Read_From_Head true
        Multiline.Parser cri

    [OUTPUT]
        Name stdout
        Match lab.logs
        Format json_lines
---
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: log-generator
  namespace: logging-lab
spec:
  selector:
    matchLabels:
      app: log-generator
  template:
    metadata:
      labels:
        app: log-generator
    spec:
      automountServiceAccountToken: false
      nodeSelector:
        kubernetes.io/os: linux
      tolerations:
        - key: node-role.kubernetes.io/control-plane
          operator: Exists
          effect: NoSchedule
      containers:
        - name: generator
          image: busybox:1.36.1
          command: ['/bin/sh', '-c']
          args:
            - 'while true; do echo "log-lab node=${NODE_NAME}"; sleep 5; done'
          env:
            - name: NODE_NAME
              valueFrom:
                fieldRef:
                  fieldPath: spec.nodeName
          resources:
            requests:
              cpu: 10m
              memory: 16Mi
            limits:
              cpu: 100m
              memory: 32Mi
---
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: fluent-bit
  namespace: logging-lab
spec:
  selector:
    matchLabels:
      app: fluent-bit
  template:
    metadata:
      labels:
        app: fluent-bit
    spec:
      automountServiceAccountToken: false
      nodeSelector:
        kubernetes.io/os: linux
      tolerations:
        - key: node-role.kubernetes.io/control-plane
          operator: Exists
          effect: NoSchedule
      containers:
        - name: fluent-bit
          image: cr.fluentbit.io/fluent/fluent-bit:3.2.10
          args: ['-c', '/fluent-bit/etc/fluent-bit.conf']
          securityContext:
            runAsUser: 0
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ['ALL']
            seccompProfile:
              type: RuntimeDefault
          resources:
            requests:
              cpu: 50m
              memory: 64Mi
            limits:
              cpu: 500m
              memory: 128Mi
          volumeMounts:
            - name: config
              mountPath: /fluent-bit/etc/fluent-bit.conf
              subPath: fluent-bit.conf
              readOnly: true
            - name: pod-logs
              mountPath: /var/log/pods
              readOnly: true
            - name: state
              mountPath: /state
      volumes:
        - name: config
          configMap:
            name: fluent-bit-config
        - name: pod-logs
          hostPath:
            path: /var/log/pods
            type: Directory
        - name: state
          emptyDir: {}
```

Dosyayı uygulayın ve iki dağıtımın da tamamlanmasını bekleyin:

```bash
kubectl apply -f logging-lab.yaml
kubectl rollout status daemonset/log-generator -n logging-lab --timeout=180s
kubectl rollout status daemonset/fluent-bit -n logging-lab --timeout=180s
kubectl get daemonsets -n logging-lab
```

İki DaemonSet'in de istenen ve hazır Pod sayıları aynı ve sıfırdan büyük olmalıdır. `DESIRED` tüm küme node'larını değil, uygun node'ları sayar; `kubectl get nodes -o wide` ile karşılaştırın ve eksikler için taint'leri ve olayları inceleyin.

[Tail input](https://docs.fluentbit.io/manual/pipeline/inputs/tail), çalışma zamanının böldüğü kayıtları yerleşik CRI multiline parser ile birleştirir; rastgele uygulama stack trace'lerini birleştirmez. `Read_From_Head`, kayıtlı offset yoksa mevcut dosyaları baştan okur. SQLite offset veritabanı `emptyDir` üzerindedir: aynı Pod içindeki konteyner yeniden başlatmasını atlatır, ancak Pod değiştirilirse veya node kaybolursa korunmaz. Yeni Pod mevcut satırları yeniden okuyabilir; rotasyon, node kaybı, tampon sınırları veya yavaş bir hedef de veri kaybına yol açabilir. `subPath` ile bağlanan bu ConfigMap değiştirildiğinde yeni yapılandırmayı yüklemek için toplayıcı Pod'larını yeniden başlatmak gerekir.

## 🧪 Adım 3: Her Node'da Toplamayı Doğrulayın

Pod'ları ve bulundukları node'ları listeleyin; Tail input'un üreteç dosyasını bulması için birkaç saniye bekledikten sonra her toplayıcıyı kontrol edin:

```bash
kubectl get pods -n logging-lab -o wide
sleep 15
for pod in $(kubectl get pods -n logging-lab -l app=fluent-bit -o name); do
  echo "--- $pod ---"
  kubectl logs -n logging-lab "$pod" --tail=100 | grep 'log-lab node=' || echo 'No sample record found; inspect this Pod.'
done
```

Her toplayıcı `log-lab node=<node-name>` içeren bir JSON kaydı göstermelidir; node adı, toplayıcı Pod'unun `NODE` sütunuyla eşleşmelidir. Zaman damgası ve JSON alanları değişebilir. Listeler veya sayılar farklıysa `kubectl describe daemonset fluent-bit -n logging-lab`, `kubectl describe pod -n logging-lab <pod-name>` ve `grep` kullanmadan toplayıcı loglarını inceleyin. Zamanlama olaylarını, imaj çekmeyi, izinleri, kubelet'in gerçek log dizinini ve çalışma zamanının CRI biçiminde log üretip üretmediğini kontrol edin. Üreteç de aynı node üzerinde çalışmalıdır.

## 🛠️ Adım 4: Güvenlik ve Teslimat Sınırlarını Değerlendirin

Salt okunur olsa bile hostPath bağlantısı, node dosyalarını toplayıcıya açar. Bu örnek `/var/log/pods` dizininin tamamını bağlar; yapılandırılmış input yalnızca laboratuvar dosyalarını seçse de toplayıcı iş yükünü değiştirebilen biri erişilebilir diğer logları da okuyabilir. Root yaygın dosya izinlerinde yardımcı olur, ancak her SELinux veya dosya sistemi politikasını aşmaz. Ayrılmış ve sıkı kontrol edilen bir service account ve namespace kullanın, DaemonSet ile ConfigMap'i değiştirebilen kişileri sınırlayın ve kümenizin admission ve node erişim politikalarını uygulayın. Bu laboratuvarda toplayıcının Kubernetes API token'ı yoktur.

Stdout çıktısı merkezi bir log servisi değil, bilinçli olarak seçilmiş bir gösterimdir. Gerçek bir hedef için desteklenen bir Fluent Bit output seçin, TLS ve kimlik doğrulamayı uygun şekilde yönetilen secret'larla yapılandırın, ağ erişimini sınırlayın; hassas veri, saklama süresi, backpressure, disk tamponlama, yeniden deneme, izleme ve yinelenen veya eksik kayıtların nasıl ele alınacağına karar verin. Kaynakları kendi iş yükünüze göre boyutlandırın ve hata durumlarını test edin; örnek bir performans veya teslimat garantisi sunmaz. Onaylı imaj digest'lerini sabitleyin ve dağıtımdan önce toplayıcı izinlerini gözden geçirin.

## 🛠️ Adım 5: Temizlik Yapın

Namespace'i yalnızca bu laboratuvar için oluşturduysanız silin:

```bash
kubectl delete namespace logging-lab
```

Bu işlem iki DaemonSet'i, ConfigMap'i ve Pod'ların `emptyDir` offset veritabanlarını kaldırır. Node üzerindeki log dosyalarını silmez; yaşam döngülerini kubelet yönetir. Artık gerekmediğinde çalışma dizininizdeki `logging-lab.yaml` dosyasını da kaldırın.

---

## 🏁 Sonuç

DaemonSet, Fluent Bit toplayıcısını uygun her Linux node'unda örnek üretecin yanına yerleştirir ve toplanan kayıtları `kubectl logs` üzerinden görünür kılar. Üretimde kullanılacak bir log hattı için ayrıca güvenli bir hedef ile açık bir kalıcılık ve erişim kontrolü tasarımı gerekir.
