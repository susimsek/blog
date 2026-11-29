---
title: 'Kubernetes’te Pod Yerleşimi: Node Affinity, Taints ve Tolerations'
publishedDate: '2026-11-27'
updatedDate: '2026-11-29'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Kubernetes Pod yerleşimini required ve preferred node affinity ile yönetin; NoSchedule taint ve eşleşen toleration davranışını test edin.'
thumbnail: '/images/kubernetes-pod-placement-affinity-taints-tolerations-thumbnail.webp'
readingTime: '6 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'kubernetes-scheduling'
    name: 'Kubernetes Zamanlama'
    color: 'brown'
---

Kubernetes bir Pod’u yerleştirmeden önce zamanlama kısıtlarını ve düğümdeki kullanılabilir kapasiteyi denetler. Node affinity bu seçimi daraltabilir veya bir düğümü tercih edebilir; taint’ler ise toleration tanımlanmamış iş yüklerini dışarıda tutar. Bu rehberde iki mekanizmayı izole bir worker üzerinde test edip yalnızca eklediğimiz değişiklikleri kaldıracağız.

## 🌟 Neler Öğreneceksiniz?

Bir worker’a label ekleyecek, required ve preferred node affinity davranışlarını karşılaştıracak ve `NoSchedule` taint’inin yeni Pod’ları nasıl etkilediğini göreceksiniz. Son Pod çifti farkı açıkça gösterir: eşleşen toleration’ı olmayan Pod `Pending` kalırken, toleration tanımlanan Pod taint’li düğümü kullanabilir. Düğümü seçen required affinity’dir; toleration yalnızca bu yerleşime izin verir.

## 📋 Gereksinimler

- Yeterli boş CPU ve belleğe sahip, `Ready` durumunda ve zamanlamaya açık en az bir worker içeren izole bir Kubernetes kümesi.
- Bu kümeye bağlı bir `kubectl` context’i; namespace oluşturma, seçilen düğüme label ve taint ekleme ve Pod oluşturma izinleri.
- Kümeden `registry.k8s.io/pause:3.10` imajına ağ erişimi.
- Bash uyumlu bir terminal. Aşağıda tanımlanan shell değişkenlerini aynı terminal oturumunda kullanın.

Node label veya taint komutlarını paylaşılan ya da üretim kümesinde çalıştırmayın. Pod’lar geçici bir namespace içinde olsa da bu alıştırma düğüm seviyesinde değişiklik yapar.

## 🛠️ Adım 1: Worker Seçin ve İzole Bir Namespace Oluşturun

Değişiklik yapmadan önce etkin context’i kontrol edin. `NODE` değerini `kubectl get nodes` çıktısındaki taintsiz bir worker’ın tam adıyla ayarlayın; kümenizde adı farklıysa `kind-worker` yerine kendi düğüm adınızı yazın. Seçtiğiniz worker’da önceden taint varsa, `Ready` değilse, cordon edilmişse veya `tutorial-scheduling` label’ı zaten kullanılıyorsa durup başka bir worker seçin.

```bash
kubectl config current-context
kubectl get nodes

NODE=kind-worker
kubectl get node "$NODE" -o wide
kubectl get node "$NODE" -o jsonpath='{.spec.unschedulable}{"\n"}{.spec.taints}{"\n"}{.metadata.labels.tutorial-scheduling}{"\n"}'

NS="scheduling-lab-$(date +%s)"
kubectl create namespace "$NS"
```

Seçilen düğüm `Ready` olmalıdır. İlk jsonpath satırı boş veya `false`, taint listesi boş veya `[]`, label kontrolü ise boş olmalıdır. Namespace oluşturma komutu `created` sonucu vermelidir. Sonuçlar farklıysa uygun ve izole bir worker ile kullanılmamış bir label anahtarı seçmeden devam etmeyin.

## 🛠️ Adım 2: Required ve Preferred Node Affinity’yi Karşılaştırın

Seçilen worker’a label ekleyin, ardından aşağıdaki iki Pod tanımını `affinity-pods.yaml` dosyasına kaydedin. Required kuralı sert bir filtredir; preferred kuralı puanlamayı etkiler ancak yerleşimi garanti etmez.

```bash
kubectl label node "$NODE" tutorial-scheduling=target
```

```yaml filename="affinity-pods.yaml"
apiVersion: v1
kind: Pod
metadata:
  name: affinity-required
spec:
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
          - matchExpressions:
              - key: tutorial-scheduling
                operator: In
                values:
                  - target
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
---
apiVersion: v1
kind: Pod
metadata:
  name: affinity-preferred
spec:
  affinity:
    nodeAffinity:
      preferredDuringSchedulingIgnoredDuringExecution:
        - weight: 80
          preference:
            matchExpressions:
              - key: tutorial-scheduling
                operator: In
                values:
                  - target
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
```

Manifesti uygulayın ve scheduler’ın her Pod’u nereye yerleştirdiğine bakın:

```bash
kubectl apply -n "$NS" -f affinity-pods.yaml
kubectl get pods -n "$NS" -o wide
```

İki Pod da `Running` olmalı ve `1/1` hazır görünmelidir. `affinity-required`, label olmayan tüm düğümleri dışladığı için `$NODE` üzerinde çalışmalıdır. `affinity-preferred` bu düğümü tercih eder; ancak diğer zamanlama kısıtları ve puanlar nedeniyle scheduler başka bir uygun düğümü seçebilir. Zamanlamaya uygun tek worker varsa iki Pod da `$NODE` üzerinde olur.

Bir `nodeSelectorTerm` içindeki tüm `matchExpressions` koşulları sağlanmalıdır; ayrı terimler alternatiflerdir. Pod hem `nodeSelector` hem node affinity tanımlıyorsa iki gereksinim grubu da karşılanmalıdır. Preferred affinity ağırlıkları 1 ile 100 arasında belirlenir ve diğer scheduler puanlarıyla birlikte node skoruna katkı sağlar. `IgnoredDuringExecution` eki de önemlidir: Pod çalışmaya başladıktan sonra node label’ının değiştirilmesi, çalışan Pod’u tek başına tahliye etmez. Scheduler eklentileri ve puanları küme yapılandırmasına bağlıdır; Kubernetes sürümü ve dağıtımına göre farklılık gösterebilir. Bir tercihin kazanacağına güvenmeden önce hedef kümenin yapılandırmasını doğrulayın. Ağırlık bir puan katkısıdır; yüzde veya yerleşim garantisi değildir. Operatörleri ve puanlama davranışını [resmî node affinity belgelerinde](https://kubernetes.io/docs/concepts/scheduling-eviction/assign-pod-node/) inceleyebilirsiniz.

## 🛠️ Adım 3: Taint Ekleyip Eşleşen Toleration’ı Test Edin

İlk iki Pod zamanlandıktan sonra worker’a taint ekleyin. `NoSchedule`, eşleşen toleration yoksa scheduler’ın yeni Pod’ları bu düğüme yerleştirmesini engeller; düğümde zaten çalışan Pod’ları tahliye etmez. `PreferNoSchedule` yumuşak bir kaçınma tercihidir. `NoExecute` ise çalışan Pod’ları tahliye edebileceğinden bu alıştırmada kullanılmamalıdır.

```bash
kubectl taint node "$NODE" tutorial-reserved=demo:NoSchedule
```

Sonraki iki Pod’u `taint-pods.yaml` dosyasına kaydedin. Toleration’ı olmayan Pod’un başka, taint’siz bir düğüme yerleşmemesi için ikisi de worker label’ını required affinity ile seçer. Yalnızca `placement-allowed`, taint ile tam olarak eşleşen anahtar, değer ve effect tanımına sahiptir.

```yaml filename="taint-pods.yaml"
apiVersion: v1
kind: Pod
metadata:
  name: placement-blocked
spec:
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
          - matchExpressions:
              - key: tutorial-scheduling
                operator: In
                values:
                  - target
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
---
apiVersion: v1
kind: Pod
metadata:
  name: placement-allowed
spec:
  affinity:
    nodeAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        nodeSelectorTerms:
          - matchExpressions:
              - key: tutorial-scheduling
                operator: In
                values:
                  - target
  tolerations:
    - key: tutorial-reserved
      operator: Equal
      value: demo
      effect: NoSchedule
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: 10m
          memory: 16Mi
```

Pod’ları oluşturun, durumlarını ve node atamalarını inceleyin:

```bash
kubectl apply -n "$NS" -f taint-pods.yaml
kubectl get pods -n "$NS" -o wide
kubectl describe pod -n "$NS" placement-allowed
```

`placement-blocked`, required affinity’si taint’li düğümü seçtiği ve eşleşen toleration içermediği için `Pending` kalmalıdır. `placement-allowed` ise `$NODE` üzerinde `Running` olmalıdır. Worker’ı seçen node affinity’dir; toleration yalnızca eşleşen `NoSchedule` taint’inin engelini kaldırır. Toleration tek başına Pod’u bir düğüme çekmez. Kubernetes, eşleşen toleration’ı olmayan taint’leri filtreler; dolayısıyla başka bir taint zamanlamayı hâlâ engelleyebilir. Üç effect’in nasıl işlendiği [taint ve toleration belgelerinde](https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/) açıklanır.

## 🧪 Adım 4: Pending Pod’un Nedenini Bulun

Karşılanmayan kısıtı belirlemek için Pod olaylarını ve node durumunu inceleyin. Scheduler mesajları kümedeki diğer düğümlere ve kısıtlara bağlı olarak değişebilir; `FailedScheduling` olayı genellikle ilgili filtreyi belirtir.

```bash
kubectl describe pod -n "$NS" placement-blocked
kubectl get events -n "$NS" --sort-by=.metadata.creationTimestamp
kubectl get node "$NODE" -L tutorial-scheduling
kubectl describe node "$NODE"
```

Bu testte `untolerated taint` ifadesinden söz eden bir `FailedScheduling` olayı beklenir. Affinity uyuşmazlığı, label’ın eksik veya farklı yazılmış olabileceğini gösterir. CPU ya da bellek yetersizliği, zamanlamaya kapalı bir node veya başka bir toleration gerektiren taint de Pod’u Pending bırakabilir. Pod’un required affinity ve toleration değerlerini node’un label ve taint’leriyle karşılaştırın; olayı susturmak için tüm taint’lere izin veren geniş kapsamlı bir toleration eklemeyin. Ek kontroller için [resmî Pod hata ayıklama rehberine](https://kubernetes.io/docs/tasks/debug/debug-application/debug-pods/) bakın. Pod’un zamanlama kurallarını değiştirecekseniz manifesti güncelleyin ve alıştırma Pod’unu yeniden oluşturun.

## 🛠️ Adım 5: Lab Kaynaklarını ve Node Değişikliklerini Kaldırın

Önce bu çalıştırma için oluşturduğunuz benzersiz namespace’i, ardından worker’a eklediğiniz tam taint ve label’ı kaldırın. Bu komutlar diğer namespace’lere, label’lara ve taint’lere dokunmaz.

```bash
kubectl delete namespace "$NS" --wait=true
kubectl taint node "$NODE" tutorial-reserved=demo:NoSchedule-
kubectl label node "$NODE" tutorial-scheduling-
```

Özel label’ın kaldırıldığını ve alıştırma taint’inin artık görünmediğini doğrulayın. Çıktıdaki diğer node taint’leri kümeye ait olabilir; bunları değiştirmeyin.

```bash
kubectl get node "$NODE" -o jsonpath='{.metadata.labels.tutorial-scheduling}{"\n"}{.spec.taints}{"\n"}'
```

İlk satır boş olmalı; taint listesinde `tutorial-reserved=demo:NoSchedule` bulunmamalıdır.

---

## 🏁 Sonuç

Required node affinity aday düğümleri filtreler, preferred affinity uygun düğümlere öncelik verir, taint’ler ise eşleşen toleration yoksa Pod’ları dışarıda tutar. Bu alıştırmada worker’ı affinity seçti, toleration da Pod’un `NoSchedule` taint’inden geçmesine izin verdi. Bu kuralları üretimde kullanmadan önce node label ve taint’lerini küme genelindeki politikalarla birlikte gözden geçirin, kapasite ve arıza alanı gereksinimlerini doğrulayın ve uygun node bulunmadığında replica davranışını test edin.
