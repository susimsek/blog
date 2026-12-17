---
title: 'Argo Rollouts ile Kubernetes’te Canary ve Blue-Green Yayın'
publishedDate: '2026-09-28'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Argo Rollouts ile canary ve blue-green örnekleri kurun, promotion öncesi duraklatın, preview sürümünü inceleyin ve replica ağırlığının ne zaman trafik yönlendirmeye ihtiyaç duyduğunu anlayın.'
thumbnail: '/images/argo-rollouts-canary-blue-green-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: argocd
    name: Argo CD
    color: orange
  - id: gitops
    name: GitOps
    color: purple
---

Deployment, Pod’ları değiştirir; ancak yeni sürüm üretim trafiği almadan önce tek başına bir inceleme noktası sunmaz. Argo Rollouts, Kubernetes’e aşamalı yayın stratejileri ekler. Bu rehberde operatörün adayı inceleyip promotion yapabileceği belirgin bir bekleme noktasıyla manuel canary ve blue-green yayınlarını uygulayacaksınız.

## 🌟 Neler Oluşturacaksınız?

Canary örneği yeni ReplicaSet’i aşamalar halinde büyütür ve manuel bir adımda bekler. Trafik yönlendirici yoksa `setWeight`, canary replica sayısının oranını belirler; kesin bir HTTP trafik yüzdesi sağlamaz. Blue-green örneğinde aktif Service kararlı ReplicaSet’e, preview Service ise promotion gerçekleşene kadar adaya yönelir.

Canary ve blue-green alternatif stratejilerdir. Argo Rollouts, Argo CD’den ayrı bir controller ve custom resource’tur; ancak GitOps iş akışında Argo CD tarafından yönetilebilir.

```mermaid
flowchart LR
  accTitle: Yayına alma stratejileri
  accDescr: Canary aday replika sayısını artırır, duraklar ve ardından ilerletilir veya iptal edilir. Active Service kararlı ReplicaSet'e, preview Service adaya yönlendirir; ilerletme aktif trafiği değiştirir.
  Canary[Canary güncellemesi] --> Weight[Aday replica sayısını artır]
  Weight --> Pause[Manuel bekleme]
  Pause --> Decision[Promotion veya abort]
  Active[Active Service] --> Stable[Kararlı ReplicaSet]
  Preview[Preview Service] --> Candidate[Aday ReplicaSet]
  Active -.->|promotion sonrası| Candidate
```

Buradaki `--watch` komutları durumu izlemeye devam eder. Beklenen sağlıklı veya duraklatılmış durum göründüğünde devam etmeden önce `Ctrl+C` ile izlemeyi durdurun; bu işlem Rollout'u durdurmaz.

## 📋 Gereksinimler

- `kubectl` yapılandırılmış ve Rollout, Deployment, Service oluşturma izni olan test Kubernetes kümesi.
- [Resmi kurulum rehberini](https://argo-rollouts.readthedocs.io/en/stable/installation/) izleyerek kurulmuş Argo Rollouts controller’ı ve CRD’si. Controller ve CRD olmadan `Rollout` manifesti uygulanamaz.
- Rollout’u izlemek, promotion yapmak ve iptal etmek için `kubectl-argo-rollouts` eklentisi.
- Güncelleme sırasında eski ve aday replica’ların birlikte çalışmasına yetecek küme kapasitesi.

Custom resource definition’ın bulunduğunu doğrulayın ve küme context’ini kontrol edin:

```bash
kubectl config current-context
kubectl get crd rollouts.argoproj.io
```

## 🛠️ Adım 1: Canary Rollout Dağıtın

Bu örnek beş replica ile başlar. Aday ReplicaSet’i yüzde 20’ye çıkarır, operatör için duraklar, ardından yüzde 50 ve yüzde 100’e ilerler. Trafik yönlendirici yapılandırılmadığından normal Service uygulama Pod’larını seçer. Pod’lar dengeli dağıtıldığında replica oranı yaklaşık trafik dağılımı sağlar; kesin istek yüzdesini garanti etmez.

```yaml filename="rollout-canary.yaml" {23-30}
apiVersion: argoproj.io/v1alpha1
kind: Rollout
metadata:
  name: rollout-canary
spec:
  replicas: 5
  revisionHistoryLimit: 3
  selector:
    matchLabels:
      app: rollout-canary
  template:
    metadata:
      labels:
        app: rollout-canary
    spec:
      containers:
        - name: rollouts-demo
          image: argoproj/rollouts-demo:blue
          ports:
            - name: http
              containerPort: 8080
  strategy:
    canary:
      steps:
        - setWeight: 20
        - pause: {}
        - setWeight: 50
        - pause:
            duration: 30s
        - setWeight: 100
---
apiVersion: v1
kind: Service
metadata:
  name: rollout-canary
spec:
  selector:
    app: rollout-canary
  ports:
    - name: http
      port: 80
      targetPort: http
```

Manifesti uygulayın ve ilk kararlı sürümü inceleyin:

```bash
kubectl apply -f rollout-canary.yaml
kubectl argo rollouts get rollout rollout-canary
```

Beklenen sonuç: Rollout beş sağlıklı replica bildirir. Adayı güncellemek için `rollout-canary.yaml` içindeki image etiketini `blue` yerine `green` yapın ve dosyayı tekrar uygulayın:

```bash
kubectl apply -f rollout-canary.yaml
kubectl argo rollouts get rollout rollout-canary --watch
```

Controller yeni bir ReplicaSet oluşturmalı ve boş `pause` adımında, canary replica ağırlığını ayarladıktan sonra durmalıdır. Bu örneğin yeni revision’ını başlatmak için yalnızca image etiketini değiştirmek yeterlidir.

## 🧪 Adım 2: Canary’yi İnceleyin, Promotion Yapın veya İptal Edin

Manuel bekleme noktasında yeni sürümün replica sayısını artırmadan önce adayın durumunu, event’lerini ve uygulama sinyallerini kontrol edin.

```bash
kubectl argo rollouts get rollout rollout-canary
kubectl describe rollout rollout-canary
kubectl get pods -l app=rollout-canary
```

Kalan adımlara devam etmek için promotion yapın:

```bash
kubectl argo rollouts promote rollout-canary
kubectl argo rollouts get rollout rollout-canary --watch
```

Beklenen sonuç: Rollout yeni ReplicaSet üzerinde yüzde 100’e ulaşır ve sağlıklı replica’ları bildirir. Aday sağlıklı değilse promotion yerine Rollout’u durdurun:

```bash
kubectl argo rollouts abort rollout-canary
```

Abort, ilerlemeyi durdurur ve stratejiye göre trafik/replica sahipliğini kararlı sürüme döndürür. Son durumu ve uygulama davranışını yine de doğrulayın; komutun başarılı yanıtını tüm kullanıcı isteklerinin düzeldiğine kanıt saymayın.

## 🛠️ Adım 3: Açık Bir Blue-Green Preview Tanımlayın

Blue-green iki Service kullanır. `activeService` üretim trafiğini, `previewService` ise promotion öncesinde adayı temsil eder. Otomatik promotion’ı kapatmak, adayı elle doğrulayabilmeniz için bekletir.

```yaml filename="rollout-blue-green.yaml" {47-50}
apiVersion: v1
kind: Service
metadata:
  name: rollout-bluegreen-active
spec:
  selector:
    app: rollout-bluegreen
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: v1
kind: Service
metadata:
  name: rollout-bluegreen-preview
spec:
  selector:
    app: rollout-bluegreen
  ports:
    - name: http
      port: 80
      targetPort: http
---
apiVersion: argoproj.io/v1alpha1
kind: Rollout
metadata:
  name: rollout-bluegreen
spec:
  replicas: 3
  revisionHistoryLimit: 3
  selector:
    matchLabels:
      app: rollout-bluegreen
  template:
    metadata:
      labels:
        app: rollout-bluegreen
    spec:
      containers:
        - name: rollouts-demo
          image: argoproj/rollouts-demo:blue
          ports:
            - name: http
              containerPort: 8080
  strategy:
    blueGreen:
      activeService: rollout-bluegreen-active
      previewService: rollout-bluegreen-preview
      autoPromotionEnabled: false
```

Önce blue sürümünü uygulayın ve Rollout sağlıklı duruma gelip active Service bu sürüme yönelene kadar bekleyin:

```bash
kubectl apply -f rollout-blue-green.yaml
kubectl argo rollouts get rollout rollout-bluegreen --watch
```

Ardından `rollout-blue-green.yaml` dosyasında image etiketini `blue` yerine `green` yapıp dosyayı yeniden uygulayın:

```bash
kubectl apply -f rollout-blue-green.yaml
kubectl argo rollouts get rollout rollout-bluegreen --watch
```

Beklenen sonuç: preview Service yeni ReplicaSet’e yönelirken active Service kararlı sürümde kalır. Yerel kontrol için bir terminalde preview Service’i port-forward edin, diğerinde istek gönderin:

```bash
kubectl port-forward service/rollout-bluegreen-preview 8080:80
```

```bash
curl --fail http://127.0.0.1:8080/
```

Örnek sayfa aday sürümden yanıt vermelidir. Promotion kararını verene kadar üretim kontrollerini salt okunur tutun.

## ▶️ Adım 4: Blue-Green Sürümünü Promotion Edin ve Doğrulayın

Preview kontrolleri başarılı olduktan sonra active Service’i yeni ReplicaSet’e geçirmek için promotion yapın.

```bash
kubectl argo rollouts promote rollout-bluegreen
kubectl argo rollouts get rollout rollout-bluegreen --watch
kubectl get endpoints rollout-bluegreen-active
```

Beklenen sonuç: Rollout sağlıklı duruma gelir ve active Service endpoint’leri hazır aday Pod’ları gösterir. Aday kontrolleri geçemezse promotion yapmayın; Rollout’u inceleyip iptal edin:

```bash
kubectl argo rollouts abort rollout-bluegreen
```

Controller Service selector’larını ve ReplicaSet’leri yönetir. Üretilen `rollouts-pod-template-hash` selector’ını elle değiştirmeyin. İşiniz bittiğinde yalnızca örnek kaynakları kaldırın:

```bash
kubectl delete -f rollout-blue-green.yaml
kubectl delete -f rollout-canary.yaml
```

---

## 🏁 Sonuç

Canary adayı aşamalar halinde açar; blue-green ise ayrı bir preview adresi tutar ve promotion sırasında active Service’i değiştirir. Trafik yönlendiriciyle bütünleştirilmedikçe replica ağırlıkları kesin trafik yüzdesi değildir. Üretimde rollout analizini servis hata ve gecikme metriklerine bağlayın, geri alma sorumluluğunu belirleyin ve her promotion öncesinde gözlemlenebilir bir sağlık kontrolü zorunlu kılın.
