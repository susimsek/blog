---
title: 'Kubernetes ResourceQuota ve LimitRange ile Namespace Kaynaklarını Sınırlama'
publishedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'ResourceQuota ile namespace genelinde kaynak bütçesi, LimitRange ile container varsayılanları belirleyin; kabul edilen ve reddedilen iş yüklerini güvenle test edin.'
thumbnail: '/images/kubernetes-resourcequota-limitrange-thumbnail.webp'
readingTime: '7 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: containerization
    name: Konteynerizasyon
    color: orange
---

Bir namespace birçok iş yükünü barındırabilir; bu nedenle tek bir Deployment üzerindeki limit, toplam küme tüketimini kontrol etmek için yeterli değildir. Bu öğreticide namespace için CPU, bellek ve Pod sayısı bütçesi tanımlayacak, ardından `LimitRange` ile güvenli varsayılanlar ve container başına sınırlar belirleyeceksiniz.

## 🌟 Neler Oluşturacaksınız?

`ResourceQuota`, bir namespace genelindeki toplam kullanımı sınırlar. `LimitRange` ise Pod veya container kabul edilirken varsayılanlar ve sınırlar uygular. Farklı sorunları çözerler: quota ortak bütçedir, limit range ise her iş yükünün bu bütçeye uyacak değerlerle tanımlanmasına yardımcı olur.

Laboratuvar, geçici bir namespace ve küçük bir `pause` iş yükü kullanır. Kota sınırını aşan bir Pod isteğini özellikle göndereceksiniz; böylece üretim namespace’ini etkilemeden admission hatasını tanıyabilirsiniz.

## 📋 Gereksinimler

- Namespace, quota, limit range ve Pod oluşturma yetkisi olan bir Kubernetes kümesi ve `kubectl` context’i.
- İki küçük Pod’u çalıştırmaya yetecek küme kapasitesi.
- `kubectl` çalıştırabilen bir shell. Herhangi bir kaynak uygulamadan önce seçili kümeyi doğrulayın:

```bash
kubectl config current-context
kubectl get nodes
```

Context, kullanacağınız test veya geliştirme kümesini göstermeli ve düğümler `Ready` olmalıdır.

## 🛠️ Adım 1: İzole Bir Namespace Oluşturun

Kota başka uygulamaları etkilemesin diye özel bir namespace kullanın. Aynı dosya, toplam CPU ve bellek istekleri ile limitleri ve en fazla Pod sayısı için bütçe oluşturur.

```yaml filename="namespace-budget.yaml"
apiVersion: v1
kind: Namespace
metadata:
  name: quota-lab
---
apiVersion: v1
kind: ResourceQuota
metadata:
  name: workload-budget
  namespace: quota-lab
spec:
  hard:
    pods: '10'
    requests.cpu: '1'
    requests.memory: 2Gi
    limits.cpu: '4'
    limits.memory: 4Gi
```

Uygulayın ve başlangıç kullanımını inceleyin:

```bash
kubectl apply -f namespace-budget.yaml
kubectl describe resourcequota workload-budget -n quota-lab
```

Beklenen sonuç: quota oluşturulur ve 10 Pod, 1 CPU çekirdeği ve 2 GiB istek belleği; ayrıca 4 CPU çekirdeği ve 4 GiB limit belleği gösterir. Henüz iş yükü oluşturulmadığı için mevcut kullanım sıfır olmalıdır.

## 🛠️ Adım 2: Container Varsayılanlarını ve Sınırlarını Belirleyin

Aşağıdaki limit range, bir container bu değerleri belirtmediğinde istek ve limit atar. Ayrıca istek veya limiti minimum ve maksimum değerlerin dışında olan container’ları reddeder.

```yaml filename="container-limits.yaml"
apiVersion: v1
kind: LimitRange
metadata:
  name: container-defaults
  namespace: quota-lab
spec:
  limits:
    - type: Container
      min:
        cpu: 50m
        memory: 64Mi
      max:
        cpu: '1'
        memory: 1Gi
      defaultRequest:
        cpu: 100m
        memory: 128Mi
      default:
        cpu: 500m
        memory: 512Mi
```

```bash
kubectl apply -f container-limits.yaml
kubectl describe limitrange container-defaults -n quota-lab
```

Beklenen sonuç: namespace’te yapılandırılan varsayılanları ve sınırları içeren bir `LimitRange` görünür. Kubernetes varsayılanları yeni Pod’lar kabul edilirken uygular; mevcut Pod’lar geriye dönük değişmez. Açık bir istek olmadan varsayılan limit vermek, etkin isteği de etkileyebilir. Bu nedenle atlanan değerlerin boş kalacağını varsaymak yerine oluşan Pod spec’ini inceleyin.

## ▶️ Adım 3: Bütçeye Uyan Bir İş Yükü Kabul Edin

Bu Deployment, Pod başına 100 millicore CPU ve 128 MiB bellek isteyen iki Pod oluşturur. Açık değerler kota hesabını görünür kılar ve ilk örnekte varsayılanlara bağımlılığı önler.

```yaml filename="quota-demo.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: quota-demo
  namespace: quota-lab
spec:
  replicas: 2
  selector:
    matchLabels:
      app: quota-demo
  template:
    metadata:
      labels:
        app: quota-demo
    spec:
      containers:
        - name: pause
          image: registry.k8s.io/pause:3.10
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 500m
              memory: 256Mi
```

```bash
kubectl apply -f quota-demo.yaml
kubectl rollout status deployment/quota-demo -n quota-lab --timeout=120s
kubectl get pods -n quota-lab
kubectl describe resourcequota workload-budget -n quota-lab
```

Beklenen sonuç: iki Pod da `Ready` olur. Quota, toplam `200m` CPU ve `256Mi` istek belleği kullanımını; izin verilen 4 CPU çekirdeğinin `1` tanesinin ve 4 GiB limit belleğinin `512Mi` kadarının kullanıldığını göstermelidir.

## 🧪 Adım 4: Kota Reddini Gözlemleyin

Aşağıdaki Pod, container başına üst sınırı aşmadan 1 CPU çekirdeği ister. Mevcut iki Pod'un toplam 200m isteğiyle birlikte bu değer namespace'in 1 çekirdek olan `requests.cpu` kotasını aşar. Kubernetes isteği kısmen karşılamak yerine Pod admission'ını reddetmelidir.

```yaml filename="over-budget-pod.yaml"
apiVersion: v1
kind: Pod
metadata:
  name: over-budget
  namespace: quota-lab
spec:
  containers:
    - name: pause
      image: registry.k8s.io/pause:3.10
      resources:
        requests:
          cpu: '1'
          memory: 128Mi
        limits:
          cpu: '1'
          memory: 256Mi
```

```bash
kubectl apply -f over-budget-pod.yaml
kubectl get pods -n quota-lab
kubectl describe resourcequota workload-budget -n quota-lab
```

Beklenen sonuç: `kubectl apply` isteğin kotayı aştığını bildirir ve `over-budget` Pod’u oluşturulmaz. Kota denetimi bir admission kararıdır; istek Pod zamanlamaya ulaşmadan başarısız olabilir. Beklenmedik biçimde kabul edilirse manifestin `quota-lab` hedeflediğini ve kotanın bu namespace’te etkin olduğunu kontrol edin.

## 🧪 Adım 5: Varsayılanları Doğrulayın ve Temizleyin

Kabul edilen Pod spec’inde `LimitRange` varsayılanlarını görmek için kaynak değerleri belirtmeyen geçici bir Pod oluşturun.

```bash
kubectl run defaults-check \
  --image=registry.k8s.io/pause:3.10 \
  --restart=Never \
  -n quota-lab
kubectl get pod defaults-check -n quota-lab \
  -o jsonpath='{.spec.containers[0].resources}'
kubectl delete namespace quota-lab
```

JSON çıktısında varsayılan istek ve limit değerleri bulunmalıdır. Geçici namespace’i silmek laboratuvar iş yüklerini ve namespace kapsamındaki denetimleri kaldırır. Paylaşılan bir kümede bu alıştırma için oluşturmadığınız namespace’i silmeyin.

---

## 🏁 Sonuç

`ResourceQuota` namespace genelinde bir üst sınır sunarken `LimitRange` container başına varsayılanlar ve doğrulama sınırları sağlar. Birlikte kaynak kabulünü öngörülebilir kılarlar; ancak düğüm kapasitesi ayırmaz veya iş yükü boyutlandırmasının yerini almazlar. Üretimde kullanmadan önce bütçeyi ölçülen iş yükleriyle karşılaştırın, controller’ların tepe replica sayısını test edin ve namespace sınıra ulaşmadan önce kullanım uyarıları ekleyin.
