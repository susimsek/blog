---
title: 'Helm ile Tek Chart, Çok Ortam'
publishedDate: '2026-07-28'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Tek bir Helm chart oluşturun; geliştirme ve üretim values dosyalarıyla ayarlayın, release’leri ayırın, revision geçmişini inceleyip güvenle geri alın.'
thumbnail: '/images/helm-multi-environment-chart-thumbnail.webp'
readingTime: '7 min read'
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

Geliştirme ve üretim ortamlarında replica sayısı, kaynak bütçesi ve uç noktalar farklı olabilir. Her ortam için ayrı chart tutmak ise bu farkların zamanla birbirinden uzaklaşmasına yol açar. Helm, uygulamayı tek bir chart ile tanımlayıp ortama özel ayarları values dosyalarına taşımanızı sağlar. Bu rehber, bu akışı kurar ve her kurulumu ayrı bir release olarak izlenebilir ve geri alınabilir tutar.

## 🌟 Neden Tek Chart Kullanmalı?

Chart yeniden kullanılabilir pakettir; release ise chart’ın kurulu bir örneğidir. Ortak şablonları koruyup ortama özel ayarları `values-dev.yaml` ve `values-prod.yaml` dosyalarına koymak, Kubernetes manifestlerini çoğaltmadan farkları görünür ve gözden geçirilebilir hale getirir. Helm birden fazla values dosyasını soldan sağa birleştirir; çakışan anahtarlarda en son dosyanın değeri kullanılır.

Bu düzen tek başına iki ortamı eşdeğer yapmaz. Dağıtım hattınız boyunca aynı chart’ı ve uygulama çıktısını ilerletin; ortamları ayıran yapılandırma değişikliklerini ayrıca inceleyin.

## 📋 Gereksinimler

- `helm` komutuyla erişilebilen Helm CLI.
- Namespace ve iş yükü oluşturma yetkiniz olan geçici bir Kubernetes kümesine bağlı `kubectl`. Yeni `web-dev` ve `web-prod` namespace'leri kullanın; başka bir iş yüküne ait mevcut release'i yükseltmeyin.
- Kümenin çekebileceği bir container image. Örnek, chart’ın çalıştırılabilmesi için herkese açık `nginx:stable-alpine` image’ını kullanır; üretimde gözden geçirilmiş, değişmez bir image digest’i sabitleyin.
- YAML ve Kubernetes Deployment’ları hakkında temel bilgi.

## 🛠️ Adım 1: Chart Oluşturun

Başlangıç chart’ı oluşturun ve şablonlarıyla varsayılan değerlerini inceleyin:

```bash
helm create multi-env-web
```

Komut, içinde `Chart.yaml`, `values.yaml` ve başlangıç şablonları bulunan `multi-env-web/` dizinini oluşturur. Üretilen Deployment şablonu `replicaCount`, `image.repository`, `image.tag` ve `resources` gibi values anahtarlarını zaten kullanır; bu da işe yarar bir temel sağlar. Chart metadata’sını ve şablonları sürüm kontrolünde tutun; göndermeyi planlamadığınız örnek kaynakları kaldırın.

## 🛠️ Adım 2: Ortam Override Dosyaları Ekleyin

`multi-env-web/` chart dizininin yanına `values-dev.yaml` ve `values-prod.yaml` dosyalarını oluşturun, chart’ın içine koymayın. Her ikisi de aynı uygulama image’ını ve servisi tanımlar; üretim yapılandırması daha fazla replica ve daha yüksek bir kaynak bütçesi ister. Dağıtım overlay’lerini chart’ın dışında tutmak, chart paketine ortama özel dosyaların girmesini önler.

```yaml filename="values-dev.yaml"
replicaCount: 1

image:
  repository: nginx
  tag: stable-alpine
  pullPolicy: IfNotPresent

service:
  type: ClusterIP
  port: 80

resources:
  requests:
    cpu: 100m
    memory: 128Mi
  limits:
    cpu: 500m
    memory: 256Mi
```

```yaml filename="values-prod.yaml"
replicaCount: 3

image:
  repository: nginx
  tag: stable-alpine
  pullPolicy: IfNotPresent

service:
  type: ClusterIP
  port: 80

resources:
  requests:
    cpu: 200m
    memory: 256Mi
  limits:
    cpu: 1
    memory: 512Mi
```

Bu anahtarlar `helm create` ile üretilen chart ile uyumludur. Şablonları veya values şemasını değiştirirseniz override dosyalarını da aynı değişikliklere göre güncelleyin. `stable-alpine` etiketi laboratuvar için pratiktir ancak zamanla farklı bir image’a işaret edebilir; üretimde değişmez digest kullanın ve kaynak değerlerini ölçümlere göre gözden geçirin.

## 🧪 Adım 3: Lint Çalıştırıp İki Yapılandırmayı Render Edin

Her iki override dosyasını lint’ten geçirin, ardından kümeye bağlanmadan yerel olarak render edin:

```bash
helm lint ./multi-env-web -f ./values-dev.yaml
helm lint ./multi-env-web -f ./values-prod.yaml

helm template web-dev ./multi-env-web \
  --namespace web-dev \
  -f ./values-dev.yaml

helm template web-prod ./multi-env-web \
  --namespace web-prod \
  -f ./values-prod.yaml
```

Lint, chart’ın kontrollerden geçtiğini bildirmelidir. Render edilmiş Deployment’ta geliştirme release’i için bir, üretim release’i için üç replica; her ikisinde de ilgili dosyadaki image ve kaynak değerleri görünmelidir. `helm template` yalnızca yerel çıktı üretir, kaynakları kümeye kurmaz. Yanlış bir override’ın fark edilmeden kümeye ulaşmaması için çıktıları inceleyin veya CI’da karşılaştırın.

## ▶️ Adım 4: Ayrı Release’ler Kurun

Aynı chart’ı her ortam için ayrı bir release adı ve namespace ile kurun:

```bash
helm upgrade --install web-dev ./multi-env-web \
  --namespace web-dev \
  --create-namespace \
  -f ./values-dev.yaml

helm upgrade --install web-prod ./multi-env-web \
  --namespace web-prod \
  --create-namespace \
  -f ./values-prod.yaml
```

Hedef namespace içinde bu isimde release yoksa `upgrade --install` kurulum yapar; sonraki çalıştırmalarda aynı release’i günceller. Helm release’i namespace kapsamında tanımlanır; dolayısıyla `web-dev`/`web-dev` ve `web-prod`/`web-prod` farklı geçmişlere ve yapılandırmalara sahip olur. Namespace ayrımı operasyonel izolasyon sağlar ama tek başına tam bir güvenlik sınırı değildir; uygun RBAC ve küme politikalarını da uygulayın.

## 🧪 Adım 5: Doğrulayın, Güncelleyin ve Geri Alın

Helm’in iki release’i kaydettiğini ve Kubernetes’in beklenen iş yüklerini oluşturduğunu kontrol edin:

```bash
helm list --all-namespaces
kubectl get deployments,pods -n web-dev
kubectl get deployments,pods -n web-prod
```

Helm listesinde `web-dev` ve `web-prod`, kendi namespace’lerinde `deployed` durumuyla görünmelidir. Geliştirme Deployment’ı bir, üretim Deployment’ı üç replica hedeflemelidir; pod’lar `Ready` durumuna geçmelidir. Bir pod hazır değilse release’i sağlıklı kabul etmeden önce `kubectl describe pod` ve pod loglarıyla sorunu inceleyin.

Bu örnekte yeni bir üretim revision’ı oluşturmak için geçici bir replica override’ı uygulayın ve geçmişi inceleyin:

```bash
helm upgrade --install web-prod ./multi-env-web \
  --namespace web-prod \
  --create-namespace \
  -f ./values-prod.yaml \
  --set replicaCount=4

helm history web-prod --namespace web-prod
```

Geçmişte ilk kurulum ve yeni revision görünmelidir. `helm history` çıktısındaki önceki revision numarasını seçin; yeni bir örnekte bu numara `1` olur ve geri alın:

```bash
helm rollback web-prod 1 --namespace web-prod
helm history web-prod --namespace web-prod
kubectl get deployments -n web-prod
```

Helm geri alma işlemi geçmişteki revision’ı silmez; geri alma için yeni bir revision kaydeder. Deployment önceki replica ayarına dönmelidir. Helm rollback harici yan etkileri geri alamaz ve her veritabanı migration’ını güvenle tersine çeviremez. Uygulama ile veri migration’larının sürüm uyumluluğunu dağıtım planınıza dahil edin.

## 🛠️ Adım 6: Gizli Bilgileri Values Dosyalarına Koymayın

:::warning
Parola, token, özel anahtar veya başka bir kimlik bilgisini `values-dev.yaml`, `values-prod.yaml` ya da `--set` argümanlarına yazmayın. Values ve render edilmiş manifestler release kayıtlarında tutulabilir, komut geçmişine düşebilir veya inceleme sırasında yazdırılabilir. Kubernetes Secret içindeki Base64 kodlama şifreleme değildir.
:::

Kimlik bilgilerini yönetilen bir secret store veya şifreleme ve en az ayrıcalıklı RBAC ile korunan bir Kubernetes Secret akışı üzerinden sağlayın. Uygulama bir Secret’a ihtiyaç duyuyorsa chart’ı mevcut Secret’ı referans alacak şekilde uyarlayın ya da secret yönetim controller’ı kullanın; açık metin bilgileri ve çözülmüş secret dosyalarını repoya eklemeyin. Helm release verilerine erişimi de kısıtlayın.

Üretimde ayrıca chart ve image sürümlerini sabitleyin, render edilmiş manifestleri CI’da doğrulayın, kaynak ve erişilebilirlik politikalarını gerçek iş yükü ölçümlerine göre belirleyin ve geri alma sürecini test edin.

İşiniz bitince yalnızca bu laboratuvar için oluşturduğunuz release'leri kaldırın. Helm namespace'leri otomatik olarak silmez:

```bash
helm uninstall web-dev --namespace web-dev
helm uninstall web-prod --namespace web-prod
```

## 🛠️ İleri Okuma

- [Helm: Chart oluşturma](https://helm.sh/docs/helm/helm_create/)
- [Helm: Values dosyaları](https://helm.sh/docs/chart_template_guide/values_files/)
- [Helm: Lint](https://helm.sh/docs/helm/helm_lint/)
- [Helm: Template](https://helm.sh/docs/helm/helm_template/)
- [Helm: Upgrade](https://helm.sh/docs/helm/helm_upgrade/)
- [Helm: History](https://helm.sh/docs/helm/helm_history/)
- [Helm: Rollback](https://helm.sh/docs/helm/helm_rollback/)
- [Kubernetes: Secret kullanımı için iyi uygulamalar](https://kubernetes.io/docs/concepts/security/secrets-good-practices/)

---

## 🏁 Sonuç

Gözden geçirilmiş geliştirme ve üretim override’larına sahip tek chart, şablonları tutarlı tutarken ayrı release adları ve namespace’ler dağıtım geçmişlerini birbirinden ayırır. Üretim için sonraki adım, değişmez chart ve image çıktılarını CI üzerinden ilerletmek ve veritabanı ile secret yönetimi süreçleriyle birlikte rollback provasını yapmaktır.
