---
title: 'Helm Chart Testleri: CI’da helm lint, helm template ve helm test'
publishedDate: '2026-11-24'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Chart metadata ve values ayarlarını doğrulayın, render edilmiş Kubernetes kaynaklarını inceleyin ve Helm test hook’unu tekrarlanabilir bir CI kontrolü olarak çalıştırın.'
thumbnail: '/images/helm-chart-testing-lint-template-helm-test-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'testing'
    name: 'Test'
    color: 'orange'
---

Bir chart YAML ayrıştırmasını geçse bile yanlış Kubernetes nesneleri üretebilir veya trafiğe yanıt veremeyen bir uygulamayı dağıtabilir. İşe yarar bir test stratejisi her değişiklikte yapılandırmayı ve render çıktısını denetler, ardından kurulu release’i bir kümede sınar. Bu rehberde küçük bir web chart’ı ve Helm test hook’u ile bu kontrolleri kuracağız.

## 🌟 Statik Doğrulamayı Release Testlerinden Ayırın

`helm lint`, chart’taki yaygın paketleme ve şablon sorunlarını denetler; `helm template` ise oluşturulacak kaynakları yerel olarak render ederek CI’ın çıktıyı incelemesini sağlar. Bu iki komut, çalışan bir uygulamanın doğru yanıt verdiğini kanıtlamaz. `helm test` ile çalıştırılan chart testi, kurulu release’e karşı bir test Pod’u veya Job çalıştırır; erişilebilir bir Kubernetes kümesine ihtiyaç duyar ve entegrasyon testi olarak ele alınmalıdır. Helm bu araçları ayrı ayrı [`helm lint`](https://helm.sh/docs/helm/helm_lint/), [`helm template`](https://helm.sh/docs/helm/helm_template/) ve [`helm test`](https://helm.sh/docs/helm/helm_test/) başvuru sayfalarında açıklar.

## 📋 Gereksinimler

- Geliştirme makinesinde ve CI runner’ında kurulu Helm CLI. Projenin sabitlediği sürümü kullanın ve `helm version` ile kontrol edin.
- Aşağıdaki chart dosyalarını oluşturmak için terminal, düzenleyici ve yazma izni.
- Son entegrasyon adımları için geçici bir Kubernetes namespace’ine `kubectl` erişimi ve Deployment, Service, Job oluşturma yetkisi.
- YAML, Kubernetes Service ve container image’ları hakkında temel bilgi.

## 🛠️ Adım 1: Küçük Bir Chart Oluşturun

Chart dizinlerini oluşturun:

```bash
mkdir -p web-check/templates web-check/templates/tests
```

Metadata ve varsayılanları ekleyin. Chart sürümünü uygulama image etiketinden ayrı tutun:

```yaml filename="web-check/Chart.yaml"
apiVersion: v2
name: web-check
description: A small HTTP service for chart-testing examples
type: application
version: 0.1.0
appVersion: '1.0'
```

```yaml filename="web-check/values.yaml"
replicaCount: 1
image:
  repository: nginx
  tag: stable
service:
  port: 80
```

`templates/deployment.yaml` ve `templates/service.yaml` dosyalarını ekleyin. Eşleşen label’lar, Service’in trafiği chart’ın Pod’larına yönlendirmesini sağlar:

```gotemplate filename="web-check/templates/deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      app.kubernetes.io/instance: {{ .Release.Name }}
  template:
    metadata:
      labels:
        app.kubernetes.io/instance: {{ .Release.Name }}
    spec:
      containers:
        - name: web
          image: '{{ .Values.image.repository }}:{{ .Values.image.tag }}'
          ports:
            - name: http
              containerPort: 80
```

```gotemplate filename="web-check/templates/service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: {{ .Release.Name }}
spec:
  selector:
    app.kubernetes.io/instance: {{ .Release.Name }}
  ports:
    - name: http
      port: {{ .Values.service.port }}
      targetPort: http
```

Gerçek bir chart’ta iş yüküne uygun kaynak istekleri ve limitleri, probe’lar, güvenlik ayarları ve değişmez bir image referansı da belirleyin. Buradaki kısa varsayılanlar doğrulama akışını anlaşılır tutar.

## 🧪 Adım 2: Values Değerlerini Şemayla Doğrulayın

Geçersiz değerleri kümeye ulaşmadan reddetmek için `values.schema.json` ekleyin. Helm, lint, render, kurulum ve yükseltme gibi işlemlerde birleştirilmiş values değerlerini chart şemasına göre doğrular; ayrıntılar için [chart şeması dokümantasyonuna](https://helm.sh/docs/topics/charts/#schema-files) bakın.

```json filename="web-check/values.schema.json"
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "properties": {
    "replicaCount": { "type": "integer", "minimum": 1 },
    "image": {
      "type": "object",
      "properties": {
        "repository": { "type": "string", "minLength": 1 },
        "tag": { "type": "string", "minLength": 1 }
      },
      "required": ["repository", "tag"]
    },
    "service": {
      "type": "object",
      "properties": { "port": { "type": "integer", "minimum": 1, "maximum": 65535 } },
      "required": ["port"]
    }
  },
  "required": ["replicaCount", "image", "service"]
}
```

Şimdi hem varsayılan chart’ı hem de bilerek geçersiz verilen bir override’ı lint edin:

```bash
helm lint --strict ./web-check
helm lint --strict ./web-check --set replicaCount=0
```

İlk komut uyarısız biçimde başarılı olmalıdır. İkinci komut sıfır, şemadaki alt sınırın altında olduğundan sıfırdan farklı çıkış koduyla bitmelidir; tanı metni Helm sürümüne göre değişebilir. Bu negatif kontrol, şemanın yalnızca depoda bulunmadığını, gerçekten uygulandığını doğrular.

## 🧪 Adım 3: Manifestleri Render Edip İnceleyin

Örnek bir release adıyla chart’ı render edip çıktıyı kaydedin:

```bash
helm template web-check ./web-check \
  --namespace chart-test \
  --set replicaCount=2 \
  --debug > rendered.yaml
```

Çıktıda iki replica içeren bir Deployment ve adlandırılmış `http` container portuna yönlenen `web-check` adlı bir Service bulunmalıdır. `helm template` kümeye bağlanmaz ve kaynak oluşturmaz. Dağıtımdan önce image referanslarını, selector’ları, namespace’leri, güvenlik açısından önemli değerleri ve render edilen Secret’ları inceleyin. Yerel render ve seçenekleri için [`helm template` başvurusuna](https://helm.sh/docs/helm/helm_template/) bakın.

## 🛠️ Adım 4: Helm Test Job’u Ekleyin

`templates/tests/smoke.yaml` dosyasını oluşturun. `test` hook annotation’ı, `helm test` release için çalıştırıldığında Helm’in bu Job’u başlatmasını sağlar. Job, kümenin içinden Service’e istek atar; böylece DNS, yönlendirme ve HTTP yanıtı birlikte sınanır.

```gotemplate filename="web-check/templates/tests/smoke.yaml"
apiVersion: batch/v1
kind: Job
metadata:
  name: '{{ .Release.Name }}-connectivity'
  annotations:
    'helm.sh/hook': test
    'helm.sh/hook-delete-policy': before-hook-creation,hook-succeeded
spec:
  backoffLimit: 0
  template:
    spec:
      containers:
        - name: request
          image: busybox:latest
          command: ['sh', '-c']
          args:
            - wget -q -O /dev/null "http://{{ .Release.Name }}:{{ .Values.service.port }}/"
      restartPolicy: Never
```

Test Job’u geçici bir yardımcı image kullanıyor; üretim hattında digest ile sabitleyin. `backoffLimit: 0`, başarısız smoke test’in sessizce yeniden denenmesini önler. Hook silme ilkesi başarılı Job’u temizler ve bir sonraki testten önce önceki Job’u kaldırır. Helm’in [chart test kılavuzu](https://helm.sh/docs/topics/chart_tests/) hook annotation’larını, desteklenen test kaynaklarını ve çalıştırma davranışını açıklar.

## ▶️ Adım 5: Entegrasyon Testini Kurup Çalıştırın

Geçici bir kümede chart’ı kurun; testi çalıştırmadan önce Deployment’ın hazır olmasını bekleyin:

```bash
helm upgrade --install web-check ./web-check \
  --namespace chart-test \
  --create-namespace \
  --wait \
  --timeout 3m

helm test web-check --namespace chart-test --timeout 2m
```

Kurulum komutu release dağıtılıp hazır olduğunda tamamlanmalıdır. Test başarılıysa suite’in geçtiğini bildirir ve sıfır çıkış kodu verir. İstek başarısızsa, Job planlanamıyorsa veya zaman aşımı oluşursa test komutu hata verir; chart’ı değiştirmeden önce `kubectl get pods,jobs -n chart-test` ve `kubectl describe job web-check-connectivity -n chart-test` çıktısını inceleyin. İşiniz bittiğinde laboratuvar release’ini `helm uninstall web-check --namespace chart-test` ile kaldırın; yalnızca bu alıştırma için oluşturduysanız namespace’i ayrıca silin.

## 🛠️ Adım 6: Kontrolleri CI’a Ekleyin

Her pull request’te, dağıtım hattındakiyle aynı sabitlenmiş Helm CLI’ı kullanarak lint ve render çalıştırın. Bu statik aşama küme kimlik bilgisi gerektirmez:

```yaml
steps:
  - name: Lint and render chart
    run: |
      helm version
      helm lint --strict ./web-check
      helm template web-check ./web-check --namespace chart-test > rendered.yaml
      grep -q '^kind: Deployment$' rendered.yaml
      grep -q '^kind: Service$' rendered.yaml
      grep -q 'helm.sh/hook' rendered.yaml
```

Lint, render veya manifest kontrollerinden biri başarısız olursa adım da başarısız olmalıdır. Kurulum ve `helm test` komutlarını geçici bir kümeyi kullanan ayrı entegrasyon işine koyun; ardından her durumda çalışacak bir temizlik adımında release’i kaldırın. Uzun ömürlü küme kimlik bilgilerini güvenilmeyen pull request işlerinde kullanmayın. Render edilmiş manifest diff’i incelemeye yardımcı olabilir, ancak yerel render küme DNS’ini veya uygulama davranışını doğrulayamadığı için test Job’unun yerini tutmaz.

## 🏁 Sonuç

Bu hat, chart hatalarını erkenden yakalamak için şema doğrulaması ve katı lint’i, oluşturulacak kaynakları incelemeye açmak için render edilmiş manifestleri, kurulu Service’i küme içinden doğrulamak için de bir test hook’unu kullanır. Üretim için sonraki sağlamlaştırma adımı entegrasyon işini geçici bir kümede digest ile sabitlenmiş image’lar, en az yetkili izinler ve hata sonrasında da çalışan temizlikle yürütmektir. Bu ayrım, statik kontrolleri geçen bir chart ile küme içinde gerçekten çalışan uygulama için gereken kanıtı birbirine karıştırmaz. Üretim hattında cluster-scoped izinleri de kısıtlayın ve test edilen servis portunu chart değerleriyle tutarlı tutun.
