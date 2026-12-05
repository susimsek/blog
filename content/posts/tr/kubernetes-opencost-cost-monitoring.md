---
title: 'OpenCost ile Kubernetes Maliyet İzleme: Namespace ve Workload Analizi'
publishedDate: '2026-12-05'
updatedDate: '2026-12-05'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'OpenCost ve Prometheus kurulumu yapın; Kubernetes namespace ve controller maliyetlerini karşılaştırıp boşta kaynak varsayımlarını doğrulayın.'
thumbnail: '/images/kubernetes-opencost-cost-monitoring-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'opencost'
    name: 'OpenCost'
    color: 'red'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'cyan'
---

Kubernetes CPU ve bellek kullanımını gösterir; ancak bu metrikler tek başına hangi namespace’in ya da uygulamanın küme bütçesini tükettiğini açıklamaz. OpenCost, küme kaynak tahsisini ve yapılandırılmış fiyatları namespace ve workload düzeyinde inceleyebileceğiniz maliyet görünümlerine dönüştürür. Bu rehberde OpenCost’u mevcut bir Prometheus örneğine bağlayıp API verisini doğrulayacağız.

## 🌟 Küme Harcamasından Takım Bazlı Tahsise

OpenCost, Kubernetes ve node metriklerini Prometheus üzerinden toplar, fiyatlandırma bilgisini uygular ve maliyeti Kubernetes tahsislerine bağlar. Namespace bazında toplama; takımları veya ortamları karşılaştırmayı, controller ve workload bazında toplama ise değişikliğe neden olan Deployment gibi kaynakları bulmayı kolaylaştırır. API, geçmiş zaman aralıklarını ve birden çok gruplama boyutunu desteklediğinden aynı veriler bir dashboard’a ya da zamanlanmış rapora aktarılabilir. Resmî [OpenCost Helm rehberi](https://opencost.io/docs/installation/helm/) ve [Allocation API başvurusu](https://opencost.io/docs/integrations/api/) kurulum ve sorgu ayrıntılarını açıklar.

Bir allocation sonucunu doğrudan fatura olarak değil, operasyonel tahmin olarak değerlendirin. Sonuç; fiyatlandırma modeline, toplanan metriklere, kaynak isteklerine ve boşta ya da ortak maliyetlerin nasıl ele alındığına bağlıdır. OpenCost sağlayıcı fiyatlarını ve bulut maliyet entegrasyonlarını kullanabilir; ancak faturayla mutabakat için uygun sağlayıcı yapılandırması ve aynı kapsam gerekir. [OpenCost belirtimi](https://opencost.io/docs/specification/) workload, idle ve overhead maliyetlerinin ilişkisini açıklar.

## 📋 Gereksinimler

- Erişilebilir bir Kubernetes kümesi ve ayrı bir namespace içinde kaynak oluşturma yetkisine sahip çalışan bir `kubectl` context’i.
- Aşağıdaki komutların çalıştırılacağı makinede Helm 3, `curl` ve `jq`.
- Kubernetes ve node metriklerini scrape eden, erişilebilir bir Prometheus. Namespace ve Service adlarını bilin; OpenCost Helm chart’ı mevcut bir Prometheus kurulumunu varsayar.
- Ortamınıza uygun küme fiyatlandırma yapılandırması. Yönetilen bulut fiyatları veya faturayla karşılaştırma gerekiyorsa sonuçları showback ya da chargeback verisi saymadan önce sağlayıcıya özgü OpenCost ayarlarını tamamlayın.

## 🛠️ Adım 1: Prometheus’u Bulun ve OpenCost Değerlerini Hazırlayın

Prometheus Service’ini tahmin etmek yerine kümede bulun. Chart release adları çoğu zaman `prometheus` değerinden daha uzun olur; namespace ve tam Service adı gerekir. Prometheus ServiceMonitor tabanlıysa OpenCost chart’ının metrik ServiceMonitor’ının etkin olduğunu ve Prometheus release etiketleriyle seçildiğini de doğrulayın. Resmî chart rehberi, mevcut Prometheus varsayımını ve `opencost.prometheus.internal` ayarlarını açıklar.

Aşağıdaki içeriği `opencost-values.yaml` adıyla kaydedin ve örnek iki değeri kümenizdeki Service bilgileriyle değiştirin. Bu ayar OpenCost cost model’ini Prometheus’a bağlar; Prometheus’u kurmaz veya yeniden yapılandırmaz.

```yaml filename="opencost-values.yaml"
opencost:
  prometheus:
    internal:
      namespaceName: monitoring
      serviceName: prometheus-kube-prometheus-prometheus
```

Kurulumdan önce `kubectl get service -n monitoring prometheus-kube-prometheus-prometheus` komutuyla hedefi doğrulayın. Başarılı sonuç, Kubernetes’in endpoint adını bulabildiğini gösterir; fakat Prometheus’ta OpenCost’un ihtiyaç duyduğu metriklerin bulunduğunu kanıtlamaz. Farklı bir Prometheus dağıtımı kullanıyorsanız gerçek namespace ve Service adını girin, Service portunun Prometheus HTTP endpoint’i olduğunu kontrol edin.

## 🛠️ Adım 2: OpenCost’u Helm ile Kurun

Chart deposunu ekleyin ve OpenCost’u kendi namespace’ine kurun. Buradaki chart adı, `helm repo add` komutuna verdiğimiz takma adla eşleşir. `--upgrade --install`, values dosyasını değiştirdiğinizde komutun yeniden çalıştırılmasını sağlar.

```bash filename="install-opencost.sh"
helm repo add opencost-charts https://opencost.github.io/opencost-helm-chart
helm repo update
helm upgrade --install opencost opencost-charts/opencost \
  --namespace opencost \
  --create-namespace \
  --values opencost-values.yaml
```

Komutun sonunda release durumu deployed olmalıdır. Devam etmeden önce kontrol edin:

```bash filename="verify-opencost.sh"
helm status opencost --namespace opencost
kubectl get deployments,services,pods --namespace opencost
kubectl rollout status deployment/opencost --namespace opencost --timeout=180s
```

Beklenen sonuç, Helm’in `opencost` release’ini deployed göstermesi ve OpenCost deployment’ının kullanılabilir duruma gelmesidir. Bu olmazsa aynı namespace’te `kubectl describe pod` ve pod loglarını inceleyin. Prometheus bağlantı hatası genellikle Service adı, namespace veya ağ politikasına işaret eder; metrik yokluğu belirtisi ise Prometheus target’larını ve scrape yapılandırmasını kontrol etmeyi gerektirir.

## 🧪 Adım 3: Arayüzü Açın ve API’yi Denetleyin

OpenCost Service portlarını makinenize yönlendirin. Komutu bir terminalde çalışır durumda bırakıp arayüzü `http://localhost:9090` adresinden açın. API yerel makinede `9003` portunu kullanır; OpenCost’un [kurulum rehberi](https://opencost.io/docs/installation/install/) bu erişim portlarını belgeliyor.

```bash filename="port-forward-opencost.sh"
kubectl port-forward --namespace opencost service/opencost 9003 9090
```

İkinci bir terminalde önce kısa zaman aralığı sorgulayın. Başarılı yanıt, geçerli JSON içinde başarılı bir durum kodu ve allocation veri kümesi içermelidir. Kısa aralık bağlantıyı doğrulamaya yarar; ancak her workload’u göstermeye veya kısa süreli etkinliği dengelemeye yetmeyebilir.

```bash filename="check-opencost-api.sh"
curl -fsS -G 'http://localhost:9003/allocation' \
  --data-urlencode 'window=60m' \
  --data-urlencode 'aggregate=namespace' \
  --data-urlencode 'resolution=1m' \
  | jq '{code, allocationGroups: (.data[0] | keys)}'
```

Metrikler ve fiyatlandırma varsa `code` değeri `200`, `allocationGroups` ise namespace anahtarlarını içermelidir. Boş veya tamamen sıfır sonuç API’nin bozuk olduğunu kanıtlamaz: Prometheus’un node ve Kubernetes metriklerini scrape edip etmediğini, seçilen zaman aralığında workload çalışıp çalışmadığını ve fiyatların yapılandırıldığını kontrol edin. OpenCost’un [API örnekleri](https://opencost.io/docs/integrations/api-examples/) aynı `window`, `aggregate` ve `resolution` parametrelerini kullanıyor.

## 🛠️ Adım 4: Namespace Maliyetlerini Karşılaştırın

Takım veya ortam bazlı showback için yedi gün gibi daha uzun bir zaman aralığı seçip namespace düzeyinde gruplama yapın. Bu ilk görünümde idle allocation’ı da ekleyin; böylece küme maliyetinin etkin workload’lara henüz dağıtılmamış kısmını görebilirsiniz. `includeIdle=true` idle allocation’ı ayrı döndürür, namespace’lere paylaştırmaz.

```bash filename="namespace-costs.sh"
curl -fsS -G 'http://localhost:9003/allocation' \
  --data-urlencode 'window=7d' \
  --data-urlencode 'aggregate=namespace' \
  --data-urlencode 'resolution=1m' \
  --data-urlencode 'includeIdle=true' \
  | jq '.data[0]'
```

Sonuçları yalnızca sıralama olarak değil, karşılaştırma olarak okuyun. Daha yüksek allocation; daha fazla replica, daha büyük CPU veya bellek isteği, persistent volume maliyeti ya da daha yüksek idle kaynak payından kaynaklanabilir. Namespace’leri aynı zaman aralığında karşılaştırın; API yanıtında varsa `totalCost` yanında CPU ve bellek maliyet alanlarına da bakın. Idle maliyetleri etkin workload’lara dağıtmak isterseniz bunun yerine `shareIdle=true` sorgulayın; OpenCost bu maliyetleri orantılı dağıtır. Idle zaten paylaştırılmışsa ayrıca dönen idle allocation’ı toplamın üzerine eklemeyin; aynı maliyeti iki kez saymış olursunuz. API başvurusu iki seçeneği ve varsayılanlarını açıklar.

## 🛠️ Adım 5: Controller ve Workload Düzeyine İnin

Bir namespace öne çıktığında namespace, controller türü ve controller bazında gruplama yapın. Bu yöntem, sahip olunan pod’ları Deployment veya StatefulSet gibi controller’ların altında toplar ve allocation değişimini dağıtılabilir bir Kubernetes kaynağıyla ilişkilendirmeyi kolaylaştırır. Resmî API virgülle ayrılmış gruplama alanlarını destekler; [örneklerde](https://opencost.io/docs/integrations/api-examples/) namespace sorguları ve geçmiş zaman aralıkları gösterilir.

```bash filename="workload-costs.sh"
curl -fsS -G 'http://localhost:9003/allocation' \
  --data-urlencode 'window=7d' \
  --data-urlencode 'aggregate=namespace,controllerKind,controller' \
  --data-urlencode 'resolution=1m' \
  --data-urlencode 'includeIdle=true' \
  | jq '.data[0]'
```

Sonuçta namespace ve controller’ı ayırt eden allocation anahtarları görmelisiniz. Bağımsız bir pod controller altında görünmüyorsa `aggregate=namespace,pod` ile sorguyu tekrarlayıp pod düzeyindeki dağılıma bakın. Değişiklik yapmadan önce workload maliyetini replica sayısı ve kaynak istekleriyle karşılaştırın. CPU kullanımı düşük olsa bile daha yüksek kaynak isteği allocation’ı etkileyebilir; `totalCost` alanını doğrudan kullanım metriği gibi yorumlamayın, kullanım ve allocation alanlarını birlikte değerlendirin.

Ani artışı araştırırken tarih aralığını ve çözünürlüğü tutarlı tutun, ardından bitişik dönemleri `step=1d` ile karşılaştırın. Daha küçük Prometheus çözünürlüğü kısa süreli workload’larda doğruluğu artırabilir, ancak sorgu yükünü de yükseltir; API başvurusu bu doğruluk ve performans ödünleşimini not eder. İnce çözünürlükte uzun aralıklar maliyetli olabilir. Önce uygun ölçekte bir aralık seçin, yalnızca belirli bir değişikliği incelerken daraltın.

## 🧪 Adım 6: Paylaşmadan Önce Rakamları Doğrulayın

Raporu dışa aktarmadan önce üç noktayı kontrol edin. İlk olarak allocation gruplarının ve zaman aralığının istediğiniz değerler olduğundan emin olun; kısa süre çalışmış bir pod, kaba çözünürlükteki haftalık görünümde yer almayabilir. İkinci olarak idle ve ortak maliyetlerin ayrı mı yoksa dağıtılmış mı olduğunu doğrulayın ve bu tercihi showback raporunda belirtin. Üçüncü olarak küme toplamlarını yapılandırılmış fiyat kaynağı ve kaynağın kapsadığı kapsamla karşılaştırın. OpenCost’un Kubernetes allocation görünümü ile bulut sağlayıcısı faturası kendiliğinden aynı değildir: indirimler, vergiler, destek ve tahsis edilmemiş bulut hizmetleri allocation sorgusunun dışında kalabilir.

API HTTP hatası döndürürse port-forward’ın hâlâ çalıştığını doğrulayın ve OpenCost loglarını inceleyin. Endpoint başarılı yanıt veriyor ama değerler sıfır kalıyorsa Prometheus target’larını, OpenCost Prometheus ayarlarını, node fiyatlarını ve workload’ların sorgu zaman aralığında mevcut olup olmadığını denetleyin. Her seferinde tek değişiklik yapıp aynı sorguyu yeniden çalıştırın; başka bir operatörün karşılaştırmayı tekrarlayabilmesi için parametreleri sonuçla birlikte saklayın.

---

## 🏁 Sonuç

Prometheus bağlantısı kurulduğunda OpenCost, namespace toplamlarından controller düzeyindeki allocation’lara kadar tekrarlanabilir bir inceleme sunar; idle maliyet tercihini açıkça belirtmek karşılaştırmaları anlaşılır kılar. Bu rakamları production chargeback için kullanmadan önce chart sürümünü sabitleyip gözden geçirin, sağlayıcı fiyatlarını bilinen bir fatura dönemiyle doğrulayın ve ortak/idle maliyetlerin nasıl dağıtıldığını belgeleyin.
