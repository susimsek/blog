---
title: 'Helm lookup ile Kubernetes Kaynaklarını Okuma'
publishedDate: '2026-11-28'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-12-06'
summary: 'Helm lookup ile mevcut bir ConfigMap okuyun; yerel ve küme bağlantılı çıktıları, eksik veri ve erişim hatalarını inceleyin.'
thumbnail: '/images/helm-chart-lookup-kubernetes-resources-thumbnail.webp'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'helm'
    name: 'Helm'
    color: 'purple'
---

Bazen bir chart, kümede zaten bulunan bir değere ihtiyaç duyar. Helm'in `lookup` fonksiyonu, şablon oluşturulurken bu nesneyi okuyabilir; ancak sonuç kümeye ve Helm'i çalıştıran kimliğe bağlıdır. Bu uygulamada gizli olmayan bir ConfigMap değeri oluşturulan manifest'e aktarılır ve çevrimdışı varsayılan değer gösterilir.

## 🌟 lookup Nasıl Çalışır?

İmza `lookup apiVersion kind namespace name` şeklindedir. Adı belirtilen sorgu, nesneyi sözlük olarak döndürür; nesne bulunamazsa sonuç boştur. Boş ad, nesneleri `items` içinde dönen bir liste ister; bunun için buradaki `get` yerine `list` yetkisi gerekir. Küme kapsamındaki bir tür için namespace boş bırakılır. Ayrıntılar için [Helm lookup belgesine](https://helm.sh/docs/chart_template_guide/functions_and_pipelines/#using-the-lookup-function) bakın.

Sonuç, oluşturma anındaki bir görüntüdür; canlı referans veya sürekli eşitleme değildir. Aynı işlemde oluşturulacak bir nesneyi güvenilir biçimde okuyamaz: Helm, kaynakları uygulamadan önce şablonları oluşturur. Kaynak ConfigMap'in daha sonra değişmesi kurulu release'i kendiliğinden güncellemez.

## 📋 Gereksinimler

- Helm `4.1.0` ve hedef Kubernetes kümesiyle uyumlu `kubectl`. Chart, `v1` ConfigMap API'sini kullanır ve chart bağımlılığı içermez; uygulama Kubernetes 1.34'ü hedefler. Sürümleri `helm version` ve `kubectl version --client` ile kontrol edin.
- Yalnızca küme bağlantılı adımlar için, geçici bir test kümesi ve özellikle doğruladığınız bir kubeconfig context'i. Bu uygulamayı paylaşılan veya üretim kümesinde çalıştırmayın. `kubectl config current-context` seçili context'i gösterir; devam etmeden gerçek kümeyi ayrıca doğrulayın.
- Yeni bir namespace oluşturma ve silme, içinde test ConfigMap'i oluşturma yetkisi. Helm kimliğinin adı belirtilen kaynak ConfigMap için `get` yetkisi olmalıdır; API keşfi veya sunucu tarafı doğrulama ek yetki gerektirebilir. Cluster-admin vermek yerine yöneticinizden dar kapsamlı erişim isteyin.
- Bir kabuk ve boş bir çalışma dizini. Chart için container imajı veya ağdan imaj indirme gerekmez.

Çevrimdışı komutlar Helm 4.1.0 ile kontrol edildi. Canlı küme, RBAC ve temizlik adımları geçici bir küme gerektirdiğinden bu yazı için çalıştırılmadı.

## 🛠️ Adım 1: Chart'ı Oluşturun

Çalışma dizininizde `lookup-demo/templates/` dizinini oluşturun ve ilk iki dosyayı `lookup-demo/Chart.yaml` ve `lookup-demo/values.yaml` olarak kaydedin:

```yaml filename="Chart.yaml"
apiVersion: v2
name: lookup-demo
description: Read a ConfigMap during rendering
type: application
version: 0.1.0
```

```yaml filename="values.yaml"
sourceName: source-settings
fallbackRegion: unknown
```

Sonraki içeriği `lookup-demo/templates/result.yaml` olarak kaydedin. Sorgu release namespace'ini kullanır; `default dict`, `data` eksik veya null olduğunda erişimi korur.

```yaml filename="result.yaml" {1-6}
{{- $source := lookup "v1" "ConfigMap" .Release.Namespace .Values.sourceName -}}
{{- $region := .Values.fallbackRegion -}}
{{- if $source -}}
  {{- $data := default dict $source.data -}}
  {{- $region = default $region (get $data "region") -}}
{{- end }}
apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ .Release.Name }}-result
data:
  region: {{ $region | quote }}
```

Kaynak yalnızca okunur; çıktı ayrı bir ConfigMap'tir. Nesne yoksa, `data` eksik veya null ise ya da `region` eksik veya boşsa sonuç `unknown` olur. Bu uygun değilse `values.yaml` içindeki `fallbackRegion` değerini değiştirin. Yetki reddi veya API hatası eksik nesne sayılmaz; şablon oluşturma durur.

## 🧪 Adım 2: Küme Olmadan Çıktı Oluşturun

`lookup-demo` dizinini içeren dizinde şu komutları çalıştırın:

```bash
helm lint ./lookup-demo
helm template demo ./lookup-demo --namespace helm-lookup-lab --dry-run=client
```

Oluşturulan manifest şu bölümü içerir:

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: demo-result
data:
  region: 'unknown'
```

İstemci tarafı oluşturma kümeyi sorgulamaz; dolayısıyla varsayılan değerin görünmesi kaynak nesnenin bulunmadığını kanıtlamaz. `helm lint` ve yerel çıktı yararlı kontrollerdir, ancak canlı sorgu yetkisini veya gerçek değeri doğrulamaz. [Helm hata ayıklama rehberine](https://helm.sh/docs/chart_template_guide/debugging/) bakın.

## ▶️ Adım 3: Küme Bağlantılı Denemeyle Karşılaştırın

Yalnızca doğruladığınız geçici test kümesinde yeni bir namespace oluşturun. Zaten varsa durun ve kullanılmayan başka bir ad seçerek aşağıdaki tüm `helm-lookup-lab` değerlerini değiştirin. Bu komutlar gerçek test kaynakları oluşturur; Helm komutu ise yalnızca chart çıktısını üretir.

```bash
kubectl create namespace helm-lookup-lab
kubectl -n helm-lookup-lab create configmap source-settings --from-literal=region=eu-west
kubectl auth can-i get configmaps/source-settings -n helm-lookup-lab
helm template demo ./lookup-demo --namespace helm-lookup-lab --dry-run=server
```

Yetki kontrolü `yes` demelidir. Erişim varsa ve API sağlıklıysa son komut `demo-result` içinde `region: "eu-west"` üretmelidir. `no`, geçerli kimliğin bu nesneyi okuma yetkisi olmadığını gösterir; yeniden denemeden önce yöneticinizden yetki isteyin. Bu kontrol tek başına API keşfinin veya Helm'in gerektirdiği diğer işlemlerin başarılı olacağını garanti etmez.

Şimdi kaynağı silin ve sunucu bağlantılı denemeyi tekrarlayın:

```bash
kubectl -n helm-lookup-lab delete configmap source-settings
helm template demo ./lookup-demo --namespace helm-lookup-lab --dry-run=server
```

Üretilen bölge değeri yeniden `"unknown"` olmalıdır. Boş veri durumunu da denemek için kaynağı veri olmadan yeniden oluşturun:

```bash
kubectl -n helm-lookup-lab create configmap source-settings
helm template demo ./lookup-demo --namespace helm-lookup-lab --dry-run=server
```

API, `data` alanını ister döndürmesin ister null döndürsün, bölge yine `"unknown"` olmalıdır. Erişilemeyen API, yanlış context, geçersiz tür veya `Forbidden` yanıtı zararsız bir eksiklik olarak değerlendirilmez: hatayı inceleyip bağlantıyı, API erişilebilirliğini veya yetkileri düzeltin. Kapsamlı yetkilendirme için [Kubernetes RBAC rehberine](https://kubernetes.io/docs/reference/access-authn-authz/rbac/) bakın. Bir `Role`, `get` yetkisini `resourceNames: [source-settings]` ile sınırlayabilir; liste sorgusu ise `list` gerektirir ve daha fazla nesneyi açığa çıkarabilir.

## 🛠️ Adım 4: Güvenliği ve Temizliği Değerlendirin

`lookup`, ileride çalışacak iş yükünün service account'u ile değil, Helm istemcisinin Kubernetes kimliğiyle çalışır. Secret içeriğini şablonlara okumaktan kaçının: oluşturulan manifest'ler, komut çıktıları, CI günlükleri ve Helm release kayıtları içeriği açığa çıkarabilir. Kolaylık için Secret erişimi vermeyin. Kümeye bağlı çıktı ayrıca çevrimdışı CI ve tekrarlanan dağıtımların aynı sonucu vermesini zorlaştırır; canlı durum gerekmiyorsa açık values değerlerini tercih edin.

Yalnızca bu uygulama için yeni oluşturduğunuz namespace'i, başka kaynak içermediğini doğruladıktan sonra silin. Namespace'in silinmesi içindeki her şeyi kaldırır:

```bash
kubectl delete namespace helm-lookup-lab
```

Hiçbir Helm release'i kurulmadığından kaldırılacak bir release yoktur. Artık gerekmediğinde yerel `lookup-demo` dizinini silebilirsiniz.

---

## 🏁 Sonuç

Bu chart, küme bağlantılı oluşturma sırasında adı belirtilen bir ConfigMap'i okur; nesne veya değer eksikse varsayılan değeri kullanır. Yerel oluşturma her zaman varsayılan değeri gösterirken yetki ve API hataları ayrıca incelenmelidir. Sonucu belirli bir ana ait girdi olarak değerlendirin ve kullanmadan önce gerçek dağıtım kimliğiyle test edin.
