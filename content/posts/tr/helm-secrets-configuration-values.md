---
title: 'Helm Yapılandırması: Değer Önceliği ve Güvenli Sır Yönetimi'
publishedDate: '2026-07-08'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Helm değer önceliğini netleştirin, yapılandırmayı JSON Schema ile doğrulayın ve kimlik bilgilerini values dosyalarından, komut geçmişinden ve release erişiminden uzak tutun.'
thumbnail: '/images/helm-secrets-configuration-values-thumbnail.webp'
readingTime: '8 min read'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
  - id: 'security'
    name: 'Güvenlik'
    color: 'yellow'
---

Varsayılanlar, ortama özel dosyalar ve komut satırı override’ları aynı ayarlara katkı verdiğinde Helm yapılandırmasını anlamak zorlaşır. Kimlik bilgilerini sıradan yapılandırma gibi ele almak da dağıtımın güvenliğini zayıflatabilir. Bu rehber küçük bir chart oluşturur, değer önceliğini kanıtlar, yapılandırma sözleşmesini doğrular ve örneği secret içermeyecek şekilde tutar.

## 🌟 Değer Doğrulama Ne Sağlar?

Helm önce chart’ın `values.yaml` dosyasını kullanır, ardından kullanıcı tarafından sağlanan override’ları birleştirir. Birden fazla `-f` dosyasında aynı anahtar varsa en sağdaki dosya kazanır; komut satırındaki `--set` değerleri bu dosyalardan daha yüksek önceliğe sahiptir. Chart’a eklenen `values.schema.json`, `helm lint`, `helm template`, `helm install` ve `helm upgrade` gibi işlemlerde geçersiz yapılandırmayı reddedebilir.

Şema doğrulaması girdinin biçimini ve izin verilen değerleri denetler, gizliliği sağlamaz. Helm release kayıtları gönderilen değerleri ve render edilmiş manifestleri içerebilir. Bu nedenle kimlik bilgileri chart değerleri yerine özel bir secret yönetimi akışından sağlanmalıdır. Aşağıdaki örnekler yalnızca hassas olmayan ayarları kullanır.

## 📋 Gereksinimler

- Kurulu Helm CLI; `helm version` ile doğrulayın.
- Çalışma dizininde dosya oluşturma izni ve bir metin düzenleyici.
- Kubernetes kümesi gerekmez; `helm lint` ve `helm template` yerel doğrulama ve render işlemi yapar.
- YAML ve temel Kubernetes kaynaklarına aşinalık.

## 🛠️ Adım 1: Küçük Bir Yapılandırma Chart’ı Oluşturun

Ayarları sıradan uygulama yapılandırması olan minimal bir chart oluşturun. Çıktı bir ConfigMap olacak, Secret olmayacaktır.

```bash
mkdir -p safe-config/templates
```

`safe-config/Chart.yaml` dosyasını oluşturun:

```yaml filename="Chart.yaml"
apiVersion: v2
name: safe-config
description: A small chart for validating non-sensitive application settings
type: application
version: 0.1.0
appVersion: '1.0.0'
```

Chart varsayılanları için `safe-config/values.yaml` dosyasını oluşturun:

```yaml filename="values.yaml"
app:
  environment: development
  logLevel: info

service:
  port: 8080
```

Bu değerleri render etmek için `safe-config/templates/configmap.yaml` dosyasını oluşturun:

```yaml filename="configmap.yaml"
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-config
data:
  APP_ENV: {{ .Values.app.environment | quote }}
  LOG_LEVEL: {{ .Values.app.logLevel | quote }}
  SERVICE_PORT: {{ .Values.service.port | quote }}
```

Bu anahtarlar ortam etiketi, günlük seviyesi ve port gibi herkese açık yapılandırmalardır. Parola, token, özel anahtar veya kimlik bilgisi içeren bağlantı dizelerini bu dosyalara eklemeyin.

## 🛠️ Adım 2: Tipli Bir Values Sözleşmesi Tanımlayın

`safe-config/values.schema.json` dosyasını ekleyin. Bu dosya desteklenen anahtarları, türleri ve aralıkları tanımlar; yazım hatalarının veya desteklenmeyen değerlerin erken aşamada yakalanmasını sağlar.

```json filename="values.schema.json"
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "additionalProperties": false,
  "required": ["app", "service"],
  "properties": {
    "app": {
      "type": "object",
      "additionalProperties": false,
      "required": ["environment", "logLevel"],
      "properties": {
        "environment": {
          "type": "string",
          "enum": ["development", "staging", "production"]
        },
        "logLevel": {
          "type": "string",
          "enum": ["debug", "info", "warn", "error"]
        }
      }
    },
    "service": {
      "type": "object",
      "additionalProperties": false,
      "required": ["port"],
      "properties": {
        "port": {
          "type": "integer",
          "minimum": 1,
          "maximum": 65535
        }
      }
    }
  }
}
```

Şema bilinmeyen anahtarları özellikle reddeder. Chart geliştikçe varsayılanları ve şemayı birlikte güncelleyin; böylece sessizce yok sayılan bir ayar yerine anlaşılır bir doğrulama hatası alın. Mekanizmanın ayrıntıları için [Helm chart yapısı ve `values.schema.json`](https://helm.sh/docs/topics/charts/) belgesine bakın.

## 🛠️ Adım 3: Secret İçermeyen Ortam Override’ı Ekleyin

`values-production.yaml` dosyasını chart dizininin yanına koyun. Chart varsayılanlarını tekrarlamadan ortamı ve günlük seviyesini değiştirir.

```yaml filename="values-production.yaml"
app:
  environment: production
  logLevel: error
```

Values dosyaları soldan sağa birleştirilir; `app.logLevel` iki dosyada da varsa sonraki dosyadaki değer kullanılır. Chart’ın `values.yaml` dosyası temel ayar olmaya devam eder, `-f` dosyaları bunun üzerine yazılır. Böylece ortak chart varsayılanlarını gözden geçirilmiş, ortama özel yapılandırmadan ayırabilirsiniz. Birleştirme kuralları için [Helm values dosyaları rehberine](https://helm.sh/docs/chart_template_guide/values_files/) bakın.

## 🧪 Adım 4: Önceliği ve Şema Doğrulamasını Kontrol Edin

Chart’ı lint’ten geçirin, ardından üretim override’ını komut satırı değeriyle render edin:

```bash
helm lint -f ./values-production.yaml --set app.logLevel=warn ./safe-config

helm template storefront ./safe-config \
  --namespace storefront \
  -f ./values-production.yaml \
  --set app.logLevel=warn
```

İki komut da başarıyla tamamlanmalıdır. Render edilmiş ConfigMap içinde `APP_ENV: "production"`, `LOG_LEVEL: "warn"` ve `SERVICE_PORT: "8080"` bekleyin. Overlay varsayılan ortamı ve günlük seviyesini değiştirir; ardından `--set`, overlay’deki `error` seviyesinin üzerine yazar. Dosya sırası ve komut satırı override’ları [Helm install belgesinde](https://helm.sh/docs/helm/helm_install/) açıklanır.

Şimdi desteklenmeyen bir değeri deneyin. `values-invalid.yaml` dosyasını oluşturun:

```yaml filename="values-invalid.yaml"
app:
  environment: production
  logLevel: trace

service:
  port: 8080
```

Şu komutu çalıştırın:

```bash
helm template storefront ./safe-config -f ./values-invalid.yaml
```

Komut, `app.logLevel` değerinin şemadaki izin verilen seçenekler dışında olduğunu belirten bir hatayla sonlanmalıdır. Girdiyi `warn` veya izin verilen başka bir seviyeye düzeltin; geçersiz yapılandırmayı render etmek için doğrulamayı devre dışı bırakmayın.

## 🛠️ Adım 5: Kimlik Bilgilerini Helm Values Dışında Tutun

:::warning
Kimlik bilgilerini `values.yaml`, ortam overlay’leri, `--set` veya `--set-file` içine koymayın. Komut satırı değerleri kabuk geçmişine, süreç incelemesine, terminal kaydına veya CI günlüklerine düşebilir. Bir release’e gönderilen değerler release kaydından da okunabilir; manifest içine render edilmiş kimlik bilgileri saklanan manifestte yer alabilir. `helm get values <release>` bir inceleme komutudur, secret koruma mekanizması değildir.
:::

Kubernetes Secret verisi Base64 ile kodlanır; bu işlem şifreleme değildir. Kümede atıl durumdaki veriler için şifreleme uygulayın, Secret ve Helm release erişimini en az ayrıcalıklı RBAC ile sınırlayın ve CI’da secret içeren manifestleri yazdırmayın. Chart’ın JSON Schema dosyası yalnızca girdileri doğrular; onları maskelemez veya şifrelemez.

Bunun yerine kimlik bilgilerini yönetilen bir secret store’dan veya onaylı başka bir secret yönetim sisteminden alın. Bir controller ya da dağıtım entegrasyonu Kubernetes Secret’ı oluşturabilir; chart’a yalnızca mevcut Secret’ın adı gibi hassas olmayan bir referans verilir. Uygulamayı değeri mount edilmiş Secret’tan veya onaylı bir aktarım mekanizmasından okuyacak şekilde yapılandırın. Secret değerini Git, render edilmiş şablonlar, komut argümanları ve günlüklerden uzak tutun.

## 🧪 Adım 6: Release Sınırını Gözden Geçirin

Chart’ı dağıtıma almadan önce gerçek dağıtım değerleriyle render edin ve çıktıda yanlışlıkla kimlik bilgisi bulunmadığını inceleyin:

```bash
helm lint ./safe-config -f ./values-production.yaml
helm template storefront ./safe-config \
  --namespace storefront \
  -f ./values-production.yaml > rendered.yaml
```

Sonuç yalnızca beklenen ConfigMap’i ve hassas olmayan üç anahtarı içermelidir. `helm template` kümede kaynak oluşturmaz, ancak yerel `rendered.yaml` dosyasını yazar; işiniz bittiğinde bu dosyayı kaldırın. Örneği release kuracak şekilde değiştirirseniz önce render edilmiş çıktıyı inceleyin; işiniz bittiğinde demo kaynaklarını `helm uninstall storefront --namespace storefront` ile kaldırın.

## 🛠️ İleri Okuma

- [Helm: Values dosyaları](https://helm.sh/docs/chart_template_guide/values_files/)
- [Helm: Chart yapısı ve şema doğrulaması](https://helm.sh/docs/topics/charts/)
- [Helm: Install komutu ve değer önceliği](https://helm.sh/docs/helm/helm_install/)
- [Kubernetes: Secret kullanımı için iyi uygulamalar](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)

---

---

## 🏁 Sonuç

Katmanlı values dosyaları yapılandırmayı öngörülebilir kılar; `values.schema.json` ise chart beklentilerini çalıştırılabilir bir sözleşmeye dönüştürür. Kimlik bilgilerini Helm girdileri ve render edilmiş manifestlerin dışında tutun; üretim hazırlığının parçası olarak secret store ile release kayıtlarına erişimi de sınırlayın.
