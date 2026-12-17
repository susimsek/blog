---
title: 'Prometheus ile Kubernetes Metrikleri ve Alarmlar'
publishedDate: '2026-07-31'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-27'
summary: 'Kubernetes kaynak metriklerini Prometheus zaman serilerinden ayırın, HPA yapılandırın, işe yarar bir alarm tanımlayın ve iki veri akışını doğrulayın.'
thumbnail: '/images/kubernetes-observability-metrics-prometheus-alerts-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'cyan'
---

Kubernetes kaynak metrikleri ile izleme sistemi aynı işi yapmaz. Bu yazıda önce Metrics API'yi kontrol edecek, CPU metriklerini HorizontalPodAutoscaler'a bağlayacak, ardından Prometheus alarmı tanımlayıp doğrulayacağız. Prometheus ayrıca kurulur; Kubernetes kümesi varsayılan olarak bir Prometheus sunucusu sağlamaz.

## 🌟 İki Metrik Akışı Ne İçin Kullanılır?

Metrics Server, kubelet'lerden yakın zamana ait CPU ve bellek kullanımını toplar ve Kubernetes Metrics API üzerinden sunar. `kubectl top` komutu ve kaynak metriklerine dayalı HPA bu API'yi kullanır. Bu akış kısa süreli kaynak ölçümleri içindir; geçmişi tutan bir izleme veritabanı değildir.

Prometheus ise yapılandırılmış hedeflerden düzenli aralıklarla metrik toplar; zaman damgalı verileri sorgu, grafik ve alarm için saklar. Uygulama metriklerini ve dışa aktarıcıları zaman içinde izleyebilir, ancak varsayılan olarak HPA'nın metrik kaynağı haline gelmez. Kubernetes'in [gözlemlenebilirlik kılavuzu](https://kubernetes.io/docs/concepts/cluster-administration/observability/) ile [kaynak metrik hattı](https://kubernetes.io/docs/tasks/debug/debug-cluster/resource-metrics-pipeline/) yerleşik metrik akışını ve sınırlarını açıklar.

```mermaid
flowchart LR
  accTitle: Kubernetes metrikleri ve alarmları
  accDescr: Kubelet metrikleri Metrics Server ve Metrics API üzerinden HPA ile kubectl top'a ulaşır. Prometheus ise sorgular ve alarm kuralları için yapılandırılmış hedeflerden ayrıca veri toplar.
    Kubelet[Kubelet'ler] --> Metrics[Metrics Server]
    Metrics --> API[Metrics API]
    API --> HPA[Kaynak metrikli HPA]
    API --> Top[kubectl top]
    Targets[Yapılandırılmış hedefler] --> Prometheus[Prometheus]
    Prometheus --> Rules[Sorgular ve alarm kuralları]
```

## 📋 Gereksinimler

- Erişilebilir bir Kubernetes kümesi ve hedef bağlama ayarlı `kubectl`.
- Geçici bir namespace, Deployment ve HorizontalPodAutoscaler oluşturma izni.
- Metrics API adımları için kümeye kurulmuş Metrics Server. Bazı dağıtımlar bunu eklenti olarak kurar; mevcut olduğunu varsaymak yerine kontrol edin.
- Alarm adımları için kube-state-metrics'i tarayan, ayrıca kurulmuş bir Prometheus ve `PrometheusRule` CRD'siyle birlikte Prometheus Operator.

## 🛠️ Adım 1: Kaynak İstekleri Tanımlanmış Bir İş Yükü Dağıtın

HPA'nın CPU kullanım yüzdesi, konteynerlerin CPU isteklerine göre hesaplanır. Önce laboratuvar için yeni bir namespace oluşturun; zaten varsa durun ve örneğin tamamında farklı bir ad seçin.

```bash
kubectl create namespace metrics-lab
```

Açık istek ve limitleri olan küçük bir Deployment oluşturun. Ortamınızın gerektirdiği durumda imajı kurumunuzun desteklediği bir imajla değiştirin.

Bu manifesti `web.yaml` adıyla kaydedin:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: metrics-lab
  labels:
    app: web
spec:
  replicas: 2
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: nginx
          image: nginx:stable
          ports:
            - name: http
              containerPort: 80
          resources:
            requests:
              cpu: 100m
              memory: 128Mi
            limits:
              cpu: 500m
              memory: 256Mi
```

Uygulayın ve iki replikayı bekleyin:

```bash
kubectl apply -f web.yaml
kubectl rollout status deployment/web -n metrics-lab
kubectl get pods -n metrics-lab -l app=web
```

Rollout tamamlandığında iki Pod da hazır görünmelidir. Bir sonraki adımdaki HPA hedefi, CPU kullanımını bu manifestteki `requests.cpu` değerine göre değerlendirir.

## 🧪 Adım 2: Kaynak Metriklerini Kontrol Edip HPA Yapılandırın

Önce birleştirilmiş Metrics API'nin kayıtlı ve veri döndürüyor olduğunu kontrol edin:

```bash
kubectl get apiservice | grep metrics.k8s.io
kubectl top nodes
kubectl top pods -n metrics-lab -l app=web
```

APIService listesinde `metrics.k8s.io` girdisi bulunmalı; `kubectl top` ise yakın dönem CPU ve bellek değerlerini göstermelidir. API yoksa veya metriklerin alınamadığı bildirilirse kümenizin Metrics Server dağıtımını ve kubelet bağlantısını inceleyin. Kümenin eklentileri nasıl yönettiğini kontrol etmeden ikinci bir kopya kurmayın.

`web-hpa.yaml` dosyasını oluşturun:

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: web
  namespace: metrics-lab
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: web
  minReplicas: 2
  maxReplicas: 6
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 60
```

Uygulayıp denetleyicinin gördüğü durumu inceleyin:

```bash
kubectl apply -f web-hpa.yaml
kubectl get hpa web -n metrics-lab
kubectl describe hpa web -n metrics-lab
```

Metrikler geldikten sonra mevcut CPU sütununda `<unknown>` yerine bir değer, HPA durumunda da geçerli bir hedef görünmelidir. Boştaki örnek iş yükü iki replikada kalabilir; ölçekleme ancak ölçülen ortalama CPU yapılandırılan hedefe ulaştığında gerçekleşir. Kaynak istekleri ve ölçekleme davranışı için [HPA belgelerine](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) bakabilirsiniz.

## 🛠️ Adım 3: Prometheus Tarama Akışını İzleyin

Prometheus ayrıca kurulmalıdır. Kurumunuzun platform ekibi üzerinden veya Prometheus Operator yığınının desteklenen bir dağıtımıyla kurun. Alarm kuralı yazmadan önce hedef Prometheus örneğinin çalıştığını ve tarama hedeflerinin tanımlandığını doğrulayın:

```bash
kubectl get pods -A | grep -i prometheus
# Operator tabanlı kurulumlarda çalıştırın; CRD'ler kurulu değilse bu komutu atlayın.
kubectl get servicemonitors,podmonitors -A
```

Bu özel kaynaklar yalnızca Prometheus Operator CRD'leri kuruluysa bulunur; doğrudan tarama yapılandırması kullanan kurulumlarda olmayabilir. Prometheus arayüzünde, yapılandırılmış hedeflerin taranıp taranmadığını görmek için `up` sorgusunu çalıştırın. Uygulama metrikleri için uygulamanın metrik sunan bir uç noktası ve buna uyan bir tarama yapılandırması (`ServiceMonitor`/`PodMonitor` seçimi dahil) gerekir; Kubernetes tüm uygulama metriklerini kendiliğinden sunmaz.

Bu yol `kubectl top` akışından ayrıdır: Metrics API'nin çalışması Prometheus'un hedefleri taradığını kanıtlamaz; Prometheus panosunun bulunması da kaynak tabanlı HPA'nın Metrics API gereksinimini karşılamaz. Geçmiş veri ve alarmlar için Prometheus'un [genel bakışını](https://prometheus.io/docs/introduction/overview/) okuyun ve kendi kümenizin gerçekten sunduğu hedefleri, serileri doğrulayın.

## 🧪 Adım 4: İşe Yarar Bir Alarm Tanımlayıp Doğrulayın

Aşağıdaki kural, konteyner yeniden başlatmalarındaki artışı namespace ve Pod bazında gruplar; incelemeye başlamak için gerekli bağlamı ekler. Kuralın çalışması için `kube_pod_container_status_restarts_total` serisini sunan kube-state-metrics'in taranıyor olması gerekir.

Dosyayı `pod-restart-alert.yaml` adıyla kaydedin:

```yaml
apiVersion: monitoring.coreos.com/v1
kind: PrometheusRule
metadata:
  name: pod-restart-burst
  namespace: monitoring
  labels:
    role: alert-rules
    prometheus: platform
spec:
  groups:
    - name: kubernetes.pod.rules
      rules:
        - alert: PodRestartBurst
          expr: sum by (namespace, pod) (increase(kube_pod_container_status_restarts_total[10m])) >= 3
          for: 5m
          labels:
            severity: warning
            team: platform
          annotations:
            summary: 'Pod {{ $labels.namespace }}/{{ $labels.pod }} yeniden başlıyor'
            description: 'Pod, beş dakika boyunca kayan 10 dakikalık pencerede en az üç konteyner yeniden başlatması kaydetti. Event kayıtlarını ve önceki konteyner loglarını inceleyin.'
```

`PrometheusRule`, Prometheus Operator'a ait bir özel kaynaktır; Kubernetes'in yerleşik bir türü değildir. Önce Operator ve CRD kurulmalıdır. `prometheus: platform` ve `role: alert-rules` etiketleri örnektir: hedef Prometheus kaynağındaki `spec.ruleSelector` ile eşleşecek şekilde değiştirin. Kuralın namespace'i de `spec.ruleNamespaceSelector` tarafından kapsanmalıdır; varsayılan olarak kurallar aynı namespace içinden bulunur. Bu seçicilerin ayrıntıları Prometheus Operator'ın [alarm kılavuzunda](https://prometheus-operator.dev/docs/developer/alerting/) yer alır.

Kuralı oluşturup kabul edildiğini doğrulayın. Hedef namespace'te `pod-restart-burst` zaten varsa başka bir ad kullanın; başka bir ekibin kuralının üzerine yazmayın:

```bash
kubectl apply --dry-run=server -f pod-restart-alert.yaml
kubectl create -f pod-restart-alert.yaml
kubectl -n monitoring get prometheusrule pod-restart-burst
```

Sunucu tarafı doğrulaması yalnızca API'nin özel kaynağı tanıdığını gösterir; Prometheus'un kuralı seçtiğini veya değerlendirdiğini göstermez. Prometheus arayüzündeki yüklenmiş kurallarda `PodRestartBurst` kaydını doğrulayın. Koşul `pending` ya da `firing` durumundayken `ALERTS{alertname="PodRestartBurst"}` sorgusunu deneyin. Kural görünmüyorsa hata kabul etmeden önce hedef listesini ve kaynak seriyi kontrol edin. Bildirim teslimi için ayrıca yapılandırılmış bir Alertmanager ve kural etiketleriyle eşleşen bir yönlendirme gerekir.

İşiniz bitince yalnızca bu laboratuvar için oluşturduğunuz kuralı ve namespace'i silin. Namespace silinince Deployment ve HPA da kaldırılır:

```bash
kubectl delete -f pod-restart-alert.yaml
kubectl delete namespace metrics-lab
```

---

## 🏁 Sonuç

Metrics Server, `kubectl top` ve kaynak tabanlı HPA kararları için yakın dönem kaynak kullanımını sağlar; Prometheus ise ayrıca yapılandırılan zaman serisi, sorgu ve alarm akışını yürütür. Üretim ortamında izleme bileşenlerini sürüm ve imaj açısından sabitleyin, kural seçicilerini bilinçli ayarlayın ve nöbet bildirimi üreten her alarma sorumlu ekip ile bir runbook ekleyin.
