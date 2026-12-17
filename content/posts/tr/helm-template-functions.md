---
title: 'Helm Şablonlarında Include, With ve Range'
publishedDate: '2026-10-23'
updatedDate: '2026-12-06'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Named template, kapsamlı değerler, döngüler ve pipeline kullanarak ConfigMap üreten bir Helm chart oluşturun ve test edin.'
thumbnail: '/images/helm-template-functions-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
---

Aynı label'lar kaynaklar arasında kopyalandığında veya iç içe değerlerde `.` işaretinin hangi nesneyi gösterdiği belirsizleştiğinde Helm şablonlarını yönetmek zorlaşır. Küçük bir ConfigMap chart'ı, uygulama dağıtmadan tekrar kullanılabilir yardımcıları, kapsamlı blokları ve döngüleri incelemek için yeterlidir.

## 🌟 Ne Oluşturacağız?

Chart; tekrar kullanılabilir label'lar, isteğe bağlı annotation'lar ve bir map ile listeden üretilen iki yapılandırma değeri içeren bir ConfigMap render eder. Normal çıktıyı inceleyecek, boş girdileri deneyecek ve bilerek oluşturulan bir hatayı kontrol edeceğiz. `include` bir Helm fonksiyonudur; `with` ve `range` ise Go template action'larıdır. Helm, Go template'lerine fonksiyonlar ve nesneler ekler; ayrıntılar için [şablon kılavuzuna](https://helm.sh/docs/chart_template_guide/) bakın.

## 📋 Gereksinimler

- Helm CLI; örnekler için sürüm 4.1.0 kullanıldı, `helm version` ile kontrol edin. Harici chart bağımlılığına, container image'ına, import'a, kümeye veya `kubectl` aracına gerek yoktur.
- POSIX uyumlu bir shell ve geçici bir çalışma dizininde dosya oluşturma izni. Kontroller `grep` ve `mktemp` kullanır.
- YAML ve Kubernetes ConfigMap'in amacı hakkında temel bilgi.

## 🛠️ Adım 1: Chart'ı ve Values Dosyasını Oluşturun

Boş bir çalışma dizininde chart klasörünü oluşturun. Aşağıdaki tüm komutları chart'ın üst dizininde çalıştırın.

```bash
mkdir -p template-lab/templates
```

`template-lab/Chart.yaml` dosyasını oluşturun:

```yaml filename="Chart.yaml"
apiVersion: v2
name: template-lab
description: A chart for learning Helm templates
type: application
version: 0.1.0
```

`template-lab/values.yaml` dosyasını oluşturun:

```yaml filename="values.yaml"
environment: development
annotations:
  example.com/owner: platform
settings:
  logLevel: info
  retries: '3'
upstreams:
  - catalog
  - billing
```

Settings ve upstream değerleri örnek veridir. ConfigMap gizli bilgi deposu değildir: kimlik bilgilerini veya token'ları bu values dosyasına, render çıktısına ya da release kayıtlarına koymayın. Hassas yapılandırma için uygun bir secret yönetim mekanizması kullanın.

## 🛠️ Adım 2: Bir Yardımcı Tanımlayıp Include Edin

`template-lab/templates/_helpers.tpl` dosyasını oluşturun:

```gotemplate filename="_helpers.tpl"
{{- define "template-lab.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name | quote }}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end -}}
```

Adı `_` ile başlayan dosyalar bağımsız kaynak olarak render edilmez, yardımcı olarak okunur. Template adları chart ve bağımlılıkları arasında paylaşılır; chart'a özgü önek çakışma riskini azaltır. `include "template-lab.labels" .`, geçerli kapsamı yardımcıya aktarır ve `nindent` pipeline'ına verilebilen metni döndürür. Buna karşılık `template` action'ı çıktıyı doğrudan yazar. Ayrıntılar için [named template rehberine](https://helm.sh/docs/chart_template_guide/named_templates/) bakın.

## 🛠️ Adım 3: Kapsamlı Değerleri ve Döngüleri Render Edin

`template-lab/templates/configmap.yaml` dosyasını oluşturun:

```yaml filename="configmap.yaml" {6-10,14,20-21}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" | quote }}
  labels:
    {{- include "template-lab.labels" . | nindent 4 }}
  {{- with .Values.annotations }}
  annotations:
    {{- toYaml . | nindent 4 }}
  {{- end }}
data:
  environment: {{ required "environment must be set" .Values.environment | quote }}
  settings: |-
    {{- range $key, $value := .Values.settings }}
    {{ printf "%s=%s" $key $value | quote }}
    {{- else }}
    no settings
    {{- end }}
  upstreams: |-
    {{- range $index, $upstream := .Values.upstreams }}
    {{ printf "%d:%s/%s" $index $.Release.Name $upstream | quote }}
    {{- else }}
    no upstreams
    {{- end }}
```

`with` yalnızca değer boş değilse çalışır ve blok içinde `.` işaretini annotations map'ine değiştirir. `toYaml` bu map'i YAML'a dönüştürür; `nindent 4`, `annotations` altında yeni satır ve girinti ekler. Boş map alanın tamamını atlar. Blok dışında `.` yeniden önceki kapsamı gösterir.

`range`, settings map'inde anahtar/değer çiftleriyle, upstream listesinde ise indeks/değer çiftleriyle dolaşır. Döngü içinde `.` geçerli değer olur; `$` bu template çağrısının kök kapsamını gösterdiği için `$.Release.Name` erişilebilir kalır. Named template, kendisine aktarılan kapsamı alır: yardımcının içindeki `$`, çağıranın ilk kökü değil, aktarılan argümanın köküdür. Bir yardımcının hem köke hem de elemana ihtiyacı varsa kökü bir değişkende tutun veya `dict` ile açıkça aktarın. Bkz. [akış kontrolü](https://helm.sh/docs/chart_template_guide/control_structures/) ve [değişkenler](https://helm.sh/docs/chart_template_guide/variables/).

`else` dalları boş koleksiyonlar için okunabilir bir değer sağlar. `quote`, üretilen her satırı YAML block scalar içine girmeden önce escape eder; tırnaklar her satır için YAML sözdizimi değil, ortaya çıkan ConfigMap string'inin parçasıdır. Bu veriyi kullanan uygulama biçimi hesaba katmalıdır. Örnek, annotation anahtar ve değerlerinin, setting anahtar ve değerlerinin ve upstream elemanlarının string olmasını bekler; güvenilmeyen veya farklı türde girdiler kabul ediyorsanız `values.schema.json` ekleyin. Annotation anahtarları Kubernetes kurallarına da uymalıdır.

`{{-` soldaki boşluğu kırpar, `nindent` ise bilerek yeni satır başlatır. YAML anahtarları çevresindeki kırpma işaretlerini değiştirmek satırları birleştirebilir veya girintiyi bozabilir. Burada `required`, render sırasında eksik veya boş string olan `environment` değerini reddeder. Tür ve varlık doğrulamasının yerine kullanmayın: örneğin Helm 4.1.0 burada `false` değerini kabul ederken `default`, `false` ve `0` değerlerini boş sayar. İstenen türü zorlamak için şema kullanın.

## 🧪 Adım 4: Lint, Render ve Uç Durumları Test Edin

Chart'ı yerel olarak lint edip render edin:

```bash
helm lint ./template-lab --strict
helm template demo ./template-lab
```

Lint başarılı olmalıdır. Render edilen ConfigMap'in adı `demo-template-lab` olur; `template-lab` ve `demo` label'larını ve owner annotation'ını içerir. `environment` değeri `"development"` olur; `settings` içinde `"logLevel=info"` ve `"retries=3"`, `upstreams` içinde `"0:demo/catalog"` ve `"1:demo/billing"` bulunur. Tırnaklar bu iki block scalar değerinin gerçek karakterleridir. Render yerel olarak yapılır ve kurulum yapmaz.

Helm map'leri varsayılanlarla birleştirdiği için `settings: {}` gibi bir override tek başına varsayılan map elemanlarını kaldırmaz. Boş map dallarını test etmek için mevcut anahtarları `null` yapın; bu, birleştirme sırasında anahtarları kaldırır. Chart'ın yanında, dışında `empty-values.yaml` oluşturun:

```yaml filename="empty-values.yaml"
annotations:
  example.com/owner: null
settings:
  logLevel: null
  retries: null
upstreams: []
```

Bu kontrolleri çalıştırın; başarısız bir kontrol alt shell'den sıfır olmayan durumla çıkar:

```bash
(
  set -eu
  output=$(mktemp)
  trap 'rm -f "$output"' 0
  helm template demo ./template-lab > "$output"
  grep -Fq '"0:demo/catalog"' "$output"
  grep -Fq '"retries=3"' "$output"
  helm template demo ./template-lab -f empty-values.yaml > "$output"
  grep -Fq 'no settings' "$output"
  grep -Fq 'no upstreams' "$output"
  if grep -q '^[[:space:]]*annotations:' "$output"; then exit 1; fi
  if helm template demo ./template-lab --set-string environment= > "$output" 2>&1; then
    exit 1
  fi
  grep -Fq 'environment must be set' "$output"
  printf 'All render checks passed\n'
)
```

Son render, zorunlu değer boş olduğu için başarısız olmalıdır. `helm template`, render işlemini kontrol eder; kümedeki admission politikalarını veya çalışma davranışını doğrulamaz. Dağıtımdan önce chart'ı hedef Kubernetes sürümlerine karşı doğrulayın. Örnekteki ad kırpma, bu kısa chart ve release adları için uygundur; aynı önekle başlayan uzun adlarda çakışma yaratabilir.

## 🧪 Adım 5: Temizleyin

Yukarıdaki komutlar Kubernetes kaynağı oluşturmaz. İşiniz bittiğinde dosyaları yalnızca bu dizin alıştırma için oluşturulduysa kaldırın:

```bash
rm -r template-lab empty-values.yaml
```

---

## 🏁 Sonuç

Chart, label'lar için named helper, isteğe bağlı annotation'lar için `with` ve koleksiyon çıktısı için `range` kullanırken release kapsamına erişimi korur. Gerçek bir chart'ta kabul edilen değer türlerini ve uygulamanın veri biçimini açıkça tanımlayın; ardından render edilen kaynakları hedef kümeye karşı test edin.
