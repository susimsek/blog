---
title: 'Kubernetes Kustomize ile Ortam Yapılandırması'
publishedDate: '2026-10-26'
category:
  id: programming
  name: Programlama
updatedDate: '2026-12-06'
summary: 'Ortak bir Kubernetes temeli ve geliştirme ile üretim katmanları oluşturun; ortama özel kaynakları üretin, test edin ve dağıtın.'
thumbnail: '/images/kubernetes-kustomize-environments-thumbnail.webp'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: configuration
    name: Yapılandırma
    color: cyan
---

Her ortam için ayrı bir Deployment kopyalamak, küçük değişikliklerin gözden kaçmasını kolaylaştırır. Kustomize ile ortak Kubernetes kaynaklarını bir temelde tutup ortama özgü farkları katmanlarda tanımlayabiliriz. Herhangi birini uygulamadan önce iki sürümü de yerel olarak üreteceğiz.

## 🌟 Neler Oluşturacağız

Temelde bir NGINX Deployment, bir ClusterIP Service ve üretilmiş bir ConfigMap bulunacak. `dev` ve `prod` katmanları namespace ve imaj etiketini seçip gizli olmayan bir ayarı birleştirecek ve replika sayısını yamalayacak. NGINX burada yalnızca örnek bir iş yükü: davranışını değiştirmek için `APP_ENV` değişkenini kullanmaz.

Kustomize, Kubernetes YAML dosyalarını dönüştürür; bir şablon dili veya dağıtım denetleyicisi değildir. `kubectl kustomize` manifestleri yerel olarak üretirken `kubectl apply -k` bunları üretip API sunucusuna gönderir. Ayrıntılar için [resmi Kustomize rehberine](https://kubernetes.io/docs/tasks/manage-kubernetes-objects/kustomization/) ve [generator referansına](https://github.com/kubernetes-sigs/kustomize/blob/master/site/content/en/docs/Tasks/configmap_generator.md) bakabilirsiniz.

## 📋 Gereksinimler

- Kustomize destekli `kubectl`, bir kabuk, Python 3 ve yerel doğrulamalar için PyYAML. Örnek, kubectl 1.29.7 içindeki Kustomize ile kontrol edildi; gömülü sürüm kubectl sürümüne göre değişir. [Desteklenen sürüm farklarına](https://kubernetes.io/releases/version-skew-policy/) uygun bir kubectl ve sunucu kullanın.
- İsteğe bağlı canlı uygulama için namespace, Deployment, Service ve ConfigMap oluşturma yetkisi olan, işiniz bitince kaldırabileceğiniz bir Kubernetes kümesi; dört NGINX Pod'u için yeterli kapasite ve Docker Hub erişimi. Bu bir örnektir, üretim yapılandırması değildir.
- `kustomize-demo-dev` ve `kustomize-demo-prod` namespace adları kullanılmıyor olmalıdır. Oluşturma veya temizleme komutlarını paylaşılan ya da üretim kümesinde çalıştırmayın.

Boş bir çalışma dizininde klasörleri ve test bağımlılığını oluşturun:

```bash
mkdir -p base overlays/dev overlays/prod
python3 -m venv .venv
.venv/bin/python -m pip install 'PyYAML==6.0.2'
```

Aşağıdaki tüm yollar ve komutlar bu dizine göredir. Uygulama kaynak dosyası veya import yoktur: örnek, herkese açık NGINX imajını ve Kubernetes manifestlerini kullanır.

## 🛠️ Adım 1: Ortak Temeli Tanımlayın

`base/deployment.yaml` dosyasını oluşturun. Selector ile Pod etiketleri eşleşmelidir; Deployment selector alanı oluşturulduktan sonra değiştirilemediğinden katmanlarda bu değerleri sabit tutun.

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.27.4
          ports:
            - name: http
              containerPort: 80
          envFrom:
            - configMapRef:
                name: web-settings
          readinessProbe:
            httpGet:
              path: /
              port: http
```

`base/service.yaml` dosyasını oluşturun. Aynı Pod etiketini seçer ve küme içinde 80 numaralı portu açar.

```yaml filename="service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  selector:
    app: web
  ports:
    - name: http
      port: 80
      targetPort: http
```

`base/kustomization.yaml` dosyasını oluşturun. Generator, gizli olmayan sıradan değerlerden bir ConfigMap üretir.

```yaml filename="kustomization.yaml"
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - deployment.yaml
  - service.yaml
configMapGenerator:
  - name: web-settings
    literals:
      - APP_ENV=base
      - LOG_LEVEL=info
```

Kustomize varsayılan olarak üretilen ConfigMap adına içerik özeti ekler ve Deployment içindeki bilinen referansı günceller. İçerik değişince Pod şablonundaki referans da değişir ve uygulama sırasında rollout tetiklenir. Normal `kubectl apply`, daha önce üretilmiş ConfigMap'leri kendiliğinden silmez; kullanılmadıklarını kontrol ettikten sonra ayrıca temizlemeyi planlayın.

## 🛠️ Adım 2: Geliştirme Katmanını Ekleyin

`overlays/dev/kustomization.yaml` dosyasını oluşturun:

```yaml filename="kustomization.yaml"
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: kustomize-demo-dev
resources:
  - ../../base
images:
  - name: nginx
    newTag: 1.27.5
configMapGenerator:
  - name: web-settings
    behavior: merge
    literals:
      - APP_ENV=development
patches:
  - path: replicas.yaml
```

`overlays/dev/replicas.yaml` dosyasını oluşturun:

```yaml filename="replicas.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
```

`resources` temeli dahil eder; `images` eşleşen imajın etiketini değiştirir ve stratejik birleştirme yaması Deployment'ı API sürümü, türü ve adıyla eşleştirir. Yama Deployment'ın kalanını korur. Geliştirme replika sayısı burada temelle aynı olsa da açıkça yazmak ortamın hedefini belgeler. Yerleşik kaynaklarda stratejik birleştirme, adlı container listelerini birleştirebilir; özel kaynaklarda farklı yama yöntemleri ve şema desteği gerekebilir.

## 🛠️ Adım 3: Üretim Katmanını Ekleyin

`overlays/prod/kustomization.yaml` dosyasını oluşturun:

```yaml filename="kustomization.yaml"
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: kustomize-demo-prod
resources:
  - ../../base
images:
  - name: nginx
    newTag: 1.27.5
configMapGenerator:
  - name: web-settings
    behavior: merge
    literals:
      - APP_ENV=production
patches:
  - path: replicas.yaml
```

`overlays/prod/replicas.yaml` dosyasını oluşturun:

```yaml filename="replicas.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 3
```

Generator içindeki `merge`, `LOG_LEVEL` değerini koruyarak `APP_ENV` değerini günceller. Her iki generator girdisinde de özellikle namespace belirtilmez: katmanın namespace dönüşümünden önce temel ve katmandaki generator kimlikleri eşleşmelidir. Katmanda `namespace` ayarlamak namespace oluşturmaz.

İmaj etiketleri dönüşümü görünür kılar, ancak etiketlerin işaret ettiği içerik değişebilir. Gerçek dağıtımlarda gözden geçirilmiş bir imaj özeti kullanın, imajı tarayıp güncelleyin ve üretim için kaynak limitleri, güvenlik bağlamı, erişilebilirlik politikası ve erişim kontrolleri belirleyin. Kimlik bilgilerini ConfigMap'lerde, literal değerlerde, Git'te veya üretilen manifestlerde tutmayın; uygun bir gizli bilgi yönetimi ve en az yetki yaklaşımı kullanın. Namespace kaynakları düzenler, ancak tek başına tam bir güvenlik sınırı değildir.

## 🧪 Adım 4: İki Sürümü Üretin ve Test Edin

Kümeye bağlanmadan manifestleri üretin:

```bash
kubectl kustomize overlays/dev
kubectl kustomize overlays/prod
```

Her çıktıda bir Deployment, bir Service ve bir ConfigMap bulunur. Deployment içindeki ConfigMap referansı, özet dahil üretilen adla tam olarak eşleşmelidir. Geliştirmede bir replika ve `APP_ENV=development`, üretimde üç replika ve `APP_ENV=production` bulunur. İkisi de `LOG_LEVEL=info` değerini korur ve `nginx:1.27.5` kullanır.

Bu koşulları üretilen YAML üzerinde doğrulamak için `test_render.py` dosyasını oluşturun:

```python filename="test_render.py"
import subprocess
import yaml


def check(environment, replicas, app_env):
    output = subprocess.check_output(
        ["kubectl", "kustomize", f"overlays/{environment}"], text=True
    )
    documents = list(yaml.safe_load_all(output))
    assert len(documents) == 3
    resources = {document["kind"]: document for document in documents}
    assert set(resources) == {"Deployment", "Service", "ConfigMap"}
    deployment = resources["Deployment"]
    service = resources["Service"]
    config = resources["ConfigMap"]
    namespace = f"kustomize-demo-{environment}"
    assert all(item["metadata"]["namespace"] == namespace for item in documents)
    assert deployment["spec"]["replicas"] == replicas
    pod = deployment["spec"]["template"]
    container = pod["spec"]["containers"][0]
    assert container["image"] == "nginx:1.27.5"
    assert config["metadata"]["name"].startswith("web-settings-")
    assert container["envFrom"][0]["configMapRef"]["name"] == config["metadata"]["name"]
    assert config["data"] == {"APP_ENV": app_env, "LOG_LEVEL": "info"}
    assert service["spec"]["selector"] == pod["metadata"]["labels"]
    print(f"{environment}: OK")


check("dev", 1, "development")
check("prod", 3, "production")
```

Kontrolleri çalıştırın:

```bash
.venv/bin/python test_render.py
```

Beklenen çıktı:

```text
dev: OK
prod: OK
```

Manifest üretimi dönüşümleri kontrol eder; API kabulünü, imaj erişilebilirliğini, zamanlamayı veya uygulama sağlığını doğrulamaz. CI ortamında aynı sabitlenmiş araçları çalıştırın, hedef Kubernetes sürümüne göre doğrulama yapın ve ortamlar arasında ilerletmeden önce üretilen farkları inceleyin.

## ▶️ Adım 5: Uygulayın, Doğrulayın ve Temizleyin

Yalnızca geçici bir kümede önce bağlamı kontrol edin ve iki namespace adının da kullanılmadığından emin olun:

```bash
kubectl config current-context
kubectl get namespaces
```

Bağlam veya adlar beklediğiniz gibi değilse durun. Namespace'leri oluşturup katmanları uygulayın:

```bash
kubectl create namespace kustomize-demo-dev
kubectl create namespace kustomize-demo-prod
kubectl apply -k overlays/dev
kubectl apply -k overlays/prod
kubectl rollout status deployment/web -n kustomize-demo-dev --timeout=120s
kubectl rollout status deployment/web -n kustomize-demo-prod --timeout=120s
kubectl get deployments,services,configmaps -n kustomize-demo-dev
kubectl get deployments,services,configmaps -n kustomize-demo-prod
kubectl exec -n kustomize-demo-dev deployment/web -- printenv APP_ENV
kubectl exec -n kustomize-demo-prod deployment/web -- printenv APP_ENV
```

Her iki rollout başarılı olmalı; hazır replika sayıları sırasıyla `1/1` ve `3/3` görünmelidir. Son komutlar `development` ve `production` yazdırır. Rollout zaman aşımına uğrarsa devam etmeden önce Pod olaylarını ve imaj erişimini inceleyin. Gerçek bir değişiklik için önce hedef bağlamda `kubectl diff -k overlays/prod` ile farkları inceleyin; `diff` fark bulduğunda 1 durum koduyla çıkar.

İşiniz bitince yalnızca bu örnek için oluşturduğunuz namespace'leri silin. Namespace silme işlemi, bu arada başka bir kullanıcının ekledikleri dahil içindeki tüm namespace kapsamlı kaynakları kaldırır:

```bash
kubectl delete namespace kustomize-demo-dev kustomize-demo-prod
```

---

## 🏁 Sonuç

Ortak iş yükü artık temelde, ortama özgü az sayıdaki değişiklik ise gözden geçirilebilir katmanlarda duruyor. Manifest üretimi ve doğrulamalar dağıtımdan önce yapılandırma farklarını yakalar; gerçek bir yayın için yine de küme tarafında doğrulama, kontrollü imaj kaynağı ve açık bir ilerletme ve temizlik süreci gerekir.
