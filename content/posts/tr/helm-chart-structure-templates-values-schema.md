---
title: 'Helm Chart Oluşturma ve Doğrulama'
publishedDate: '2026-06-29'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Küçük bir Helm chart’ını metadata, values, yardımcı şablonlar ve Kubernetes kaynaklarıyla kurun; ayarları doğrulayıp render edilmiş manifestleri inceleyin.'
thumbnail: '/images/helm-chart-structure-templates-values-schema-thumbnail.webp'
readingTime: '9 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Helm chart’ı yalnızca Kubernetes YAML dosyalarının bir araya getirilmiş hâli değil, sürümlenebilir bir pakettir. Metadata, varsayılan değerler, şablonlar ve doğrulama şeması birlikte çalışarak belirli bir release için kaynak üretir. Bu rehberde küçük bir NGINX chart’ı kurup her parçayı kaynak dosyalardan render edilmiş manifestlere kadar izleyeceğiz.

## 🌟 Bir Helm Chart’ını Neler Oluşturur?

Chart dizini, Helm’in doğruladığı, render ettiği, paketlediği ve kurduğu birimdir. `Chart.yaml` paketi tanımlar, `values.yaml` varsayılanları sağlar, `templates/` altındaki dosyalar ise bu değerleri Kubernetes kaynaklarına dönüştürür. `values.schema.json`, render edilmiş manifestler kullanılmadan önce geçersiz yapılandırmaları reddedebilir.

Helm şablonları Go template sözdizimini Helm nesneleri ve fonksiyonlarıyla birlikte kullanır. Şablon, `.Release.Name` gibi release’e özel bilgilere erişirken `.Values` birleştirilmiş yapılandırmayı içerir. Kaynak yapısını şablonlarda, ortama göre değişen seçimleri values dosyalarında tutmak, manifestleri kopyalamadan değişiklikleri incelemeyi kolaylaştırır. Modelin tamamı için [chart biçimi başvurusuna](https://helm.sh/docs/topics/charts/) ve [şablon kılavuzuna](https://helm.sh/docs/chart_template_guide/) bakabilirsiniz.

## 📋 Gereksinimler

- Kurulu Helm CLI; `helm version` komutuyla doğrulayın.
- Yalnızca isteğe bağlı kurulum ve temizlik adımı için Kubernetes kümesine erişim ve `kubectl` gerekir. Chart oluşturma, lint ve render işlemleri küme olmadan çalışır.
- Geçerli dizinde dosya oluşturma izni olan bir terminal.
- YAML, Kubernetes Deployment ve Service kaynakları hakkında temel bilgi.

## 🛠️ Adım 1: Chart Metadata’sını ve Varsayılanları Oluşturun

Chart dizinini ve şablon klasörünü oluşturun. Güncel chart biçimi `apiVersion: v2` kullanır; chart sürümü uygulama sürümünden ayrıdır.

```bash
mkdir -p tiny-web/templates
```

Bu rehberdeki komutlar için üst dizinde kalın. Paket metadata’sını `tiny-web/Chart.yaml` olarak oluşturun:

```yaml filename="Chart.yaml"
apiVersion: v2
name: tiny-web
description: A small NGINX web application chart
type: application
version: 0.1.0
appVersion: '1.0.0'
```

`version`, chart paketindeki değişiklikleri takip eder. `appVersion` uygulama sürümü hakkında bilgi verir; container image’ını kendiliğinden seçmez. Image’ı aşağıdaki values yapılandırır.

Chart’ın varsayılan değerlerini `tiny-web/values.yaml` olarak oluşturun:

```yaml filename="values.yaml"
replicaCount: 2

nameOverride: ''
fullnameOverride: ''

image:
  repository: nginx
  tag: stable-alpine
  pullPolicy: IfNotPresent

service:
  type: ClusterIP
  port: 80

resources:
  requests:
    cpu: 50m
    memory: 64Mi
  limits:
    cpu: 250m
    memory: 128Mi
```

Bu varsayılanlar chart’ı dahili bir Service arkasında iki replica oluşturacak şekilde render eder. `stable-alpine` yerel bir alıştırma için pratiktir; üretimde etiket değişikliklerinin çalışan image’ı sessizce değiştirmemesi için ekipçe incelenmiş bir image digest’i kullanın. Aşağıdaki şablon `repository:tag` biçiminde bir başvuru üretir; `repository@sha256:...` desteği için digest’i `image.tag` içine yazmak yerine şablonu ve şemayı değiştirmek gerekir.

## 🛠️ Adım 2: Tekrar Kullanılabilir Yardımcılar ve Kaynak Şablonları Ekleyin

Named template’ler, yinelenen label’ların ve kaynak adlarının tutarlı kalmasını sağlar. Yardımcı tanımlarını `tiny-web/templates/_helpers.tpl` içine koyun; Helm bu dosyayı okur ancak dosya tek başına Kubernetes kaynağı olarak render edilmez.

```gotemplate filename="_helpers.tpl"
{{- define "tiny-web.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "tiny-web.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name (include "tiny-web.name" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "tiny-web.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/name: {{ include "tiny-web.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "tiny-web.selectorLabels" -}}
app.kubernetes.io/name: {{ include "tiny-web.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}
```

Selector yardımcısı, release boyunca sabit kalan label’ları bilerek içerir. Kubernetes, Deployment selector’ının Pod şablonu label’larıyla eşleşmesini zorunlu kılar; chart sürümü gibi değişebilen bir değeri selector’a koymak sonraki bir güncellemeyi geçersiz kılabilir.

Values ve yardımcıları kullanan `tiny-web/templates/deployment.yaml` şablonunu ekleyin:

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "tiny-web.fullname" . }}
  labels:
    {{- include "tiny-web.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      {{- include "tiny-web.selectorLabels" . | nindent 6 }}
  template:
    metadata:
      labels:
        {{- include "tiny-web.selectorLabels" . | nindent 8 }}
    spec:
      containers:
        - name: {{ include "tiny-web.name" . }}
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          imagePullPolicy: {{ .Values.image.pullPolicy }}
          ports:
            - name: http
              containerPort: 80
              protocol: TCP
          resources:
            {{- toYaml .Values.resources | nindent 12 }}
```

Aynı selector label’larını kullanan `tiny-web/templates/service.yaml` dosyasını ekleyin. `port` istemcilerin bağlandığı porttur; `targetPort: http` ise yukarıdaki container portunun adına karşılık gelir.

```yaml filename="service.yaml"
apiVersion: v1
kind: Service
metadata:
  name: {{ include "tiny-web.fullname" . }}
  labels:
    {{- include "tiny-web.labels" . | nindent 4 }}
spec:
  type: {{ .Values.service.type }}
  ports:
    - name: http
      port: {{ .Values.service.port }}
      targetPort: http
      protocol: TCP
  selector:
    {{- include "tiny-web.selectorLabels" . | nindent 4 }}
```

`include`, yardımcı çıktısını döndürdüğü için `nindent` ile girintilenebilir. YAML şablonlarında bu yönüyle çıktıyı doğrudan yazan eski `template` action’ından daha kullanışlıdır. Boşluk kırpma işaretlerini (`{{-` ve `-}}`) dikkatle kullanın; yanlış bir kırpma YAML satırlarını birleştirip render edilmiş kaynağı geçersiz kılabilir.

## 🛠️ Adım 3: Values Şemasını Tanımlayıp Denetleyin

Chart, kullanıcı yapılandırmasını `values.schema.json` ile doğrulayabilir. Helm bu JSON Schema’yı `helm lint`, `helm template`, `helm install` ve `helm upgrade` sırasında birleştirilmiş son values üzerinde uygular. Böylece hatalı bir override kümeye kaynak gönderilmeden yakalanır.

Bu chart’ın kullandığı values için `tiny-web/values.schema.json` şemasını oluşturun:

```json filename="values.schema.json"
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "required": ["replicaCount", "image", "service", "resources"],
  "properties": {
    "replicaCount": {
      "type": "integer",
      "minimum": 1
    },
    "nameOverride": {
      "type": "string"
    },
    "fullnameOverride": {
      "type": "string"
    },
    "image": {
      "type": "object",
      "required": ["repository", "tag", "pullPolicy"],
      "properties": {
        "repository": { "type": "string", "minLength": 1 },
        "tag": { "type": "string", "minLength": 1 },
        "pullPolicy": {
          "type": "string",
          "enum": ["Always", "IfNotPresent", "Never"]
        }
      },
      "additionalProperties": false
    },
    "service": {
      "type": "object",
      "required": ["type", "port"],
      "properties": {
        "type": {
          "type": "string",
          "enum": ["ClusterIP", "NodePort", "LoadBalancer"]
        },
        "port": {
          "type": "integer",
          "minimum": 1,
          "maximum": 65535
        }
      },
      "additionalProperties": false
    },
    "resources": {
      "type": "object",
      "required": ["requests", "limits"],
      "properties": {
        "requests": { "$ref": "#/definitions/resourceQuantities" },
        "limits": { "$ref": "#/definitions/resourceQuantities" }
      },
      "additionalProperties": false
    }
  },
  "definitions": {
    "resourceQuantities": {
      "type": "object",
      "required": ["cpu", "memory"],
      "properties": {
        "cpu": { "type": "string", "minLength": 1 },
        "memory": { "type": "string", "minLength": 1 }
      },
      "additionalProperties": false
    }
  },
  "additionalProperties": false
}
```

Şema türleri ve izin verilen değerleri denetler; Kubernetes kümesinin istenen kaynakları zamanlayabileceğini veya image’ı indirebileceğini kanıtlamaz. Burada bilinmeyen anahtarları da reddediyoruz; böylece `replica_count` gibi yazım hataları kullanılmadan kabul edilmez.

Geçerli ve bilerek hatalı iki override dosyasını `tiny-web/` dizininin yanında, üst dizinde oluşturun:

```yaml filename="values-demo.yaml"
replicaCount: 3

image:
  tag: 'stable-alpine'

service:
  port: 8080
```

```yaml filename="values-invalid.yaml"
replicaCount: 'three'
```

Hatalı dosya chart varsayılanlarıyla birleştirilir ancak sonuçta `replicaCount` bir string olur. Şema, bu tür uyumsuzluğu reddetmeli ve yanlış türün `replicaCount` değerinde olduğunu belirtmelidir.

## 🧪 Adım 4: Values Önceliğini Anlayın

Helm, chart varsayılanlarını giderek daha belirgin yapılandırmalarla birleştirir. Genel olarak üst chart’ın values değerleri bağımlılığın varsayılanlarını, kullanıcının verdiği values dosyaları chart varsayılanlarını, komut satırı ayarları da values dosyalarını geçersiz kılar. Birden fazla `-f` dosyası verilirse aynı anahtarı tanımlayan dosyalardan sağdaki kazanır. Ayrıntılar için [values dosyaları kılavuzuna](https://helm.sh/docs/chart_template_guide/values_files/) bakın.

Demo override’ını render edin ve ardından komut satırından tek seferlik bir değer ekleyin:

```bash
helm template demo ./tiny-web --namespace chart-anatomy-lab \
  -f values-demo.yaml \
  --set replicaCount=4
```

Render edilen Deployment’ta `spec.replicas` değeri `4` olmalıdır; `--set`, `values-demo.yaml` içindeki `replicaCount: 3` değerini geçersiz kılar. Service `8080` portunu sunarken Pod’lar `http` adlı container portunu `80` olarak tanımlar. İncelenebilir yapılandırmalar için sürüm kontrolündeki values dosyalarını kullanın; `--set` seçeneğini bilinçli ve küçük override’larla sınırlayın. Komut satırındaki bir değerin string kalması gerekiyorsa `--set-string` kullanın.

## 🧪 Adım 5: Chart’ı Yerel Olarak Lint Edip Render Edin

Küme bağlantısı gerektirmeden chart kontrollerini çalıştırın ve çıktıyı inceleyin:

```bash
helm lint ./tiny-web --strict
helm template demo ./tiny-web \
  --namespace chart-anatomy-lab \
  -f values-demo.yaml
```

`helm lint`, chart’ın kontrollerden geçtiğini bildirmelidir. `helm template`, üç replica içeren `demo-tiny-web` adlı bir `Deployment` ile `8080` portunda bir `demo-tiny-web` `Service` yazdırmalıdır. Yerel olarak render eder; release oluşturmaz veya kümeye bağlanmaz. Şema doğrulaması burada da çalışır. Hatalı örneğin beklenen şekilde başarısız olduğunu kontrol edin:

```bash
helm template demo ./tiny-web \
  --namespace chart-anatomy-lab \
  -f values-invalid.yaml
```

Bu komut, `replicaCount` değerindeki string’i belirten bir hatayla çıkmalıdır. Lint veya render başarısız olursa önce hata mesajındaki dosya ve satırı inceleyin; YAML girintisi, tanımlanmamış helper ve şema uyuşmazlığı farklı çözümler gerektirir.

## ▶️ Adım 6: Kurun, Doğrulayın ve Temizleyin

Yalnızca bu adım için bir küme gerekir. Kaynakların bulunup kaldırılmasını kolaylaştırmak için alıştırmaya ayrılmış bir namespace kullanın:

```bash
helm upgrade --install demo ./tiny-web \
  --namespace chart-anatomy-lab \
  --create-namespace

kubectl rollout status deployment/demo-tiny-web \
  --namespace chart-anatomy-lab
kubectl get deployment,service \
  --namespace chart-anatomy-lab
```

Rollout iki kullanılabilir replica ile tamamlanmalıdır. `demo-tiny-web` Service’i `ClusterIP` türünde ve `80` portunda görünmelidir. Rollout beklerse `kubectl describe deployment/demo-tiny-web -n chart-anatomy-lab` ve Pod event’lerini inceleyin; başarılı bir template render’ı image’ın indirilebildiğini veya iş yükünün `Ready` olacağını kanıtlamaz.

İşiniz bittiğinde release’i kaldırın. Namespace’i yalnızca bu alıştırma için oluşturduysanız ve başka iş yükü içermiyorsa silin:

```bash
helm uninstall demo --namespace chart-anatomy-lab
kubectl delete namespace chart-anatomy-lab
```

---

## 🏁 Sonuç

Bu chart; paket metadata’sını, varsayılanları, tekrar kullanılabilir ad ve label yardımcılarını, Kubernetes kaynaklarını ve values doğrulamasını ayrı dosyalarda tutup tek bir release olarak render eder. Üretimde kullanmadan önce image’ı digest ile sabitleyin, iş yüküne uygun probe ve kaynak ayarlarını ekleyin, render edilmiş manifestleri gerçek kümenizin Kubernetes sürümleri ve politikalarına karşı test edin.
