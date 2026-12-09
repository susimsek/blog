---
title: 'Kubernetes VPA ile Pod Kaynaklarını Ayarlama: Öneriler ve Güncelleme Modları'
publishedDate: '2026-07-03'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Örnek bir Deployment için VPA politikası kurun, sınırlandırılmış CPU ve bellek önerilerini inceleyin; Off, Initial, kullanımdan kaldırılan Auto ve Recreate modlarını güvenle karşılaştırın.'
thumbnail: '/images/kubernetes-vpa-pod-resource-recommendations-update-modes-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: kubernetes-autoscaling
    name: Kubernetes Otomatik Ölçekleme
    color: green
---

CPU ve bellek istekleri, Kubernetes'in bir pod'u nereye zamanlayabileceğini belirler; ancak elle seçilen değerler çoğu zaman gerçek iş yükünün gereksinimlerinden uzaklaşır. Vertical Pod Autoscaler (VPA), gözlenen kullanımdan öğrenerek daha uygun istekler önerir; bu önerilerin yalnızca tavsiye olarak kalacağını veya pod'ları etkileyeceğini güncelleme modu belirler. Bu öğreticide küçük ve silinebilir bir iş yükü kurup pod yenileme davranışını etkinleştirmeden önce önerileri inceleyeceksiniz.

## 🌟 Neler Öğreneceksiniz

VPA, Deployment'ı düzenleyen tek bir denetleyiciden değil, birlikte çalışan bileşenlerden oluşur. Recommender kullanım geçmişinden kaynak önerileri hesaplar, updater güncellenmesi gereken çalışan pod'ları seçer, admission controller ise pod oluşturulurken VPA değerlerini uygular. VPA, Deployment'ın pod şablonunu değiştirmez ve replika sayısını ölçeklemez. Hata ayıklarken veya VPA'yı HorizontalPodAutoscaler (HPA) ile birlikte kullanırken bu ayrımlar önemlidir.

Öneride her container için `target`, `lowerBound`, `upperBound` ve `uncappedTarget` alanları bulunur. `target` önerilen istektir; alt ve üst sınırlar bir aralık gösterir, `uncappedTarget` ise yapılandırılmış kaynak politikasıyla sınırlandırılmadan önceki hedefi belirtir. Bunlar kapasite kararı için girdilerdir; bir node'da yer bulunduğunun garantisi değildir. Güncel alanlar ve mod açıklamaları için upstream [VPA hızlı başlangıç](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/quickstart.md) ve [VPA API türlerine](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/pkg/apis/autoscaling.k8s.io/v1/types.go) bakın.

## 📋 Gereksinimler

- Namespace, Deployment, pod, PodDisruptionBudget ve VPA nesneleri oluşturma yetkisi bulunan, `kubectl` bağlamı ayarlanmış geçici bir Kubernetes kümesi.
- Kullanılmayan bir `vpa-lab` namespace'i; temizlik namespace'in tamamını siler.
- Recommender, updater ve admission controller bileşenleriyle birlikte kurulu VPA ve `verticalpodautoscalers.autoscaling.k8s.io` CRD'si. Kurulum küme sağlayıcısına göre değişir; [upstream kurulum kılavuzunu](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/installation.md) izleyin.
- Genellikle Metrics Server'ın sağladığı çalışan bir Kaynak Metrikleri API'si. Örnekte Kubernetes imaj kayıtçısından `ubuntu-slim` imajı ve bu imajda bulunan bir kabuk komutu kullanılır.
- İki örnek pod için yeterli boş CPU ve bellek. Devam etmeden hedef bağlamı kontrol edin:

```bash
kubectl config current-context
kubectl get nodes
kubectl get crd verticalpodautoscalers.autoscaling.k8s.io
```

Üretim namespace'i yerine test kümesi kullanın: `Recreate` pod tahliye edebilir. Aşağıdaki komutlar örnekteki tüm kaynakları `vpa-lab` namespace'inde tutar.

## 🛠️ Adım 1: Yalıtılmış Bir İş Yükü Oluşturun

Başlangıç istekleri bilerek düşük tutulmuş iki replikalı bir Deployment ve CPU iş yükü oluşturun. Örnekte ağ servisi açılmaz; döngü, recommender'ın gözlem toplamasına yetecek etkinlik üretir. PodDisruptionBudget gönüllü bir tahliye sırasında bir replikayı kullanılabilir bırakır; ancak tek başına uygulamayı yüksek erişilebilir yapmaz.

```bash
kubectl create namespace vpa-lab

kubectl apply -n vpa-lab -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: vpa-demo
spec:
  replicas: 2
  selector:
    matchLabels:
      app: vpa-demo
  template:
    metadata:
      labels:
        app: vpa-demo
    spec:
      securityContext:
        runAsNonRoot: true
        runAsUser: 65534
      containers:
        - name: worker
          image: registry.k8s.io/ubuntu-slim:0.14
          command: ["/bin/sh", "-c"]
          args: ["while true; do timeout 0.5s yes >/dev/null; sleep 0.5; done"]
          resources:
            requests:
              cpu: 100m
              memory: 50Mi
            limits:
              cpu: "1"
              memory: 256Mi
---
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: vpa-demo
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app: vpa-demo
EOF

kubectl rollout status deployment/vpa-demo -n vpa-lab --timeout=120s
kubectl top pods -n vpa-lab -l app=vpa-demo
```

Beklenen sonuç: iki pod da `Ready` olur ve `kubectl top` CPU ile bellek değerlerini döndürür. Metrikler kullanılamıyorsa VPA çıktısını yorumlamadan önce Kaynak Metrikleri API'sini düzeltin; boş bir öneri, tanımlı isteklerin doğru olduğunu göstermez.

## 🧪 Adım 2: Pod'ları Değiştirmeden Öneri İsteyin

`Off` moduyla başlayın. Böylece recommender Deployment'ı gözlemlerken updater ve admission controller pod'lara dokunmaz. Kaynak politikası öneriyi bu küçük laboratuvara uygun bir aralıkla sınırlar; üretim değerlerini bu örnekten kopyalamayın, kapasite analizinden ve yük testlerinden çıkarın.

```bash
kubectl apply -n vpa-lab -f - <<'EOF'
apiVersion: autoscaling.k8s.io/v1
kind: VerticalPodAutoscaler
metadata:
  name: vpa-demo
spec:
  targetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: vpa-demo
  updatePolicy:
    updateMode: "Off"
  resourcePolicy:
    containerPolicies:
      - containerName: "*"
        controlledResources: ["cpu", "memory"]
        minAllowed:
          cpu: 50m
          memory: 32Mi
        maxAllowed:
          cpu: "1"
          memory: 512Mi
EOF

kubectl get vpa vpa-demo -n vpa-lab -o yaml
kubectl describe vpa vpa-demo -n vpa-lab
```

Recommender'ın kullanım toplaması için zaman tanıyın; upstream örneğinde ilk önerinin birkaç dakika sürebileceği belirtilir. `status.recommendation.containerRecommendations` alanını ve VPA koşullarını inceleyin. `RecommendationProvided` koşulu ve container hedef değerleri önerinin hazır olduğunu gösterir. `target` değerini sınırlarla ve `kubectl top` çıktısıyla karşılaştırın; kısa süreli bir örnek, temsili yoğun trafik veya mevsimsel yükün yerini tutmaz. `Off`, çalışan pod'ları değiştirmeden inceleme yapmak ve aşamalı bir başlangıç verisi toplamak için uygundur.

## ▶️ Adım 3: Önerileri Yalnızca Yeni Pod'lara Uygulayın

:::warning
Politikayı `Initial` olarak değiştirin. Admission controller yeni pod kabul edilirken önerilen istekleri ayarlayabilir; ancak bu modda updater mevcut pod'ları yeniden yazmaz. Bu geçici laboratuvarda Deployment'ın pod'ları admission sürecinden yeniden oluşturması için iki örnek pod'u silin. Doğrudan silme PDB'yi atlar ve geçici kesintiye yol açar; bu işlemi kullanılabilirliği önemli bir iş yükünde uygulamayın.
:::

```bash
kubectl patch vpa vpa-demo -n vpa-lab --type=merge \
  -p '{"spec":{"updatePolicy":{"updateMode":"Initial"}}}'
kubectl delete pods -n vpa-lab -l app=vpa-demo --wait=true
kubectl rollout status deployment/vpa-demo -n vpa-lab --timeout=120s
kubectl get pods -n vpa-lab -l app=vpa-demo \
  -o custom-columns=NAME:.metadata.name,CPU:.spec.containers[0].resources.requests.cpu,MEMORY:.spec.containers[0].resources.requests.memory
```

Beklenen sonuç: Deployment iki pod'u geri getirir; admission öneriyi uygulamış mı diye kaynak isteklerini inceleyin. Mod değişmeden önce var olan bir pod geriye dönük olarak yeniden boyutlandırılmaz. İstekler değişmediyse admission-controller webhook'unun sağlıklı olduğunu ve önerinin hazır bulunduğunu doğrulayın. `Initial`, yeni replikaların güncel boyutlandırmayı kullanmasını, çalışan örneklerin ise planlı başka bir yeniden başlatmaya kadar sabit kalmasını istediğiniz iş yüklerine uygundur.

## 🛠️ Adım 4: Çalışan Pod'ları Güncelleme Modunu Bilinçli Seçin

`Recreate`, pod oluşturulurken istekleri uygular ve kaynaklarda anlamlı bir güncelleme gerektiğinde updater'ın mevcut pod'u tahliye etmesine izin verir. Pod'u yöneten controller yenisini oluşturur; admission yeni istekleri ayarlayabilir. Updater PodDisruptionBudget'a uyar; yine de değişikliğin sağlıklı sonuçlanması node kapasitesine, readiness'e ve uygulamanın kapanış davranışına bağlıdır. Modu açıkça etkinleştirdikten sonra test namespace'ini izleyin:

```bash
kubectl patch vpa vpa-demo -n vpa-lab --type=merge \
  -p '{"spec":{"updatePolicy":{"updateMode":"Recreate"}}}'
kubectl get pods -n vpa-lab -l app=vpa-demo --watch
```

Tahliye hemen gerçekleşmeyebilir: öneri yeterince farklı olmalı ve updater'ın güvenlik kontrolleri değişikliğe izin vermelidir. İzlemeyi Ctrl-C ile durdurun. `Auto` kullanmayın; güncel upstream VPA belgelerinde kullanımdan kaldırılmıştır ve `Recreate` ile eşdeğer tanımlanır. Kesinti davranışını yapılandırmada açıkça göstermek için doğrudan bir mod seçin.

Güncel VPA sürümleri ayrıca önce yerinde yeniden boyutlandırmayı deneyip gerekirse yeniden oluşturmaya dönen `InPlaceOrRecreate` ve yerinde boyutlandırma mümkün olmadığında tahliye yapmayan `InPlace` modlarını belgeliyor. Kullanılabilirlikleri VPA sürümüne, feature gate'lere ve Kubernetes desteğine bağlıdır; birini seçmeden önce upstream [yerinde güncelleme notlarını](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/features.md#in-place-updates-inplaceorrecreate) inceleyin. HPA CPU kullanım oranına göre ölçekleniyorsa, bu oranı belirleyen CPU isteklerini VPA'nın aynı anda değiştirmesinden kaçının; bu durum için [VPA SSS'sinde](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/faq.md#how-can-i-configure-vpa-to-manage-only-specific-resources) kaynağa özel politikalar anlatılır.

---

## 🏁 Sonuç

VPA ölçüm, öneri ve uygulama aşamalarını birbirinden ayırır: sınırlandırılmış önerileri incelemek için `Off` ile başlayın, admission anında boyutlandırma için `Initial` kullanın, pod yenilemenin kontrollü biçimde yapılabileceği durumlarda `Recreate` seçin. Bu laboratuvardan sonra üretime geçişi geçmiş yoğun trafikle önerileri karşılaştırarak, kesinti bütçesini ve boş kapasiteyi doğrulayarak, ayrıca geri alma ve uygulama kapanışını staging kümesinde deneyerek sağlamlaştırın. İşiniz bittiğinde geçici namespace'i `kubectl delete namespace vpa-lab` komutuyla kaldırın.
