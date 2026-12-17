---
title: 'Kubernetes Pod Priority ve Preemption Uygulaması'
publishedDate: '2026-11-25'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
summary: 'Tek kullanımlık bir Kubernetes kümesinde Pod önceliğinin ve preemption davranışının zamanlamayı nasıl etkilediğini ve risklerini inceleyin.'
thumbnail: '/images/kubernetes-pod-priority-preemption-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Kapasite kısıtlı olduğunda bekleyen bir Pod'un daha az önemli işlerden önce çalışması gerekebilir. Kubernetes önceliği zamanlama sırasını etkiler ve yer açmak için zamanlayıcının daha düşük öncelikli Pod'ları kaldırmasına izin verebilir.

## 🌟 Neler Öğreneceksiniz?

İki PriorityClass oluşturup tek kullanımlık, tek düğümlü bir kümede yüksek öncelikli Pod'un düşük öncelikli Pod'u nasıl yerinden çıkardığını gözlemleyeceksiniz. Öncelik, kapasite rezervasyonu veya Pod'un çalışacağına dair bir garanti değil, sıralama mekanizmasıdır.

:::warning
Preemption kurban seçilen Pod'ları sonlandırır; istekleri kesebilir veya tamamlanmamış işlerin kaybına yol açabilir. PodDisruptionBudget (PDB), preemption sırasında yalnızca mümkün olduğunca dikkate alınır: zamanlayıcı PDB ihlalinden kaçınmaya çalışsa da PDB ile korunan Pod'ları yine de kurban seçebilir. Bu deneyi mevcut bir kümede, özellikle paylaşılan veya üretim kümesinde çalıştırmayın.
:::

## 📋 Gereksinimler

- Çalışan Docker motoru, en az 2 CPU ve 4 GB kullanılabilir belleği olan ve konteyner imajlarını indirebilen bir makine.
- `kind` v0.27.0 ve `kubectl` v1.32; örnek `kindest/node:v1.32.2` Kubernetes imajını ve `registry.k8s.io/pause:3.10` konteyner imajını kullanır. Bu kayıt sunucularına ağ erişimi gerekir.
- POSIX uyumlu bir kabuk ve yerel Docker konteynerleri oluşturma izni. Mevcut bir Kubernetes kümesi kullanılmaz.

Bu çalışma küme kapsamlı PriorityClass nesneleri oluşturur ve bir Pod'u bilerek siler. Ayrı kubeconfig kullanılsa da Docker konteynerleri ve indirilen imajlar yerel makine kaynaklarıdır. İmaj etiketleri bu deney için pratiktir ancak değişmez tedarik zinciri sabitlemesi değildir; üretimde doğrulanmış digest ve kurumunuzun imaj politikasını kullanın. Örnekte servis hesabı token'ı bağlanmaz ve kimlik bilgisi bulunmaz. Örnek, üretim izolasyonu veya yetkilendirmesi sağlamaz.

## ▶️ Adım 1: Yalıtılmış Küme Oluşturun

Bu çalışma için ayrı bir kabuk açıp Docker'ı seçin ve `priority-lab` adlı bir kümenin bulunmadığını kontrol edin. Listede varsa durun: temizleme komutu bu addaki kümeyi siler.

```bash
export KIND_EXPERIMENTAL_PROVIDER=docker
kind get clusters
```

Yeni bir çalışma dizini ve ayrı bir kubeconfig oluşturun. Herhangi bir hata olursa durun. `mkdir`, dizin zaten varsa bilerek hata verir; dosyaların üzerine yazmak yerine başka bir boş üst dizin seçin. Sonraki komutların tümünü aynı kabukta ve dizinde çalıştırın.

```bash
mkdir priority-lab
cd priority-lab
export KUBECONFIG="$PWD/kubeconfig"
kind create cluster --name priority-lab --image kindest/node:v1.32.2 --wait 120s
kubectl config current-context
kubectl get nodes
```

Bağlam `kind-priority-lab` olmalı ve tek düğüm `Ready` durumuna geçmelidir. Oluşturma başarısızsa Docker ve kayıt sunucusu erişimini kontrol edin; başka bir bağlamda devam etmeyin. Başarısız oluşturma geride bir küme bıraktıysa aşağıdaki temizleme adımını kullanın.

## 🛠️ Adım 2: Öncelikleri ve Pod'ları Tanımlayın

Aşağıdakini çalışma dizinine `priorities.yaml` olarak kaydedin. İki sınıf da varsayılan değildir; bu sınıfları kullanmayan mevcut Pod'lara ikisi de atanmaz.

```yaml filename="priorities.yaml"
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: lab-low
value: 100
globalDefault: false
description: Low priority lab workload
---
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: lab-high
value: 1000
globalDefault: false
preemptionPolicy: PreemptLowerPriority
description: High priority lab workload
```

Sınıfları uygulayıp bir namespace oluşturun. Ardından CPU istekleri aynı olan iki eksiksiz Pod manifesti üretin: her biri düğümün ayrılabilir CPU kapasitesinin yarısından biraz fazlasını ister. Zamanlayıcı gerçek CPU kullanımına değil isteklere baktığından, pause konteynerleri az CPU kullansa bile iki istek birlikte sığmaz.

```bash
kubectl apply -f priorities.yaml
kubectl create namespace priority-demo
CPU=$(kubectl get node priority-lab-control-plane -o jsonpath='{.status.allocatable.cpu}')
case "$CPU" in
  *m) CPU_M=${CPU%m} ;;
  *) CPU_M=$((CPU * 1000)) ;;
esac
REQUEST_M=$((CPU_M / 2 + 1))
printf 'Node allocatable: %sm; request per Pod: %sm\n' "$CPU_M" "$REQUEST_M"
for level in low high; do
  cat > "pod-$level.yaml" <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: lab-$level
  namespace: priority-demo
spec:
  priorityClassName: lab-$level
  automountServiceAccountToken: false
  terminationGracePeriodSeconds: 5
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: ${REQUEST_M}m
          memory: 16Mi
        limits:
          memory: 64Mi
EOF
done
```

Üretilen `pod-low.yaml` ve `pod-high.yaml` dosyaları sonraki adımların girdileridir. Örneğin ayrılabilir CPU kapasitesi `2000m` olan düğümde her Pod için `1001m` istenir. Bu yaklaşım, sistem Pod'larının isteklerinden sonra tek bir Pod'a yetecek kapasite kaldığını varsayar. Bellek limiti deney ayarıdır; üretim için boyutlandırma önerisi değildir.

## 🧪 Adım 3: Preemption Davranışını Gözlemleyin

Önce düşük öncelikli Pod'u başlatın ve rakibini oluşturmadan önce hazır olmasını bekleyin:

```bash
kubectl apply -f pod-low.yaml
kubectl -n priority-demo wait --for=condition=Ready pod/lab-low --timeout=180s
kubectl apply -f pod-high.yaml
kubectl -n priority-demo wait --for=condition=Ready pod/lab-high --timeout=180s
kubectl -n priority-demo get pods -o wide
kubectl -n priority-demo describe pod lab-high
kubectl -n priority-demo get events --sort-by=.lastTimestamp
```

Beklenen sonuç: `lab-high` Pod'u `Running` durumuna geçer; `lab-low` sonlandırılır ve bir controller tarafından yönetilmediği için yeniden oluşturulmaz. Olaylarda `Preempting` veya zamanlama mesajları görülebilir; metinleri ve saklanma süreleri değişebilir. Sonlandırma sırasında yüksek öncelikli Pod kısa süre bekleyebilir. `status.nominatedNodeName` aday düğümü gösterebilir ancak nihai yerleşimi garanti etmez.

Düşük öncelikli Pod beklemede kalırsa `kubectl -n priority-demo describe pod lab-low` çıktısını inceleyin: sistem istekleri yetersiz kapasite bırakmış veya imaj indirme başarısız olmuş olabilir. Yüksek öncelikli Pod beklemede kalırsa olaylarında yetersiz kaynak, imaj hatası veya zamanlayıcı kısıtı olup olmadığına bakın. Preemption her kısıtı çözemez: örneğin zamanlayıcı düğümler arası preemption yapmaz. Zaman aşımını preemption kanıtı saymayın.

## 🛠️ Adım 4: Daha Güvenli Bir Politika Seçin

Bir PriorityClass üzerinde `preemptionPolicy: Never`, Pod'larını kuyruktaki düşük öncelikli Pod'ların önüne alırken başkalarını yerinden çıkarmalarını engeller. Bu Pod'lar yine kaynak bekler ve daha yüksek öncelikli Pod'lar tarafından kendileri de yerinden çıkarılabilir. Bu, deneyde uygulanmayan alternatif bir politikadır.

Gerçek bir kümede öncelik kullanmadan önce yüksek öncelikli sınıfların oluşturulmasını ve kullanımını uygun yetkilendirme, admission kontrolleri ve öncelik kapsamlı ResourceQuota ile sınırlandırın. Sorunsuz kapanma ve toparlanmayı test edin, kritik iş yükleri için kapasite ayırın ve PDB'yi preemption'a karşı mutlak koruma olarak görmeyin. Öncelik, kaynak isteklerinin, limitlerin veya iş yüküne özgü erişilebilirlik tasarımının yerini almaz.

## 🛠️ Adım 5: Temizleyin

Küme adının bu çalışma için oluşturduğunuz ad olduğunu doğruladıktan sonra kümeyi ve yalnızca deney kubeconfig dosyasını silin. Bu işlem tek kullanımlık kümedeki tüm kaynakları yok eder; indirilen Docker imajlarını silmez. Yerel YAML dosyalarını ihtiyacınıza göre saklayabilir veya silebilirsiniz.

```bash
kind delete cluster --name priority-lab
rm -f ./kubeconfig
unset KUBECONFIG
unset KIND_EXPERIMENTAL_PROVIDER
```

Örnekler beklenen davranışı açıklar; bu yazı için uçtan uca canlı küme senaryosu çalıştırılmadı. Güncel ayrıntılar için [Kubernetes öncelik ve preemption belgelerine](https://kubernetes.io/docs/concepts/scheduling-eviction/pod-priority-preemption/) ve [öncelik kapsamlı ResourceQuota belgelerine](https://kubernetes.io/docs/concepts/policy/resource-quotas/#resource-quota-per-priorityclass) bakın.

---

## 🏁 Sonuç

Bu deney, kaynak istekleri ve PriorityClass sayesinde yüksek öncelikli bir Pod'un düşük öncelikli Pod'u nasıl yerinden çıkarabildiğini gösterir. Kesintinin kabul edilemediği durumlarda preemption yapmayan önceliği kullanın; bu yaklaşımı tek kullanımlık küme dışında uygulamadan önce kapasiteyi ve toparlanmayı ayrıca doğrulayın.
