---
title: 'Kubernetes Init Container ve Sidecar Kullanımı: Pod Başlangıç Akışı'
publishedDate: '2026-09-29'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Normal init container’ların uygulama başlangıcını nasıl beklettiğini ve restart edilebilir sidecar’ların Pod kaynaklarını paylaşarak uygulamayla nasıl çalıştığını görün.'
thumbnail: '/images/kubernetes-init-containers-sidecars-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: containerization
    name: Konteynerizasyon
    color: orange
  - id: reliability
    name: Güvenilirlik
    color: green
---

Bir uygulamanın başlamadan önce tamamlanması gereken bir hazırlık görevine, log toplayıcı gibi bir yardımcının ise uygulamanın yanında çalışmaya devam etmesine ihtiyaç duyabilirsiniz. Kubernetes iki yaklaşımı da destekler, ancak yaşam döngüleri farklıdır. Bu öğreticide aynı Pod içinde normal bir init container ve restart edilebilir bir sidecar oluşturup başlangıç davranışını doğrulayacaksınız.

## 🌟 Neler Oluşturacaksınız?

Normal init container’lar sırayla çalışır ve normal uygulama container’ları başlamadan önce başarıyla tamamlanmalıdır. Restart edilebilir sidecar da `initContainers` içinde tanımlanır; ancak container düzeyindeki `restartPolicy: Always` ayarıyla Pod ömrü boyunca çalışır. İki desen de aynı Pod volume’ünü bağlayabilir. Hiçbiri, ana uygulamanın kurtaramadığı bir bağımlılığı gizlemek için kullanılmamalıdır.

## 📋 Gereksinimler

- Test namespace’inde Pod oluşturup incelemeye izin veren bir Kubernetes kümesi ve `kubectl` erişimi.
- Init container üzerinde `restartPolicy: Always` kullanarak restart edilebilir sidecar’ları destekleyen bir Kubernetes API server ve kubelet sürümü. Manifesti uygulamadan önce küme sürümünüzün dokümantasyonunu kontrol edin.
- `kubectl` komutlarını çalıştırabilen bir shell.

Context’in üretim kümesi olmadığını doğrulayın:

```bash
kubectl config current-context
```

## 🛠️ Adım 1: Başlatma Görevini ve Sidecar’ı Tanımlayın

İlk init container bir hazırlık işareti yazar ve sonlanır. Kubernetes daha sonra paylaşılan `emptyDir` volume’üne zaman damgaları ekleyen restart edilebilir sidecar’ı başlatır. Uygulama, iki dosya da oluşana kadar bekler; ardından hazırlık işaretini yazdırıp çalışmaya devam eder.

```yaml filename="pod-startup.yaml" {9,15-17}
apiVersion: v1
kind: Pod
metadata:
  name: startup-flow
  labels:
    app: startup-flow
spec:
  initContainers:
    - name: prepare
      image: busybox:1.36
      command: ['sh', '-c', 'echo prepared-v1 > /work/config && echo initialization-complete']
      volumeMounts:
        - name: work
          mountPath: /work
    - name: heartbeat-sidecar
      image: busybox:1.36
      restartPolicy: Always
      command: ['sh', '-c', "while true; do date '+%Y-%m-%dT%H:%M:%S%z' >> /work/heartbeat.log; sleep 5; done"]
      volumeMounts:
        - name: work
          mountPath: /work
  containers:
    - name: app
      image: busybox:1.36
      command: ['sh', '-c', 'until test -s /work/heartbeat.log; do sleep 1; done; cat /work/config; sleep 3600']
      volumeMounts:
        - name: work
          mountPath: /work
  volumes:
    - name: work
      emptyDir: {}
```

Uygulayın ve Pod’un hazır olmasını izleyin:

```bash
kubectl apply -f pod-startup.yaml
kubectl get pod startup-flow --watch
```

Beklenen sonuç: `prepare` tamamlanır, `heartbeat-sidecar` çalışmaya devam eder ve `app` container’ı başlar. Ctrl-C ile izlemeyi durdurabilirsiniz; Pod çalışmayı sürdürür.

## 🧪 Adım 2: Başlangıç Sırasını ve Paylaşılan Dosyaları Doğrulayın

Init logunu, uygulama çıktısını ve sidecar’ın heartbeat dosyasını inceleyin.

```bash
kubectl logs startup-flow -c prepare
kubectl logs startup-flow -c app
kubectl exec startup-flow -c heartbeat-sidecar -- cat /work/heartbeat.log
```

Beklenen sonuç: init logunda `initialization-complete`, uygulama çıktısında `prepared-v1` görünür ve heartbeat çıktısında bir veya daha fazla zaman damgası bulunur. Paylaşılan `emptyDir` yalnızca bu Pod’un yaşam süresince vardır; kalıcı veri deposu değildir.

## 🛠️ Adım 3: Yaşam Döngüsü Farkını Anlayın

`prepare` normal bir init container’dır: Kubernetes ilerlemeden önce başarılı biçimde sonlanmasını bekler. `heartbeat-sidecar` girdisi container düzeyindeki `Always` yeniden başlatma politikası sayesinde başlangıçtan sonra çalışmaya devam eder ve uygulamayı süresiz bekletmez. Uygulama ile sidecar birbirinden bağımsız yeniden başlayabilir; ancak yeni bir Pod, yeni bir `emptyDir` ile init sırasını baştan çalıştırır.

Yapılandırma üretmek veya zaman aşımıyla bir ön koşul endpoint’ini beklemek gibi güvenle tekrarlanabilen, sınırlı hazırlık işleri için init container kullanın. Proxy veya telemetri yardımcısı gibi Pod’un ağını ya da dosyalarını paylaşması gereken sürekli süreçler için sidecar kullanın. Uzun süren işleri normal init container’a koymayın; süreç sonlanana kadar uygulama başlayamaz.

## 🧪 Adım 4: Container Durumlarını İnceleyin ve Laboratuvarı Silin

Tamamlanmış init işini, çalışan sidecar’ı ve uygulamayı ayırmak için Pod durumunu sorgulayın.

```bash
kubectl get pod startup-flow \
  -o jsonpath='{range .status.initContainerStatuses[*]}{.name}{" "}{.state}{"\n"}{end}'
kubectl get pod startup-flow \
  -o jsonpath='{range .status.containerStatuses[*]}{.name}{" "}{.ready}{"\n"}{end}'
kubectl delete pod startup-flow
```

İlk sorgu `prepare` container’ını başarılı biçimde sonlanmış, sidecar’ı ise çalışıyor göstermelidir. İkinci sorgu, başladıktan sonra `app` container’ını hazır listeler. Pod’u silmek sidecar’ı durdurur ve geçici volume’ü kaldırır.

---

## 🏁 Sonuç

Normal init container’lar sıralı, tek seferlik hazırlık işleri; restart edilebilir sidecar’lar ise aynı Pod ağını ve bağlı volume’leri kullanan sürekli yardımcı süreçler sağlar. Init adımlarını idempotent tutun, sidecar’lar için yararlı sağlık sinyalleri ekleyin ve gerçek uygulamayla kapanma davranışını test edin. Üretime geçmeden önce kümenizin sidecar desteğini doğrulayın; her container için kaynak isteği, probe ve kontrollü kapanma ayarlarını yapın.
