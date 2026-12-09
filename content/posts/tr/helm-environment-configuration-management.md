---
title: 'Helm ile Ortama Göre Yapılandırma Yönetimi'
publishedDate: '2026-11-20'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Helm değerlerini katmanlayıp doğrulayın, ortamları karşılaştırın ve beklenmeyen değerleri taşımadan yükseltme ve geri alma işlemlerini uygulayın.'
thumbnail: '/images/helm-environment-configuration-management-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
---

Bir ortam dosyası, Helm sürümünün tüm yapılandırması değildir. Chart varsayılanları, sıralı değer dosyaları, komut satırı geçersiz kılmaları ve bazı durumlarda önceki sürüm değerleri kümeye ulaşan sonucu etkiler. Bu yazıda katmanları görünür hale getirip tekrarlanabilir bir yükseltme ve geri alma akışı uygulayacağız. Küçük chart yalnızca bu akışı göstermek içindir; üretim uygulaması değildir.

## 🌟 Açık Bir Değer Politikası Seçin

Helm, chart'ın `values.yaml` dosyasıyla başlar. `-f` ile verilen dosyalar sırayla bu değerleri geçersiz kılar: çakışan anahtarlarda en sağdaki dosya kazanır. `--set` ve benzeri seçenekler değer dosyalarının önüne geçer. Map yapıları özyinelemeli birleştirilir; listeler ve skaler değerler eklenmez, değiştirilir. Bir anahtarı `null` yapmak, birleştirme sırasında varsayılan anahtarı kaldırabilir. Ayrıntılar için [değerler kılavuzuna](https://helm.sh/docs/chart_template_guide/values_files/) ve [upgrade başvurusuna](https://helm.sh/docs/helm/helm_upgrade/) bakın.

Ortak tercihler için bir dosya, her ortam için ayrı bir dosya kullanın. Bunları gizli bilgi içermeden sürüm kontrolüne alın. Yükseltmede `--reset-values`, verilen geçersiz kılmaları uygulamadan önce açıkça yeni chart varsayılanlarından başlar; her zaman amaçlanan dosyaların tamamını verin. Buna karşılık `--reuse-values` önceki sürüm değerlerini yeni geçersiz kılmalarla birleştirir ve artık kullanılmayan ayarları koruyabilir. Örtük yükseltme davranışına güvenmeyin.

## 📋 Gereksinimler

- Helm CLI; `helm version` ile doğrulayın. Yerel render ve lint işlemleri küme gerektirmez.
- Bir kabuk ve `diff`. İsteğe bağlı sürüm alıştırması için `kubectl` ve namespace ile Deployment oluşturma yetkisi olan, geçici bir Kubernetes kümesi gerekir. Küme `nginx:1.27.5` imajını çekebilmelidir.
- Komutları boş bir çalışma dizininden çalıştırın. Örneğin chart bağımlılığı veya uygulama kaynak kodu yoktur; konteyner imajı NGINX'tir.

## 🛠️ Adım 1: Örnek Girdileri Oluşturun

Dizinleri oluşturun ve yazı boyunca bunların üst dizininde kalın:

```bash
mkdir -p env-demo/templates environments
```

`env-demo/Chart.yaml` dosyasını oluşturun:

```yaml filename="Chart.yaml"
apiVersion: v2
name: env-demo
description: A values layering demonstration
type: application
version: 0.1.0
```

Temel değerlerle `env-demo/values.yaml` dosyasını oluşturun. Ortam değişkenleri bu alıştırmada gözlemlenebilir yapılandırmadır; standart NGINX imajı davranışını bunlara göre değiştirmez.

```yaml filename="values.yaml"
replicas: 1
image: nginx:1.27.5
app:
  environment: local
  logLevel: info
```

`env-demo/templates/deployment.yaml` dosyasını oluşturun. Değişmeyen seçiciler release adını kullanır; ortam değerleri değiştiğinde yükseltme Pod şablonunu günceller.

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ .Release.Name }}-web
spec:
  replicas: {{ .Values.replicas }}
  selector:
    matchLabels:
      app: {{ .Release.Name }}-web
  template:
    metadata:
      labels:
        app: {{ .Release.Name }}-web
    spec:
      containers:
        - name: web
          image: {{ .Values.image | quote }}
          ports:
            - containerPort: 80
          env:
            - name: APP_ENV
              value: {{ .Values.app.environment | quote }}
            - name: LOG_LEVEL
              value: {{ .Values.app.logLevel | quote }}
```

Ortak yapılandırmayı `environments/common.yaml` dosyasına, ortama özgü değerleri sonraki iki dosyaya ekleyin:

```yaml filename="common.yaml"
app:
  logLevel: warn
```

```yaml filename="dev.yaml"
replicas: 1
app:
  environment: dev
  logLevel: debug
```

```yaml filename="prod.yaml"
replicas: 3
app:
  environment: prod
```

`common.yaml` ardından `prod.yaml` kullanıldığında üretim ortamı `warn` değerini devralır. Geliştirme ortamı bunu `debug` olarak değiştirir. İmaj ve belirtilmeyen diğer anahtarlar chart varsayılanlarından gelmeye devam eder.

## 🛠️ Adım 2: Birleştirilmiş Değerleri Doğrulayın

`env-demo/values.schema.json` dosyasını oluşturun. Şema her ortam dosyasını tek başına değil, birleştirilmiş sonucu doğrular. Geçersiz tür ve seçeneklerin yanı sıra bilinmeyen alanları da reddeder.

```json filename="values.schema.json"
{
  "$schema": "https://json-schema.org/draft-07/schema#",
  "type": "object",
  "additionalProperties": false,
  "required": ["replicas", "image", "app"],
  "properties": {
    "replicas": { "type": "integer", "minimum": 1 },
    "image": { "type": "string", "minLength": 1 },
    "app": {
      "type": "object",
      "additionalProperties": false,
      "required": ["environment", "logLevel"],
      "properties": {
        "environment": { "type": "string", "enum": ["local", "dev", "prod"] },
        "logLevel": { "type": "string", "enum": ["debug", "info", "warn", "error"] }
      }
    }
  }
}
```

Her iki birleşimi lint ile kontrol edin ve geçersiz bir değerin reddedildiğini doğrulayın:

```bash
helm lint --strict ./env-demo -f environments/common.yaml -f environments/dev.yaml
helm lint --strict ./env-demo -f environments/common.yaml -f environments/prod.yaml
helm template demo ./env-demo -f environments/common.yaml -f environments/prod.yaml --set replicas=0
```

Son komutun şema hatasıyla sıfırdan farklı durum kodu döndürmesi gerekir. Doğrulama install ve upgrade sırasında da yapılır; bkz. [Helm chart şemaları](https://helm.sh/docs/topics/charts/#schema-files). Şema değer sözleşmesini kontrol eder; imajın varlığını veya kümenin yeterli kapasitesini doğrulamaz.

## 🧪 Adım 3: Render Edilen Ortamları Karşılaştırın

İki yapılandırmayı yerel dosyalara render edip farkları inceleyin:

```bash
helm template demo ./env-demo -f environments/common.yaml -f environments/dev.yaml > /tmp/env-demo-dev.yaml
helm template demo ./env-demo -f environments/common.yaml -f environments/prod.yaml > /tmp/env-demo-prod.yaml
diff -u /tmp/env-demo-dev.yaml /tmp/env-demo-prod.yaml || true
```

Replica sayısında (`1` ve `3`), `APP_ENV` (`dev` ve `prod`) ve `LOG_LEVEL` (`debug` ve `warn`) değerlerinde fark bekleyin. `diff`, dosyalar farklıysa sıfırdan farklı durum kodu döndürür; `|| true` inceleme komutunun bir kabuk betiğini durdurmasını önler. Yerel render canlı küme durumunu, admission politikalarını veya yükseltmenin başarılı olacağını doğrulamaz. CI ortamında her ortamı render edin ve çıktıyı mevcut dağıtılmış revizyonla ayrıca karşılaştırın.

## ▶️ Adım 4: Release'i İnceleyin, Yükseltin ve Geri Alın

:::warning
Yalnızca geçici bir küme kullanın. Ayrılmış namespace'i oluşturmadan önce context'i kontrol edin. Temizlik bu namespace'i sileceğinden mevcut bir `helm-env-demo` namespace'ini kullanmayın.
:::

```bash
kubectl config current-context
kubectl create namespace helm-env-demo
helm install demo ./env-demo -n helm-env-demo -f environments/common.yaml -f environments/dev.yaml --wait --timeout 5m
helm history demo -n helm-env-demo
helm get values demo -n helm-env-demo
helm get values demo -n helm-env-demo --all
```

`helm get values`, kullanıcı tarafından release'e verilen değerleri; `--all` ise varsayılanları içeren hesaplanmış değerleri gösterir. Bu komutlar canlı nesnelere doğrudan yapılan değişiklikleri değil, saklanan release'i inceler. İlk kurulumda hesaplanmış değerler `replicas: 1`, `environment: dev` ve `logLevel: debug` içermelidir. Gerçek iş yükünü ayrıca kontrol edin:

```bash
kubectl rollout status deployment/demo-web -n helm-env-demo
kubectl get deployment demo-web -n helm-env-demo -o yaml
```

Şimdi dev ortamını koruyarak onaylanmış bir yapılandırma değişikliğini canlandırın. `--set` burada bilerek geçicidir ve en yüksek önceliğe sahiptir:

```bash
helm upgrade demo ./env-demo -n helm-env-demo --reset-values -f environments/common.yaml -f environments/dev.yaml --set app.logLevel=info --wait --timeout 5m
helm get values demo -n helm-env-demo --all
helm history demo -n helm-env-demo
```

Hesaplanan log seviyesi artık `info` olur. Bu tek seferlik değeri kaldırmak için amaçlanan dosyaların tamamını açık bir reset ile yeniden uygulayın:

```bash
helm upgrade demo ./env-demo -n helm-env-demo --reset-values -f environments/common.yaml -f environments/dev.yaml --wait --timeout 5m
helm get values demo -n helm-env-demo --all
helm history demo -n helm-env-demo
```

Log seviyesi yeniden `debug` olur. Önceki geçmiş çıktısından hesaplanmış değeri `info` olan revizyonu bulun (yeni ve başarılı bir çalışmada revizyon 2), inceleyin ve ona geri dönün:

```bash
helm get values demo -n helm-env-demo --revision 2 --all
helm rollback demo 2 -n helm-env-demo --wait --timeout 5m
helm history demo -n helm-env-demo
helm get values demo -n helm-env-demo --all
kubectl rollout status deployment/demo-web -n helm-env-demo
```

Rollback, seçilen geçmiş release'i kullanarak yeni bir release revizyonu oluşturur; dış yan etkileri veya veritabanı geçişlerini geri almaz. Yeni olmayan bir release'te kullanmadan önce gerçek revizyon numarasını doğrulayın. Resmi [get values](https://helm.sh/docs/helm/helm_get_values/), [history](https://helm.sh/docs/helm/helm_history/) ve [rollback](https://helm.sh/docs/helm/helm_rollback/) başvurularına bakın.

## 🛠️ Adım 5: Temizleyin ve Yapılandırmayı Koruyun

Örnek release'i ve ona ayrılmış namespace'i, ardından yerel render dosyalarını silin:

```bash
helm uninstall demo -n helm-env-demo
kubectl delete namespace helm-env-demo
rm -f /tmp/env-demo-dev.yaml /tmp/env-demo-prod.yaml
```

Release'i kurmadıysanız ilk iki komutu atlayın. Artık gerekmediğinde yerel `env-demo` ve `environments` dizinlerini de silin.

Parolaları, token'ları veya özel anahtarları values dosyalarına, `--set` argümanlarına, render edilmiş manifestlere ya da CI günlüklerine koymayın. Helm release depolaması ve `helm get values`, verilen değerleri okuma yetkisi olanlara gösterebilir; Kubernetes Secret nesneleri de uygun disk üzerinde şifreleme ve kısıtlayıcı RBAC gerektirir. Onaylı bir harici gizli bilgi yöneticisi ve küme tarafı entegrasyonu kullanın, chart yapılandırmasında yalnızca Secret referanslarını taşıyın ve release'leri ve iş yüklerini kimin okuyabildiğini gözden geçirin. Bu örnekteki imaj etiketi alıştırma için uygundur ancak değişmez değildir: gerçek bir iş yükünde incelenmiş bir digest, uygun kaynak sınırları, sağlık kontrolleri ve güvenlik önlemleri kullanın.

---

## 🏁 Sonuç

Küçük bir değer sözleşmesi oluşturdunuz, render edilmiş iki ortamı karşılaştırdınız ve açık reset ile rollback işlemlerinin release değerlerini nasıl etkilediğini gördünüz. Sıralı dosya listesini dağıtım prosedürüyle birlikte tutun, uygulamadan önce değişiklikleri gözden geçirin ve geri almayı uygulamanın gerçek verileri ve dış bağımlılıklarıyla test edin.
