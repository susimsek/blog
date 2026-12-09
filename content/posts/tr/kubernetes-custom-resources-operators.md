---
title: 'Kubernetes CRD ve Operator’ları: Custom Resource’tan Controller’a'
publishedDate: '2026-07-22'
updatedDate: '2026-11-26'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'CRD ile şeması doğrulanan bir Kubernetes API’si tanımlayın, custom resource oluşturun ve controller’ın neyi reconcile etmesi gerektiğini görün.'
thumbnail: '/images/kubernetes-custom-resources-operators-thumbnail.webp'
readingTime: '7 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
---

CustomResourceDefinition (CRD), Kubernetes API’sini platformunuza uygun bir kaynak türüyle genişletmenizi sağlar. API server’a bir şema ve nesneleri saklayacağı bir alan verir; ancak bu nesnelerin iş yapmasını sağlamaz. Bu rehberde küçük bir `CacheCluster` API’si tanımlayıp bir kaynak oluşturacak, API katmanı ile operator’ın ihtiyaç duyduğu controller arasındaki farkı netleştireceğiz.

## 🌟 Neler Öğreneceksiniz?

Namespace kapsamındaki bir `CacheCluster` türünü kaydedecek, `spec` alanını OpenAPI şemasıyla sınırlandıracak ve geçersiz bir değerin reddedildiğini doğrulayacaksınız. Ardından custom resource ile reconciliation arasındaki sınırı göreceksiniz: API server istenen durumu saklar; kümenin bu duruma gelmesi için bir controller’ın kaynağı izlemesi ve gerekli değişiklikleri yapması gerekir. Kubernetes belgelerinde CRD’ler, iş yükü uygulaması değil API’yi genişletme mekanizması olarak tanımlanır ([custom resource kavramları](https://kubernetes.io/docs/concepts/extend-kubernetes/api-extension/custom-resources/)).

## 📋 Gereksinimler

- İzole bir Kubernetes kümesi ve namespace ile küme kapsamlı CustomResourceDefinition oluşturma yetkisi olan bir `kubectl` context’i.
- Küme sürümüyle uyumlu bir `kubectl` ve Bash uyumlu terminal.
- `cacheclusters.platform.example.com` adlı mevcut bir CRD bulunmamalı. CRD küme kapsamındadır; başka bir uygulamaya ait tanımı değiştirmeyin.

Bu laboratuvar, küme genelinde bir API türü ve bir namespace ekler. Operator kurmaz ve cache iş yükü oluşturmaz. Test kümesi kullanın ve yalnızca laboratuvar için oluşturduğunuz kaynakları kaldırın.

## 🛠️ Adım 1: Kümeyi Kontrol Edin ve Kullanılmayan CRD Adını Doğrulayın

Küme kapsamlı kaynak oluşturmadan önce hedefi kontrol edin. CRD zaten varsa durun; mevcut tanımı değiştirmek yerine her iki manifestte de farklı bir API grubu ve ona karşılık gelen adlar kullanın.

```bash
kubectl config current-context
kubectl get nodes
kubectl get crd cacheclusters.platform.example.com
```

Son komut `NotFound` döndürmelidir. Mevcut bir CRD listelenirse bu adla devam etmeyin. Örneğe özel bir namespace oluşturun:

```bash
kubectl create namespace crd-operator-lab
```

Beklenen sonuç `namespace/crd-operator-lab created` mesajıdır. Namespace önceden varsa içeriğini inceleyin veya örnek manifesti güncelleyerek farklı bir namespace seçin.

## 🛠️ Adım 2: Custom API’yi ve Doğrulama Kurallarını Tanımlayın

Aşağıdaki içeriği `cachecluster-crd.yaml` adıyla kaydedin. API grubu ile çoğul kaynak adı birleşerek `cacheclusters.platform.example.com` CRD adını oluşturur. Yapısal şema `spec` alanını nesne olarak tanımlar, iki alanı da zorunlu kılar, `engine` değerini iki seçenekle ve `replicas` değerini 1–5 aralığıyla sınırlar. `apiextensions.k8s.io/v1` için yapısal bir OpenAPI şeması gerekir; API server oluşturma ve güncelleme sırasında custom resource’ları bu şemayla doğrular ([CRD şema başvurusu](https://kubernetes.io/docs/tasks/extend-kubernetes/custom-resources/custom-resource-definitions/)).

```yaml filename="cachecluster-crd.yaml"
apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata:
  name: cacheclusters.platform.example.com
spec:
  group: platform.example.com
  scope: Namespaced
  names:
    plural: cacheclusters
    singular: cachecluster
    kind: CacheCluster
    shortNames:
      - cc
  versions:
    - name: v1
      served: true
      storage: true
      schema:
        openAPIV3Schema:
          type: object
          required:
            - spec
          properties:
            spec:
              type: object
              required:
                - engine
                - replicas
              properties:
                engine:
                  type: string
                  enum:
                    - redis
                    - valkey
                replicas:
                  type: integer
                  minimum: 1
                  maximum: 5
```

Tanımı uygulayın ve API server’ın kaynağı yayımlamasını bekleyin:

```bash
kubectl apply -f cachecluster-crd.yaml
kubectl wait --for=condition=Established --timeout=60s \
  crd/cacheclusters.platform.example.com
kubectl api-resources --api-group=platform.example.com
```

Bekleme komutu `condition met` ile bitmelidir. API keşfi, `cacheclusters` kaynağını `CacheCluster` türü, namespaced kapsamı ve `v1` API sürümüyle göstermelidir. Bu, API türünün kaydedildiğini doğrular; bir controller’ın çalıştığını göstermez.

## 🧪 Adım 3: Custom Resource Oluşturun ve İnceleyin

Bu örneği `cachecluster.yaml` adıyla kaydedin. `apiVersion` ve `kind`, CRD’de tanımlanan API grubu, sürüm ve türle eşleşir; kaynak, laboratuvar namespace’inde üç Valkey replika isteği belirtir.

```yaml filename="cachecluster.yaml"
apiVersion: platform.example.com/v1
kind: CacheCluster
metadata:
  name: session-cache
  namespace: crd-operator-lab
spec:
  engine: valkey
  replicas: 3
```

Kaynağı uygulayıp saklanan nesneyi inceleyin:

```bash
kubectl apply -f cachecluster.yaml
kubectl get cacheclusters -n crd-operator-lab
kubectl get cachecluster session-cache -n crd-operator-lab -o yaml
```

Kubernetes kaynağın oluşturulduğunu bildirmeli ve listede `session-cache` görünmelidir. Dönen nesnenin `spec` alanında `engine: valkey` ve `replicas: 3` değerleri bulunur. API server istenen durumu saklar; buradan bir StatefulSet veya Pod oluşturulması gerektiği sonucunu çıkarmaz.

Şimdi sunucu tarafında dry-run kullanarak şemanın dışındaki bir değeri gönderin. Bu komutun doğrulama hatasıyla başarısız olması beklenir; sıfırdan farklı çıkış kodunu laboratuvar kurulum hatası olarak değerlendirmeyin:

```bash
kubectl apply --dry-run=server -f - <<'EOF'
apiVersion: platform.example.com/v1
kind: CacheCluster
metadata:
  name: invalid-cache
  namespace: crd-operator-lab
spec:
  engine: valkey
  replicas: 0
EOF
```

API server, `replicas: 0` değeri şemadaki en düşük değer olan `1`’in altında olduğu için isteği reddetmelidir. Bu bir dry-run olduğundan `invalid-cache` nesnesi saklanmaz. Şema, alanların biçimini ve kısıtlarını doğrular; Valkey’in çalışabildiğini veya istenen kapasitenin kümede bulunduğunu kanıtlamaz.

## 🛠️ Adım 4: Controller Reconciliation Döngüsünü İzleyin

Controller, küme durumunu gözlemleyen ve gerçek durumu istenen duruma yaklaştırmak için değişiklik yapan bir kontrol döngüsüdür ([controller kavramları](https://kubernetes.io/docs/concepts/architecture/controller/)). Bu örnekte bir operator, `CacheCluster` nesnelerini izleyip `spec.engine` ve `spec.replicas` değerlerine uyan bir StatefulSet ve Service oluşturabilir veya güncelleyebilir.

Bir reconcile döngüsü genellikle şu sırayı izler:

1. Watch olayları ilgili nesnenin anahtarını kuyruğa ekler; controller, olay içeriğini kesin kabul etmek yerine API’den en güncel `CacheCluster` nesnesini okur.
2. İstenen değerleri yönettiği kaynaklarla karşılaştırır ve yalnızca gerekli olanları oluşturur veya günceller.
3. Gözlemlediği ilerlemeyi ya da hatayı `status` alanında bildirir; çoğu tasarımda koşullara ve işlenen `metadata.generation` değerine yer verir.
4. İlgili değişikliklerden veya geçici hatalardan sonra yeniden dener; durum eşitlenene ya da müdahale gerektiren bir koşulu bildirene kadar çalışır.

Reconciliation idempotent olmalıdır: aynı istenen durumla tekrar çalıştırıldığında aynı sonuca ulaşmalı; yinelenen Service’ler oluşturmamalı veya değişmeyen kaynakları durmadan güncellememelidir. Gerçek CRD’lerde controller’ın `status` alanını kullanıcıların yönettiği `spec` alanından ayrı güncelleyebilmesi için çoğunlukla `status` alt kaynağı etkinleştirilir; durum alanları da şemada tanımlanır. Bu eğitim controller uygulamasını ve status şemasını bilerek kapsam dışı bırakır.

Operator, controller yaklaşımını yükseltmeleri hazırlama veya temizliği koordine etme gibi ürüne özgü davranışlarla genişletir. Tek başına CRD bir operator değildir. Bu laboratuvarda `CacheCluster` nesnesini izleyen bir controller yoktur; bu yüzden namespace içinde custom resource bulunur ama cache Deployment’ı veya StatefulSet’i oluşmaz:

```bash
kubectl get deployments,statefulsets,pods -n crd-operator-lab
```

Yeni oluşturulan bu namespace için Kubernetes eşleşen kaynak olmadığını bildirmelidir. Bu beklenen sonuçtur, CRD arızası değildir. Custom API’nin bu kaynakları oluşturabilmesi için uygun RBAC izinleriyle bir controller kurulmalıdır.

## 🛠️ Adım 5: Production Öncesi Status ve Finalizer’ları Anlayın

`spec`, kullanıcının istediği durumu; `status` ise controller’ın gözlemleyip gerçekleştirdiği durumu anlatır. Bir controller yalnızca nesneyi kabul etti diye hazır olduğunu bildirmemelidir. Anlamlı koşullar döndürmeli, hangi generation’ı işlediğini belirtmeli ve bağımlılıklar kullanılamadığında sorunu açıklayan nedenleri korumalıdır.

Finalizer’lar silme tamamlanmadan önce yapılması gereken temizliği yönetir. Finalizer içeren bir nesne silindiğinde Kubernetes `metadata.deletionTimestamp` alanını ayarlar ve controller temizliği tamamlayıp kendi finalizer’ını kaldırana kadar nesneyi tutar ([finalizer davranışı](https://kubernetes.io/docs/tasks/extend-kubernetes/custom-resources/custom-resource-definitions/#finalizers)). Örneğin bir operator, `CacheCluster` nesnesinin silinmesine izin vermeden önce oluşturduğu harici cache’i kaldırabilir. Finalizer temizliği zaman aşımına dayanıklı, yeniden denenebilir ve hataları görünür olmalıdır; sorumlu controller finalizer’ı kaldırmazsa nesne `Terminating` durumunda kalabilir.

CRD’yi kullanıma açmadan önce sürüm geçişlerini, gerektiğinde dönüşüm ve storage migration’ı, RBAC’i, resource quota’ları, status koşullarını ve silme davranışını tasarlayın. Eksik veya aşırı gevşek bir şema ileride yükseltmeleri zorlaştırabilir. Bir CRD’yi silmek API türünü ve onun üzerinden saklanan custom resource’ları kaldırır; paylaşılan bir CRD’yi gelişigüzel temizlik adımı olarak silmeyin.

## 🛠️ Adım 6: Laboratuvar Kaynaklarını Temizleyin

:::warning
Önce örnek nesneyi ve namespace’i silin. Ardından CRD’yi yalnızca bu laboratuvar oluşturduysa ve başka hiçbir namespace veya uygulama kullanmıyorsa kaldırın:
:::

```bash
kubectl delete -f cachecluster.yaml
kubectl delete namespace crd-operator-lab
kubectl delete -f cachecluster-crd.yaml
```

Komutlar sırasıyla `CacheCluster`, namespace ve CRD’nin silindiğini bildirmelidir. CRD’nin kaldırılması custom API türünü ve onun üzerinden saklanan tüm `CacheCluster` nesnelerini de siler; paylaşılan bir kümede son komuttan önce sahipliği doğrulayın.

---

## 🏁 Sonuç

CRD doğrulanan bir API türünü kaydeder, custom resource bu türde bir isteği saklar, controller ise isteği gerçek küme durumuna dönüştürür. Production’a giden sonraki adım; iş yükleri için bu API’ye güvenmeden önce en az yetkili RBAC, açık status koşulları, idempotent güncellemeler ve yeniden denenebilir finalizer temizliği olan bir controller geliştirip test etmektir.
