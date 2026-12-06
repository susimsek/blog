---
title: 'Helm Chart Bağımlılıklarını Yönetme'
publishedDate: '2026-07-26'
category:
  id: programming
  name: Programming
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Helm alt chart’larını sürüm kısıtları, takma adlar ve koşullarla tanımlayın; bağımlılık derlemelerini Chart.lock ile tekrarlanabilir kılıp lint ve render çıktısını karşılaştırın.'
thumbnail: '/images/helm-chart-dependencies-library-charts-thumbnail.webp'
readingTime: '8 min read'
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

Bir Helm chart’ı, başka chart’ların şablonlarını her uygulamada kopyalamak yerine onları bağımlılık olarak kullanabilir. Bu eğitimde üst chart’a isteğe bağlı bir `hello-world` alt chart’ı ekleyecek, değerlerini bir takma ad altında gruplayacak ve tekrarlanabilir bağımlılık çözümlemesini `Chart.lock` ile kaydedeceğiz. Örnekler manifestleri yerel ortamda render eder; Kubernetes kümesinde kaynak oluşturmaz.

## 🌟 Chart Bağımlılıkları Ne Sağlar?

Bir bağımlılık, başka bir chart’ı üst chart’ın içine paketler. Böylece üst chart bu bağımlılığı kendi release’inin parçası olarak kurup yönetebilir; bağımlılığın şablonları ve varsayılanları ayrı tutulur. Bu yaklaşım, bir bileşenin uygulama release’iyle sıkı biçimde bağlı olduğu durumlarda kullanışlıdır; ancak bileşenlerin yükseltme ve geri alma yaşam döngülerini de birbirine bağlar.

Helm bağımlılıkları `Chart.yaml` içinde tanımlar. Her bağımlılık girdisi chart adını, deposunu ve sürümünü ya da sürüm kısıtını belirtir. `alias` ve `condition` gibi isteğe bağlı alanlar, üst chart’ın kullanacağı adı ve Helm’in chart’ı ekleyip eklemeyeceğini belirler. Ayrıntılar için [Helm chart bağımlılıkları başvurusuna](https://helm.sh/docs/topics/charts/) bakın.

## 📋 Gereksinimler

- `helm` komutuyla erişilebilen Helm 3 veya üzeri.
- Render edilmiş çıktıyı kontrol etmek için `grep` içeren bir shell.
- Helm chart’ları, YAML ve Kubernetes kaynakları hakkında temel bilgi.
- Sabitlenen `hello-world` chart’ını Helm projesinin örnek chart deposundan indirmek için internet erişimi.

## 🛠️ Adım 1: Üst Chart’ı Oluşturun

`checkout` adında bir başlangıç chart’ı oluşturun. Helm; `Chart.yaml`, `values.yaml`, şablonlar ve bir test şablonu içeren üst chart’ı üretir.

```bash
helm create checkout
```

`checkout/Chart.yaml` dosyasını açın ve aşağıdaki bağımlılığı mevcut chart metadatasının altına ekleyin. Üretilen `apiVersion`, `name` ve chart `version` alanlarını koruyun; dosyada zaten `dependencies` bölümü varsa ikinci bir bölüm açmak yerine onu değiştirin.

```yaml filename="Chart.yaml"
dependencies:
  - name: hello-world
    version: '0.1.0'
    repository: 'https://helm.github.io/examples'
    alias: cache
    condition: cache.enabled
```

Bu örnek, [Helm projesinin örnek deposunda](https://github.com/helm/examples) tutulan `hello-world` chart’ının `0.1.0` sürümünü sabitler. Helm, `~0.1.0` gibi anlamsal sürüm kısıtlarını da kabul eder; bu ifade `0.2.0` altındaki uyumlu yama sürümlerine izin verir. Daha geniş bir kısıt, `helm dependency update` komutunun seçebileceği sürüm sayısını artırır. Bu yüzden oluşan kilit dosyasını commit edin ve kısıt ya da kilit güncellendiğinde değişikliği inceleyin.

## 🛠️ Adım 2: Alt Chart’ın Değerlerini Gruplayın ve Koşul Ekleyin

Takma ad, bağımlılığın üst chart’a görünen adını belirler. Bu bağımlılığa `cache` takma adı verildiğinden, `values.yaml` dosyasında ayarları `cache:` altında tanımlayın; alt chart’ın asıl adı olan `hello-world`, değer anahtarı olarak kullanılmaz.

```yaml filename="values.yaml"
cache:
  enabled: false
  replicaCount: 2
```

`condition`, `cache.enabled` yolunu izlediği için alt chart varsayılan olarak devre dışıdır. Bir değer dosyasıyla veya `--set cache.enabled=true` seçeneğiyle etkinleştirebilirsiniz. `replicaCount`, `cache` altında tanımlandığı için yalnızca alt chart’ın değerini değiştirir; üst chart’ın replica sayısı aynı kalır. Helm’in `global` anahtarıyla bilerek paylaşılan değerler dışında, alt chart’ın değerleri kendi takma adı altında kalır. Ek ayarları belirlemeden önce bağımlılığın kendi değer şemasını kontrol edin; üst chart’ın değerleri alt chart kapsamına kendiliğinden aktarılmaz.

## 🛠️ Adım 3: Bağımlılıkları Çözümleyip Kilit Dosyasını Oluşturun

Chart deposunu kaydedin ve ardından depo kök dizininden `helm dependency update` komutunu çalıştırın. Komut, `Chart.yaml` içindeki kısıtları okur, uygun chart sürümünü çözümler, chart arşivini `checkout/charts/` dizinine indirir ve `checkout/Chart.lock` dosyasını yazar.

```bash
helm repo add helm-examples https://helm.github.io/examples
helm dependency update ./checkout
```

Kilit dosyası çözümlenen bağımlılık ayrıntılarını ve bağımlılık tanımlarının özetini kaydeder. Hem `Chart.yaml` hem `Chart.lock` dosyasını commit edin; kilit dosyasını elle düzenlemeyin. İndirilen arşiv yerel render işlemlerinde kullanılır. Chart deposuna erişilemeyen ortamlarda derleme gerekirse arşivi de onaylı artifact sürecinizle saklayın veya yayımlayın.

Bir checkout veya CI derlemesinde depoyu kaydedip sürümleri yeniden çözümlemek yerine kilit dosyasını kullanın:

```bash
helm repo add helm-examples https://helm.github.io/examples
helm dependency build ./checkout
helm dependency list ./checkout
```

`build`, sürümleri yeniden müzakere etmeden `Chart.lock` içindeki duruma göre `charts/` dizinini oluşturur. `update` ise `Chart.yaml` üzerinden bağımlılıkları yeniden çözümler ve kilidi yeniler. Bağımlılık çözümlemesini değiştirmek istediğinizde `update`, tekrarlanabilir derlemelerde `build` kullanın. Kilit dosyası yoksa `build`, `update` gibi davranır; bu nedenle kilidi commit etmenin yerini tutmaz. Bu davranışlar [`helm dependency build`](https://helm.sh/docs/helm/helm_dependency_build/) ve [`helm dependency update`](https://helm.sh/docs/helm/helm_dependency_update/) belgelerinde açıklanır.

## 🧪 Adım 4: Lint Çalıştırıp İki Render Çıktısını Karşılaştırın

Herhangi bir kurulum yapmadan önce chart’ı lint edin ve tanımlı bağımlılıkları inceleyin. İlk render varsayılan devre dışı koşulu kullanır; ikinci render ise takma ad verilen `hello-world` chart’ını ve replica sayısı ayarını açıkça etkinleştirir.

```bash
helm lint --strict ./checkout
helm dependency list ./checkout

helm template checkout ./checkout > /tmp/checkout-disabled.yaml
helm template checkout ./checkout --set cache.enabled=true --set cache.replicaCount=2 > /tmp/checkout-enabled.yaml
```

Lint hatasız tamamlanmalı, bağımlılık listesinde `hello-world` bağımlılığının `0.1.0` sürümü görünmelidir. Devre dışı render yalnızca üst chart’ın kaynaklarını içermeli. Etkin çıktıda alt chart’ın Deployment’ı da bulunmalı; replica sayısı iki, üst chart’ın Deployment’ındaki replica sayısı ise bir kalmalıdır. Her çıktıda kaç Deployment belgesi olduğunu karşılaştırın:

```bash
grep -c '^kind: Deployment$' /tmp/checkout-disabled.yaml
grep -c '^kind: Deployment$' /tmp/checkout-enabled.yaml
grep -n '^  replicas:' /tmp/checkout-enabled.yaml
```

Deployment sayıları `1` ve `2` olmalıdır. Son komut alt chart için `2`, üst chart için `1` replica değeri göstermelidir. `helm template` manifestleri yerel makinede üretir ve Kubernetes kümesine bağlanmaz. Gerçek bir release’te kullanmadan önce render edilen adları, imaj başvurularını, kaynak isteklerini ve Secret’ları inceleyin. Kimlik bilgilerini commit edilen değer dosyalarına koymayın.

### Yardımcı Şablonları Library Chart ile Paylaşın

Application subchart kendi kaynaklarını üretir; library chart ise uygulama chart'larının çağırabileceği isimli şablonlar sağlar. `checkout` yanında bir library oluşturun:

```bash
mkdir -p common-labels/templates
```

Bu iki dosyayı sırasıyla `common-labels/` ve `common-labels/templates/` içine kaydedin:

```yaml filename="Chart.yaml"
apiVersion: v2
name: common-labels
version: 0.1.0
type: library
```

```gotemplate filename="_labels.tpl"
{{- define "common-labels.labels" -}}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service | quote }}
{{- end -}}
```

Bu girdiyi `checkout/Chart.yaml` içindeki mevcut `dependencies` listesine, `hello-world` girdisini koruyarak ekleyin:

```yaml
- name: common-labels
  version: '0.1.0'
  repository: 'file://../common-labels'
```

Yardımcı şablonu üst chart'a ait bir kaynakta kullanmak için `checkout/templates/library-demo.yaml` dosyasını oluşturun:

```gotemplate filename="library-demo.yaml"
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-library-demo
  labels:
    {{- include "common-labels.labels" . | nindent 4 }}
data:
  enabled: 'true'
```

Lock dosyasını güncelleyip yeniden render edin:

```bash
helm dependency update ./checkout
helm lint --strict ./checkout
helm template checkout ./checkout > /tmp/checkout-library.yaml
grep -A 5 '^  name: checkout-library-demo$' /tmp/checkout-library.yaml
```

ConfigMap içinde `app.kubernetes.io/instance: "checkout"` ve `app.kubernetes.io/managed-by: "Helm"` görünmelidir. Library kendi başına kaynak oluşturmaz; ConfigMap'i üst chart şablonu oluşturur. Library kaynağını ve güncellenmiş `Chart.lock` dosyasını birlikte commit edin; CI'da aynı göreli dizin düzeniyle `helm dependency build` kullanın. Helm'in [library chart rehberine](https://helm.sh/docs/topics/library_charts/) bakın.

## 🛠️ Adım 5: Doğru Release Sınırını Seçin

Üst chart, uygulama ve bağımlılığının genellikle birlikte dağıtıldığı, yükseltildiği ve geri alındığı durumlarda uygundur. Böylece tek bir değer arayüzü ve birlikte gruplanan kaynaklar için tek bir işlem elde edilir. Bunun karşılığında ortak bir yaşam döngüsü oluşur: alt chart’taki değişiklik tüm release’i etkileyebilir ve geri alma, release’in chart yapılandırmasını önceki sürüme döndürür; rastgele dış yan etkileri geri almaz.

Bağımsız işletilen sistemleri ayrı release’lerde tutun. Veritabanları, paylaşılan önbellekler, gözlemlenebilirlik yığınları ve başka bir ekibin sahip olduğu servislerin ayrı erişim kontrollerine, bakım aralıklarına, kalıcılık politikalarına ve yükseltme takvimlerine ihtiyacı olabilir. Bağımlılık kullanmak paketleme ve release orkestrasyonudur; alt bileşenin yalıtıldığı veya üretime hazır olduğu anlamına gelmez.

Bu eğitim yalnızca yerel render yaptı; Kubernetes kaynakları oluşturmadı. Chart’ı sadece alıştırma için oluşturduysanız, saklamak istediğiniz dosyaları ayırdıktan sonra çalışma dosyalarını silebilirsiniz:

```bash
helm repo remove helm-examples # yalnızca bu eğitim için eklediyseniz
rm -rf ./checkout ./common-labels /tmp/checkout-disabled.yaml /tmp/checkout-enabled.yaml /tmp/checkout-library.yaml
```

---

## 🏁 Sonuç

Üst chart artık takma ad verilmiş, isteğe bağlı bir bağımlılık tanımlıyor; `Chart.lock` ise seçilen sürümün tekrarlanabilir derlemelerde kullanılmasını sağlıyor. Sürüm değişikliklerini bilinçli yapın, CI’da bağımlılığın etkin ve devre dışı render çıktılarını doğrulayın ve bileşenin bağımsız operasyon yaşam döngüsü gerekiyorsa ayrı release kullanın.
