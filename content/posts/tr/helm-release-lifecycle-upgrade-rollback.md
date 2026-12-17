---
title: 'Helm Release Yaşam Döngüsünü Yönetme'
publishedDate: '2026-07-17'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-30'
summary: 'Bir Helm release’i kurun, hazır olma kontrolleriyle yükseltin, revision geçmişini inceleyin ve geri almanın sınırlarını bilerek önceki sürüme dönün.'
thumbnail: '/images/helm-release-lifecycle-upgrade-rollback-thumbnail.webp'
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

Helm release’i, bir chart’ın namespace içindeki kurulu örneğidir; kendi yapılandırması ve revision geçmişi vardır. Bu geçmiş, değişiklikleri incelemeyi ve önceki bir chart revision’ını yeniden uygulamayı sağlar. Ancak uygulama dağıtımının bütün etkilerini geri çevirebilen bir işlem değildir. Bu rehberde bir release oluşturacak, yükseltecek, Helm’in kaydettiği değişiklikleri inceleyecek ve geri almayı doğrulayacağız.

## 🌟 Release Revision’ları Nasıl Çalışır?

Helm; release kurulduğunda, yükseltildiğinde veya geri alındığında bir revision kaydeder. Yükseltme yeni bir revision oluşturur; geri alma da seçilen eski release yapılandırmasını uygulayan yeni bir revision ekler. Önceki revision’ları geçmişten silmez.

Yeni bir laboratuvarda tüm komutlar başarılı olduğunda sıra şöyledir:

```mermaid
flowchart LR
  accTitle: Helm release revizyonları
  accDescr: İlk kurulum birinci revizyonu, yükseltme ikinci revizyonu ve birinci revizyona geri alma üçüncü revizyonu oluşturur.
  A["Revision 1: Kurulum"] --> B["Revision 2: Yükseltme"]
  B --> C["Revision 3: Revision 1'e geri alma"]
```

Bir release, adı ve namespace’iyle adreslenir. Bu rehberde `helm-lifecycle-lab` ad alanını ve `web` release adını kullanacağız. Böylece komutlar kubeconfig içindeki geçerli namespace’e bağlı kalmaz. İlk revision numarasının öngörülebilir olması için laboratuvarda yeni bir namespace kullanın.

## 📋 Gereksinimler

- `helm` komutu olarak kullanılabilen Helm 3 veya üzeri.
- Namespace ve iş yükü oluşturma izninizin olduğu bir test Kubernetes kümesine bağlı `kubectl`.
- Namespace içinde Deployment, Service ve chart’ın ihtiyaç duyduğu diğer kaynakları oluşturma izni.
- Kümenin herkese açık `nginx` imajını çekebilmesi için ağ erişimi. Üretimde bu örnek imajı onaylanmış, değişmez bir imaj referansıyla değiştirin.

## 🛠️ Adım 1: Başlangıç Chart’ını Oluşturup Denetleyin

Helm’in başlangıç şablonuyla bir chart oluşturun ve kurulumdan önce lint denetimi çalıştırın:

```bash
helm create lifecycle-demo
helm lint ./lifecycle-demo
```

`helm create`, Deployment, Service, varsayılan değerler ve yardımcı şablonlar içeren bir chart üretir. `helm lint` başarılı bir chart denetimiyle tamamlanmalıdır. Oluşan örnekte bu laboratuvar için gerekenden fazla kaynak vardır; yine de elle Kubernetes manifestleri yazmadan üzerinde çalışabileceğimiz bir chart sağlar. Başlangıç chart’ını uygulamanıza uyarlamadan önce şablonları ve değerleri inceleyin.

## ▶️ Adım 2: İlk Release’i Kurun

`web` mevcut değilse kuran, varsa yükselten `helm upgrade --install` komutunu kullanın. `--create-namespace` gerektiğinde namespace’i oluşturur; `--wait` ise Helm’den Kubernetes kaynaklarının hazır olmasını beklemesini ister:

```bash
helm upgrade --install web ./lifecycle-demo \
  --namespace helm-lifecycle-lab \
  --create-namespace \
  --set image.tag=1.27.5-alpine \
  --wait \
  --timeout 5m
```

Chart kaynakları hazır olduktan sonra komutun başarıyla tamamlanması beklenir. Release’i ve namespace’ini doğrulayın:

```bash
helm status web --namespace helm-lifecycle-lab
kubectl get deployments,pods,services --namespace helm-lifecycle-lab
```

Helm durumunda `deployed` görünmeli; Kubernetes çıktısında istenen replica sayısı hazır olan bir Deployment ve Ready durumunda bir pod bulunmalıdır. `--wait` süresi dolarsa Helm hata bildirir; ancak bu, oluşturulan bütün kaynakların kaldırıldığı anlamına gelmez. Sonraki adıma karar vermeden önce `helm status` ile release’i, `kubectl describe` ile iş yükünü inceleyin. Timeout, Helm’in bekleme süresini sınırlar; iş yükünün başlama süresine uygun bir değer seçin.

[Helm upgrade başvuru belgesi](https://helm.sh/docs/helm/helm_upgrade/) `--install`, `--create-namespace`, `--wait` ve `--timeout` seçeneklerini açıklar. Otomasyonda namespace’i açıkça belirtin ve komut satırına geçirilen değerleri gözden geçirin.

## 🛠️ Adım 3: Yeni Bir Revision Oluşturacak Değişikliği Uygulayın

Replica sayısını değiştirerek görünür bir release güncellemesi oluşturun. Aynı chart ve imaj yapılandırmasını kullanıp `--set replicaCount=2` ekleyin:

```bash
helm upgrade --install web ./lifecycle-demo \
  --namespace helm-lifecycle-lab \
  --set image.tag=1.27.5-alpine \
  --set replicaCount=2 \
  --wait \
  --timeout 5m
```

Helm’in başarılı bir yükseltme bildirmesi beklenir. Geçerli release’i ve Kubernetes’in gördüğü replica sayısını kontrol edin:

```bash
helm status web --namespace helm-lifecycle-lab
kubectl get deployments --namespace helm-lifecycle-lab
```

Deployment artık iki istenen replica göstermeli; rollout tamamlandığında ikisi de kullanılabilir olmalıdır. `helm upgrade --install` dağıtım komutlarının tekrar kullanılmasını kolaylaştırır, ancak farkı veya oluşturulan manifestleri incelemenin yerini tutmaz. Yerel oluşturma için `helm template` kullanın; üretim kümesine uygulamadan önce değişiklikleri CI’da veya dağıtım sürecinizde gözden geçirin.

## 🧪 Adım 4: Release Geçmişini İnceleyin

Helm’in bu release için tuttuğu revision’ları listeleyin:

```bash
helm history web --namespace helm-lifecycle-lab
```

Yeni bir laboratuvarda çıktıda ilk kurulum için `1` numaralı revision ve replica güncellemesi için daha sonraki bir revision bulunmalıdır. Durum sütunu hangi revision’ın dağıtımda olduğunu ve hangilerinin yerini yenilerinin aldığını gösterir. Geçmiş hem release adına hem namespace’e bağlıdır; farklı bir namespace’te komut çalıştırırsanız, aynı adlı release başka yerde bulunsa bile “bulunamadı” sonucu alabilirsiniz.

Geçerli release durumunu görmek için `helm status`, geri alma hedefi seçmek için `helm history` kullanın. Uzun süredir çalışan bir ortamda revision numarasını varsaymayın: geçmişi inceleyin ve geri yüklemek istediğiniz yapılandırmayı içeren revision’ı seçin. Resmî [`helm history` başvuru belgesine](https://helm.sh/docs/helm/helm_history/) bakabilirsiniz.

## 🧪 Adım 5: Geri Alın ve Sonucu Doğrulayın

Bu yeni laboratuvarda `1` numaralı revision ilk kurulumdur. Ona geri dönün, ardından geçmişi ve iş yükünü inceleyin:

```bash
helm rollback web 1 --namespace helm-lifecycle-lab --wait --timeout 5m
helm history web --namespace helm-lifecycle-lab
helm status web --namespace helm-lifecycle-lab
kubectl get deployments --namespace helm-lifecycle-lab
```

Geri alma, kaynaklar hazır olduktan sonra tamamlanmalıdır. Deployment bir istenen replica’ya dönmelidir. Geçmişte açıklaması revision `1`’e geri alındığını belirten yeni bir revision bulunur; Helm, önceki revision’ları silmek yerine geri almayı yeni bir değişiklik olarak kaydeder. Gerçek bir release’te `1` yerine `helm history` çıktısından seçtiğiniz revision’ı yazın. Resmî [`helm rollback` başvuru belgesi](https://helm.sh/docs/helm/helm_rollback/) komutu ve revision parametresini açıklar.

:::warning
Geri alma, önceki Helm release yapılandırmasını release’in yönettiği kaynaklara yeniden uygular. Veritabanı migration’ını geri saramaz, gönderilmiş e-posta veya ödemeyi iptal edemez, release dışındaki altyapı değişikliklerini geri çeviremez ve yeni uygulamanın yazdığı verilerle uyumluluğu garanti edemez. Migration’ları geri alma süresi boyunca uyumlu kalacak şekilde tasarlayın; Helm’in yönetmediği etkiler için uygulama düzeyinde kurtarma planı kullanın.
:::

## ▶️ Adım 6: Yalnızca Laboratuvar Release’ini Kaldırın

İşiniz bitince bu rehberde kullandığınız namespace’teki adı belli release’i kaldırın:

```bash
helm uninstall web --namespace helm-lifecycle-lab
helm list --namespace helm-lifecycle-lab --all
```

Release artık listede görünmemelidir. Bu işlem `web` tarafından yönetilen kaynakları kaldırır, ancak namespace’i silmez. Temizliği bilinen release ile sınırlamak, aynı kümeyi paylaşan ilgisiz iş yüklerinin kaldırılmasını önler. Laboratuvara özel oluşturulmamış bir namespace kullanıyorsanız, kestirme yol olarak namespace’i silmeyin.

---

## 🏁 Sonuç

Namespace ve release adlarını açıkça kullanın, kaynakların hazır olmasını bekleyin ve geri alma hedefini seçmeden önce geçmişi inceleyin. Geri alma yeni bir revision oluşturup chart’ın yönettiği yapılandırmayı geri yükler; uygulama verileri ve harici etkiler için ayrı bir kurtarma planı gerekir. Bu akışı üretimde kullanmadan önce gerçek chart, migration’lar, readiness probe’ları ve dağıtım izinleriyle sınayın.
