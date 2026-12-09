---
title: 'Kubernetes’te Ölçekleme ve Kesintisiz Yayın: HPA ve PodDisruptionBudget'
publishedDate: '2026-07-09'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-24'
summary: 'CPU istekleri tanımlı bir Deployment, autoscaling/v2 HPA ve policy/v1 PDB kurun; ölçeklemeyi, rolling update davranışını ve gönüllü tahliye sınırlarını doğrulayın.'
thumbnail: '/images/kubernetes-hpa-poddisruptionbudget-thumbnail.webp'
readingTime: '8 dk okuma'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: kubernetes-autoscaling
    name: Kubernetes Otomatik Ölçekleme
    color: green
---

CPU tabanlı otomatik ölçekleme ile kesinti koruması farklı sorunları çözer. Bu öğreticide küçük bir HTTP iş yükü dağıtacak, ölçülen CPU kullanımına göre çoğaltacak ve gönüllü pod tahliyelerine bir bütçe koyarak her denetimin nerede geçerli olduğunu göreceksiniz.

## 🌟 Neler Kuracaksınız

Deployment iki pod ile başlar ve HorizontalPodAutoscaler (HPA) için kullanım oranı tabanı sağlayan CPU isteklerini tanımlar. `autoscaling/v2` kullanan HPA, Deployment'ı iki ile sekiz replika arasında ölçekleyebilir; `policy/v1` PodDisruptionBudget (PDB) ise zaten kullanılamayan pod sayısını dikkate alarak gönüllü tahliyeleri sınırlar. Bu ayarlar birbirini tamamlar ancak hiçbiri kapasite ayırmaz veya uygulamayı kesintilere karşı bağışık hâle getirmez.

## 📋 Gereksinimler

- Geçerli `kubectl` bağlamı olan ve geçerli namespace içinde Deployment, Service, HPA, PDB ve pod oluşturabilen bir Kubernetes kümesi.
- İş yükünün ölçeklenmesi için yeterli CPU ve bellek kapasitesi; rolling update sırasında geçici bir ek pod için de yer.
- Gerçek eviction davranışını denemek için geçici, çok node'lu bir küme ve güvenle drain edebileceğiniz bir node. Aşağıdaki kuru çalıştırma node'u boşaltmayı gerektirmez.
- İsteğe bağlı drain kontrolleri için node'ları ve pod'larını inceleme, node'u cordon ve drain etme izni.
- `metrics.k8s.io` API'sini sağlayan çalışan bir Kaynak Metrikleri API'si. Bunu genellikle Metrics Server sağlar. HPA, metrikler olmadan CPU kullanım oranını hesaplayamaz. API'nin ve işlevinin ayrıntıları için [kaynak metrikleri hattı belgesine](https://kubernetes.io/docs/tasks/debug/debug-cluster/resource-metrics-pipeline/) bakın. Kurulum ve yapılandırma küme sağlayıcısına bağlıdır.
- `kubectl` komutlarını çalıştırabileceğiniz bir terminal. Manifestleri uygulamadan önce bağlamı doğrulayın:

```bash
kubectl config current-context
kubectl get nodes
```

Bağlam hedeflediğiniz kümeyi göstermeli ve düğümler `Ready` olmalıdır. Örneklerde Kubernetes belgelerindeki `registry.k8s.io/hpa-example` imajı kullanılır; örnek iş yükü için [HPA öğreticisine](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale-walkthrough/) bakın.

## 🛠️ Adım 1: CPU İstekleri Tanımlı Bir İş Yükü Dağıtın

Bir Deployment ve küme içi Service oluşturun. Readiness probe, HTTP uç noktası yanıt vermeden yeni pod'a trafik gönderilmesini önler. Rolling update ayarları, hizmet veren bir replikayı bilerek kapatmak yerine geçici olarak ek bir pod kapasitesi gerektirir.

```bash
kubectl apply -f - <<'EOF'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: hpa-demo
spec:
  replicas: 2
  selector:
    matchLabels:
      app: hpa-demo
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  template:
    metadata:
      labels:
        app: hpa-demo
    spec:
      containers:
        - name: web
          image: registry.k8s.io/hpa-example
          ports:
            - name: http
              containerPort: 80
          resources:
            requests:
              cpu: 200m
              memory: 64Mi
            limits:
              cpu: 500m
              memory: 128Mi
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 3
---
apiVersion: v1
kind: Service
metadata:
  name: hpa-demo
spec:
  selector:
    app: hpa-demo
  ports:
    - name: http
      port: 80
      targetPort: http
EOF

kubectl rollout status deployment/hpa-demo --timeout=120s
kubectl get pods -l app=hpa-demo
```

Beklenen sonuç: rollout tamamlanır ve iki pod `Ready` olur. HPA'nın CPU kullanım oranı CPU isteğine göre ölçülür; limit veya düğüm kapasitesine göre değil. Pod metriğine CPU kullanımı katılan her container için gerçekçi bir istek belirleyin. CPU isteği olmayan container'larda kullanım oranı güvenilir biçimde hesaplanamaz.

Örnekteki `200m` değeri gösterim içindir; ölçüm sonucu veya genel bir öneri değildir. Kendi servisinizin isteğini temsili yük testleri ya da geçmiş izleme verileriyle belirleyin; `kubectl top` tek bir ana ait ölçümdür ve normal yoğunluk zirvelerini tek başına göstermez. İstek değerini değiştirdikten sonra ilerleyen HPA adımında CPU metriğinin sayısal hedef ürettiğini doğrulayın.

## 🧪 Adım 2: Kaynak Metrikleri API'sini Doğrulayın

HPA'yı oluşturmadan önce metrikleri kontrol edin. Kaynak Metrikleri API'sini yaygın olarak Metrics Server sağlar; ancak bazı kümelerde sağlayıcıya özgü bir çözüm vardır. Ağ erişimi veya kubelet sertifikaları konusunda varsayımlarla genel bir Metrics Server manifesti uygulamak yerine küme sağlayıcınızın kurulum talimatlarını izleyin.

```bash
kubectl get apiservice v1beta1.metrics.k8s.io
kubectl top nodes
kubectl top pods -l app=hpa-demo
```

Beklenen sonuç: APIService kullanılabilir durumdadır ve `kubectl top` yakın zamana ait CPU ile bellek ölçümlerini gösterir. APIService yoksa veya `kubectl top` Metrics API'nin kullanılamadığını bildiriyorsa önce bu ön koşulu giderin. API pod metriklerini döndürene kadar HPA durumu `<unknown>` kalabilir.

## 🛠️ Adım 3: HPA'yı Yapılandırın

Aşağıdaki hedef, her pod'un istediği CPU'nun yüzde 60'ıdır. `200m` istek için bu, pod başına ortalama yaklaşık `120m` CPU'ya karşılık gelir. Denetleyici ölçülen kullanım ile hedefi düzenli olarak karşılaştırır ve Deployment replika sayısını sınırlar içinde ayarlar; CPU isteğinin kendisini değiştirmez.

```bash
kubectl apply -f - <<'EOF'
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: hpa-demo
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: hpa-demo
  minReplicas: 2
  maxReplicas: 8
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 60
EOF

kubectl get hpa hpa-demo
kubectl describe hpa hpa-demo
```

Beklenen sonuç: hedef `60%`, replika aralığı 2–8 olarak görünür ve metrikler geldikten sonra CPU değeri belirir. Başlangıçta replika sayısı iki kalabilir. HPA ölçeği yönetmeye başladıktan sonra sürekli kullanılan deklaratif kaynaktan sabit `spec.replicas` değerini çıkarın veya alan sahipliğini bilinçli yönetin; iki replikayı sabitleyen manifesti yeniden uygulamak HPA'nın ölçeğini sıfırlayabilir. HPA yönetirken Deployment'ı elle ölçeklemeyin. Metrik davranışı ve ölçekleme ayrıntıları için resmi [Horizontal Pod Autoscaling belgesine](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/) bakın.

## ▶️ Adım 4: Yük Oluşturup Ölçeklemeyi Gözlemleyin

Örnek uç nokta istekleri yanıtlarken CPU kullanır. Aynı namespace içindeki bir pod'dan istek döngüsü başlatın, ardından HPA'yı ve seçtiği podları izleyin. HPA kararları belirli aralıklarla alındığından denetleyicinin birkaç ölçüm toplaması için yükü çalışır durumda tutun.

```bash
kubectl run load-generator \
  --image=busybox:1.36 \
  --restart=Never \
  -- /bin/sh -c 'while true; do wget -q -O- http://hpa-demo >/dev/null; done'

kubectl top pods -l app=hpa-demo
kubectl get hpa hpa-demo --watch
```

Beklenen sonuç: hedefin üzerindeki sürekli CPU kullanımı, istenen ve çalışan replika sayılarını ikinin üzerine çıkarır; sayı sekizi aşmaz. Kesin sayı ve zamanlama kümeye, iş yüküne, metriklere ve HPA denetim döngüsü ayarlarına bağlıdır. İzlemeyi Ctrl-C ile durdurun; bu işlem yük üreticiyi durdurmaz. Sayı ikide kalırsa `kubectl describe hpa hpa-demo`, `kubectl top pods`, pod'ların hazır olma durumları ve eksik metrik ya da zamanlama kısıtları için HPA olaylarını inceleyin.

## 🛠️ Adım 5: PodDisruptionBudget Ekleyin

Bu PDB yalnızca örnek Deployment'ın podlarını seçer. `maxUnavailable: 1`, bütçe aşılmadığında gönüllü tahliyeye izin verir; hangi nedenle olursa olsun zaten kullanılamayan pod'lar kalan hakkı azaltır. İki replikalık alt sınırda kabul edilen tahliye sırasında bir sağlıklı pod kalabilir; bu, isteklerin her zaman başarılı olacağı anlamına gelmez.

```bash
kubectl apply -f - <<'EOF'
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: hpa-demo-pdb
spec:
  maxUnavailable: 1
  selector:
    matchLabels:
      app: hpa-demo
EOF

kubectl get pdb hpa-demo-pdb
kubectl describe pdb hpa-demo-pdb
```

Beklenen sonuç: `currentHealthy` Ready podları yansıtır; `desiredHealthy`, iş yükünün hedef replika sayısı ve bütçeye göre belirlenir; `disruptionsAllowed` ise en fazla bir olur. Pod'lar hazır değilken veya zaten kesintiye uğramışken bu değer sıfır olabilir. PDB; normal düğüm boşaltma gibi Eviction API'sini kullanan gönüllü işlemlerde uygulanır. İstem dışı kayıpları önlemez ve pod'u doğrudan silmek tahliye denetimlerini atlayabilir. Ayrıntılar için [Pod kesintileri](https://kubernetes.io/docs/concepts/workloads/pods/disruptions/) ve [PDB yapılandırma](https://kubernetes.io/docs/tasks/run-application/configure-pdb/) belgelerine bakın.

## 🧪 Adım 6: Rollout ve Tahliye Denetimlerini Yapın

Deployment'ı yeniden başlatarak rolling update politikasını deneyin, ardından rollout ve bütçe durumlarını inceleyin. Deployment rollout'u PDB tarafından engellenmez; Deployment stratejisindeki `maxSurge` ve `maxUnavailable` değerleriyle yönetilir. Rollout sırasında kullanılamayan podlar PDB durumunu yine etkiler; bu nedenle eşzamanlı bir düğüm boşaltma işlemi için daha az tahliye izni kalabilir.

```bash
kubectl rollout restart deployment/hpa-demo
kubectl rollout status deployment/hpa-demo --timeout=180s
kubectl get deployment hpa-demo
kubectl describe pdb hpa-demo-pdb
```

Beklenen sonuç: kümede ek surge pod'u ve yeni podları zamanlayacak kapasite varsa ve readiness denetimleri başarılı olursa rollout tamamlanır ve istenen replikalar kullanılabilir duruma gelir. Güncelleme sırasında PDB'nin izin verdiği kesinti sayısı kısa süreliğine düşebilir. HPA ölçeklemesi, PDB politikası, readiness ve Deployment rollout ayarları ayrı denetimlerdir; uygulamanın kullanılabilirlik gereksinimleri için hepsini yapılandırın.

Drain kontrolünden önce bir controller tarafından yönetilmeyen yük üretici Pod'u durdurun; seçilen node üzerindeyse drain işlemi aksi hâlde devam etmeyi reddedebilir. Düğümü değiştirmeden veya iş yükü pod'larını silmeden tahliye yolunu incelemek için bir test kümesinde sunucu taraflı kuru çalıştırma yapabilirsiniz:

```bash
kubectl delete pod load-generator --ignore-not-found
NODE=$(kubectl get pod -l app=hpa-demo -o jsonpath='{.items[0].spec.nodeName}')
kubectl drain "$NODE" --ignore-daemonsets --dry-run=server
```

Kuru çalıştırma, drain işleminin neleri deneyeceğini bildirir; ancak gerçek drain'in tamamlanacağını kanıtlamaz. Düğümdeki diğer podlar, eşzamanlı kesintiler ve küme kapasitesi de sonucu etkiler. Gerçek drain sırasında PDB'de kullanılabilir kesinti yoksa tahliye reddedilebilir veya bekleyebilir. Buna karşılık PDB sıfır kesinti garantisi veremez: düğüm ya da bölge arızaları istem dışıdır, kalan pod sağlıksız veya aşırı yüklü olabilir ve yedek podları zamanlayacak yer bulunmayabilir. API'nin politika alanları ve durumuyla ilgili ayrıntılar için [`policy/v1` PDB başvurusuna](https://kubernetes.io/docs/reference/kubernetes-api/policy/pod-disruption-budget-v1/) bakın.

:::warning
Gerçek eviction testini yalnızca geçici bir kümede, node üzerindeki diğer iş yüklerinin etkilenmesi güvenliyse yapın. Önce node'daki tüm podları inceleyin; `drain` yalnızca bu örneğe değil node üzerindeki uygun tüm iş yüklerine uygulanır. Etkiyi doğruladıktan sonra drain komutunu çalıştırın; işlem PDB nedeniyle durursa bile node'u yeniden zamanlamaya açın:
:::

```bash
kubectl drain "$NODE" --ignore-daemonsets
kubectl uncordon "$NODE"
```

HPA, `disruptionsAllowed` yerine yapılandırılmış metriklere tepki verir; drain engellendi diye yeni replika eklemez. İstem dışı kesintiler PDB tarafından önlenemez, ancak bütçede sayılır ve sonraki tahliyeler için kullanılabilir pod sayısını azaltabilir.

## 🛠️ Adım 7: Örnek Kaynakları Temizleyin

Yük üreticiyi ve PDB'yi iş yükünden önce silin. Bütçeyi önce kaldırmak, örneği temizlerken tahliye politikasının kaynaklara bağlı kalmasını önler.

```bash
kubectl delete pod load-generator --ignore-not-found
kubectl delete hpa hpa-demo --ignore-not-found
kubectl delete pdb hpa-demo-pdb --ignore-not-found
kubectl delete service hpa-demo --ignore-not-found
kubectl delete deployment hpa-demo --ignore-not-found
```

Beklenen sonuç: örnek kaynakların her biri silinir veya bulunamadığı bildirilir. Bu temizlik, kümenin paylaşılan Metrics Server bileşenini kaldırmaz ya da değiştirmez.

---

## 🏁 Sonuç

Deployment'ın CPU istekleri, HPA'nın kullanım oranı kararlarını anlamlı kılar; rollout stratejisi ve PDB ise planlı değişikliklerin farklı türlerini yönetir. Üretime geçmeden önce hedefi ve replika aralığını yük altında sınayın, zamanlama için boş kapasiteyi doğrulayın ve gerçek kullanılabilirlik gereksinimlerinize göre düğüm boşaltma provası yapın.
