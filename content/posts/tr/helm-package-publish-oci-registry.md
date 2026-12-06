---
title: 'Helm Chart’larını OCI Registry’ye Paketleme ve Yayımlama'
publishedDate: '2026-08-04'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Sürümlenmiş Helm chart’ını paketleyip doğrulayın, güvenli kimlik doğrulamayla OCI registry’ye yayımlayın; ardından tam sürümü çekip içeriğini ve manifestini denetleyin.'
thumbnail: '/images/helm-package-publish-oci-registry-thumbnail.webp'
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

Bir Helm chart’ı yalnızca geliştirildiği kümede kullanılmak zorunda değildir: ekipler chart’ı doğrulayabilir, sürümlenmiş bir arşive paketleyebilir ve OCI uyumlu bir registry üzerinden dağıtabilir. Bu rehber küçük bir chart’ı yerel kontrollerden registry referansına taşır, ardından aynı sürümü yeniden çekip incelemeyi gösterir. Komutlarda registry erişimi için yer tutucular kullanılır; gerçek bir yükleme yapılmaz.

## 🌟 Helm Chart’ları OCI Registry’de Nasıl Saklanır?

OCI registry, Helm chart artifact’larını diğer OCI uyumlu içeriklerle birlikte saklar. Helm artifact adını `Chart.yaml` içindeki `name` alanından, etiketini ise chart’ın anlamsal `version` değerinden üretir. Bu nedenle `helm push` hedefinde yalnızca registry ve namespace yolu bulunur: chart adını ve sürümünü Helm kendisi ekler. İndirme ve inceleme işlemlerindeyse OCI referansına chart adını ekleyip sürümü `--version` ile seçin.

Chart sürümünü yayın artifact’ının kimliği olarak ele alın. Şablon veya varsayılan değer değişikliği paket içeriğini değiştirdiğinden yeni bir sürüm yayımlamadan önce `version` değerini artırın. `appVersion` uygulama sürümünü açıklar ve bilgilendirme amaçlıdır; OCI etiketini belirlemez. Tüm kurallar için [Helm OCI registry rehberine](https://helm.sh/docs/topics/registries/) ve [chart yapısı başvurusuna](https://helm.sh/docs/topics/charts/) bakın.

## 📋 Gereksinimler

- OCI desteğinin varsayılan olarak etkin olduğu Helm 3.8 veya üstü. Sürümü `helm version` ile kontrol edin.
- Bir terminal, Git ve Helm chart’ları ile Kubernetes manifestleri hakkında temel bilgi.
- Helm artifact’larını destekleyen bir OCI registry’ye erişim ve hedef namespace’e yazma/okuma yetkili bir token. Paketleme ve render adımları için Kubernetes kümesi gerekmez.
- Token’ı ortama güvenli biçimde aktarmanın bir yolu; örneğin CI secret store veya parola yöneticisi. Gerçek token’ı chart’a, kabuk betiğine, kaynak dosyasına ya da komut satırı argümanına yazmayın.

## 🛠️ Adım 1: Sürüm Bilgileriyle Chart Oluşturun

Başlangıç chart’ı üretip dizinine geçin:

```bash
helm create web-api
cd web-api
```

`Chart.yaml` dosyasını açıp chart kimliği ve sürüm bilgilerini ayarlayın. Bu rehberde gerekli alanlar şöyledir:

```yaml
apiVersion: v2
name: web-api
description: A Helm chart for a small web API
type: application
version: 0.1.0
appVersion: '1.8.0'
```

`name` değerini chart dizin adıyla uyumlu tutun ve geçerli bir anlamsal chart sürümü kullanın. Paketlenmiş chart değiştiğinde uygulama image’ının sürümü aynı kalsa bile `version` değerini artırın. Uygulama sürümü değiştiğinde `appVersion` alanını güncelleyin; bu alan chart sürümünün yerine geçmez. Alanlar ve chart’a dahil edilebilecek dosyalar için [Helm chart rehberine](https://helm.sh/docs/topics/charts/) bakın.

## 🧪 Adım 2: Chart’ı Lint’ten Geçirin, Render Edin ve Paketleyin

Dağıtılabilir bir arşiv oluşturmadan önce chart kontrollerini çalıştırın:

```bash
helm lint .
helm template web-api-preview . --namespace preview > ../rendered.yaml
```

`helm lint` chart’ın kontrollerden geçtiğini bildirmeli ve hata vermemelidir. `helm template` Kubernetes manifestlerini yerel olarak render eder; kümeye bağlanmaz veya kaynak oluşturmaz. `../rendered.yaml` dosyasındaki image, port, etiket, kaynak ayarları ve namespace değerlerini inceleyin. Başlangıç chart’ında uygulamanın kullanmayacağı örnek yapılandırmalar bulunabilir; yayımlamadan önce bunları kaldırın veya uyarlayın. Resmî başvurular: [`helm lint`](https://helm.sh/docs/helm/helm_lint/) ve [`helm template`](https://helm.sh/docs/helm/helm_template/).

Üst dizine dönün, artifact dizinini oluşturun ve chart’ı paketleyin:

```bash
cd ..
mkdir -p dist
helm package ./web-api --destination ./dist
helm show chart ./dist/web-api-0.1.0.tgz
```

Paketleme komutu `dist/web-api-0.1.0.tgz` dosyasının kaydedildiğini bildirmelidir. `helm show chart` çıktısında chart adı `web-api`, chart sürümü `0.1.0`, uygulama sürümü `1.8.0` görünmelidir. Arşiv adı, `Chart.yaml` içindeki chart adı ve `version` değerinden türetilir; OCI sürüm etiketi de aynı chart sürümünü kullanır. Dosya filtreleme veya paketleme seçenekleri için [`helm package` başvurusunu](https://helm.sh/docs/helm/helm_package/) inceleyin.

## 🛠️ Adım 3: Token’ı Açığa Çıkarmadan Registry Erişimini Ayarlayın

Kabuk oturumu için gizli olmayan registry bilgilerini ve kullanıcı adını tanımlayın. Örnek host ve namespace değerlerini kendi registry’nizdekilerle değiştirin; sağlayıcı gerektiriyorsa namespace’i önceden oluşturun.

```bash
export HELM_REGISTRY_HOST='ghcr.io'
export HELM_REGISTRY_NAMESPACE='OWNER/helm-charts'
export HELM_REGISTRY_USER='REGISTRY_USERNAME'
```

`HELM_REGISTRY_TOKEN` değerini CI secret store’dan veya başka bir güvenli kimlik bilgisi sağlayıcısından aktarın. Token’ı komuta yazmayın, kabuk geçmişinde bırakmayın veya `.env` dosyasına commit etmeyin. Helm, token’ı standart girdiden okuyabilir:

```bash
printf '%s' "$HELM_REGISTRY_TOKEN" |
  helm registry login "$HELM_REGISTRY_HOST" \
    --username "$HELM_REGISTRY_USER" \
    --password-stdin
```

Başarılı olduğunda Helm registry’ye giriş yapıldığını bildirir. Login argümanı registry host’udur; `oci://` adresi veya chart yolu değildir. Yalnızca gerekli repository işlemlerine izin veren bir token kullanın, yerel Helm kimlik bilgisi yapılandırmasını koruyun ve paylaşımlı bir runner veya iş istasyonunda oturum artık gerekmiyorsa çıkış yapın. Desteklenen giriş akışı [registry rehberinde](https://helm.sh/docs/topics/registries/#authenticating-to-a-registry) açıklanmıştır.

## ▶️ Adım 4: Paketlenmiş Chart’ı Push Edin

`.tgz` arşivini OCI namespace’ine gönderin. Push hedefinin sonuna `/web-api` veya `:0.1.0` eklemeyin:

```bash
helm push ./dist/web-api-0.1.0.tgz \
  "oci://$HELM_REGISTRY_HOST/$HELM_REGISTRY_NAMESPACE"
```

Helm, paket içindeki chart adı ve anlamsal sürümü okur. Çıktı aşağıdaki gibi bir referans içermelidir:

```text
Pushed: ghcr.io/OWNER/helm-charts/web-api:0.1.0
Digest: sha256:<registry-manifest-digest>
```

Host, yol ve digest registry’ye göre değişir. Dönen digest’i yayın kanıtıyla birlikte kaydedin. Digest, push edilen OCI manifestini tanımlar; yerel `.tgz` dosyasının checksum değeriyle aynı değildir. OCI etiketlerinin değiştirilebilirliği registry politikasına bağlıdır; destekleniyorsa yayın etiketlerinin değiştirilmesini engelleyin ve chart sürümünü değişen içerik için tekrar kullanmayın. Chart paketindeki her değişiklikte `version` değerini artırın, yeniden paketleyin ve yeni sürüm yayımlayın. Resmî [`helm push` yönergeleri](https://helm.sh/docs/topics/registries/#the-push-subcommand) ayrıntıları açıklar.

## 🧪 Adım 5: Yayımlanan Sürümü Çekip Doğrulayın

Chart’ı tam OCI adı ve sürümüyle indirin. Push hedefinin aksine pull referansı chart adını içerir:

```bash
mkdir -p downloaded
helm pull \
  "oci://$HELM_REGISTRY_HOST/$HELM_REGISTRY_NAMESPACE/web-api" \
  --version 0.1.0 \
  --destination ./downloaded
```

Helm, çekilen chart’ı ve bir digest’i bildirmelidir. Yerel arşivin bulunduğunu doğrulayıp metadata’sını ve render edilmiş manifestleri inceleyin:

```bash
helm show chart ./downloaded/web-api-0.1.0.tgz
helm template web-api-preview ./downloaded/web-api-0.1.0.tgz \
  --namespace preview > ./downloaded/rendered.yaml
```

Chart metadata’sında `web-api` ve `0.1.0` sürümü görünmeli; render edilen çıktıda paketlemeden önce incelediğiniz Kubernetes kaynak türleri ve yapılandırmaları bulunmalıdır. Registry’den doğrudan inceleme için aşağıdaki komutlar aynı chart referansını ve sürümü kabul eder:

```bash
helm show chart \
  "oci://$HELM_REGISTRY_HOST/$HELM_REGISTRY_NAMESPACE/web-api" \
  --version 0.1.0

helm template web-api-preview \
  "oci://$HELM_REGISTRY_HOST/$HELM_REGISTRY_NAMESPACE/web-api" \
  --version 0.1.0 \
  --namespace preview
```

Doğrudan komutlar chart metadata’sını göstermeli ve kümeye kurulum yapmadan manifestleri render etmelidir. Dağıtım hattında seçilen sürümü ve registry digest’ini birlikte terfi kaydında tutun; artifact’ı registry’ler arasında kopyaladıktan sonra yeniden doğrulayın. Her ortam için chart’ı baştan derlemeyin.

## 🛠️ Adım 6: Kontrollü Terfi Edin ve Temizlik Yapın

Doğrulanmış artifact’ı registry’nizin desteklediği kopyalama veya replikasyon akışıyla terfi ettirin. Sürümü koruyup hedef registry’deki digest’i doğrulayın; aynı yayın etiketini sessizce yeniden derlemeyin veya üzerine yazmayın. Tüketiciler, gelişigüzel `latest` etiketi yerine açık bir chart sürümü istemelidir. Registry retention ve etiket değişmezliği ayarlarını geri alma ve denetim gereksinimlerinize göre belirleyin.

Bu rehber Kubernetes kaynağı oluşturmadığından küme temizliği gerekmez. Alıştırma için oluşturduğunuz yerel dosyalara artık ihtiyacınız yoksa yalnızca bunları kaldırıp paylaşımlı ortamda Helm registry oturumunu kapatın:

```bash
rm -f ./dist/web-api-0.1.0.tgz ./downloaded/web-api-0.1.0.tgz \
  ./downloaded/rendered.yaml ./rendered.yaml
helm registry logout "$HELM_REGISTRY_HOST"
```

Yerel arşivi silmek chart’ı registry’den kaldırmaz. Registry’de silme veya retention işlemlerini yalnızca yayın politikanıza uygun şekilde yapın.

---

## 🏁 Sonuç

Chart’ın `Chart.yaml` sürümü paket dosya adını ve OCI etiketini, registry digest’i ise yayımlanan manifesti tanımlar. Paketlemeden önce chart’ı doğrulayıp render edin, standart girdiyle kimlik doğrulayın, namespace yoluna push edin ve tüketicilerin alacağı içeriği doğrulamak için belirli bir sürümü yeniden çekin. Üretim öncesinde registry etiket ve retention politikalarını zorunlu kılın, aynı kontrolleri CI’a ekleyin.
