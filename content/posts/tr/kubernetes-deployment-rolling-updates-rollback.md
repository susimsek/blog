---
title: 'Kubernetes Deployment Güncellemelerini Yönetme'
publishedDate: '2026-06-25'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-23'
summary: 'Güvenli bir Kubernetes Deployment dağıtımı yapılandırın; maxSurge ve maxUnavailable değerlerini anlayın, sürümleri inceleyin ve sorunlu bir yayını geri alın.'
thumbnail: '/images/kubernetes-deployment-rolling-updates-rollback-thumbnail.webp'
topics:
  - id: kubernetes
    name: Kubernetes
    color: blue
  - id: containerization
    name: Konteynerizasyon
    color: orange
---

Bir Deployment güncellemesi çalışan Pod'ları yerinde değiştirmez; Pod şablonunu günceller. Kubernetes yeni bir ReplicaSet oluşturup eski Pod'ları kademeli olarak yenileriyle değiştirir. Sürecin ne kadar ek kapasite kullanacağını ve kaç Pod'un kullanılamaz olabileceğini rollout ayarları belirler. Bu yazıda küçük bir Deployment kuracak, kontrollü bir güncelleme yapacak ve bilerek bozulan bir sürümü geri alacağız.

## 🌟 Neler Öğreneceksiniz

`maxSurge` ve `maxUnavailable` değerlerini açıkça ayarlayacak, rollout'un tamamlanmasını izleyecek, sürüm geçmişini inceleyecek ve güncellemeyi duraklatıp sürdüreceksiniz. Sağlıklı bir rollout sırasında denetleyici eski Pod'ları değiştirirken üç Pod'u kullanılabilir tutar ve sonlandırılmayan en fazla bir ek Pod oluşturur. Bu politika, node arızalarına veya uygulama hatalarına karşı kullanılabilirlik garantisi değildir.

## 📋 Gereksinimler

- Yapılandırılmış bir `kubectl` bağlamı ve erişebildiğiniz bir Kubernetes kümesi.
- Geçerli namespace içinde Deployment oluşturma ve güncelleme yetkisi.
- Güncelleme sırasında dört Pod çalıştırmaya yetecek kapasite: istenen üç replika ve bir ek Pod.
- Küme node'larının genel NGINX imajını çekebilmesi için `registry-1.docker.io` erişimi.

Herhangi bir kaynak oluşturmadan önce hedefi kontrol edin:

```bash
kubectl config current-context
kubectl get nodes
```

Bağlamın kullanmayı amaçladığınız test kümesini göstermesi, node'ların da `Ready` olması gerekir.

## 🛠️ Adım 1: Güvenli Rollout Sınırlarına Sahip Deployment Tanımlayın

Manifest üç replika ister; denetleyiciye güncelleme sırasında sonlandırılmayan en fazla bir ek Pod oluşturma ve rollout nedeniyle kullanılabilir Pod sayısını üçün altına indirmeme talimatı verir. Readiness probe, HTTP uç noktası başarılı yanıt verene kadar yeni NGINX Pod'unu hazır saymaz; onu seçen bir Service daha sonra trafiği bu Pod'a yönlendirebilir.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: rollout-demo
spec:
  replicas: 3
  revisionHistoryLimit: 5
  progressDeadlineSeconds: 300
  selector:
    matchLabels:
      app: rollout-demo
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  template:
    metadata:
      labels:
        app: rollout-demo
    spec:
      containers:
        - name: web
          image: nginx:1.25.0
          ports:
            - name: http
              containerPort: 80
          readinessProbe:
            httpGet:
              path: /
              port: http
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 3
```

Dosyayı `deployment.yaml` adıyla kaydedin. İstenen replika sayısı üç olduğunda `maxSurge: 1`, güncelleme için sonlandırılmayan bir ek Pod'a izin verir. `maxUnavailable: 0` ise Deployment denetleyicisinin rollout kapsamında kullanılabilir replika sayısını planlı olarak azaltmamasını söyler. Ek Pod'u zamanlayabilmek için kümede boş kapasite gerekir. Bir Service Pod'ları seçiyorsa readiness probe trafiği yönlendirmeye yardımcı olur; uygulamanın her istekte doğru sonuç verdiğini kanıtlamaz.

Silinmekte olan Pod'ların kapanması zaman alabilir. Bu nedenle gözlenen Pod sayısı ve kaynak kullanımı geçici olarak `replicas + maxSurge` değerini aşabilir. Surge sınırı, sonlandırılmakta olan tüm Pod'lar için kesin bir üst sınır değildir; ayrıntı için Deployment belgesindeki [sonlandırılan Pod'lar notuna](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#terminating-pods) bakın.

Bu iki alan yüzde değeri de kabul eder. Kubernetes, yüzde olarak verilen `maxSurge` değerini yukarı, `maxUnavailable` değerini aşağı yuvarlar. Her iki alanın varsayılanı yüzde 25'tir ve ikisi aynı anda sıfır olamaz. Ayrıntılar için resmi [Deployment belgesindeki RollingUpdate bölümüne](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#rolling-update-deployment) bakabilirsiniz.

## ▶️ Adım 2: Kaynağı Uygulayın ve İlk Durumu Doğrulayın

Manifesti uygulayın, denetleyicinin işi tamamlamasını bekleyin ve imajı değiştirmeden önce üç replikayı da kullanılabilir durumda doğrulayın.

```bash
kubectl apply -f deployment.yaml
kubectl rollout status deployment/rollout-demo --timeout=120s
kubectl get deployment rollout-demo
```

Beklenen sonuç: `rollout status` Deployment'ın başarıyla güncellendiğini bildirir ve `READY` sütunu `3/3` gösterir. Bekleme zaman aşımına uğrarsa güncellemeye geçmeyin; önce başlangıç durumunun sağlıklı olması gerekir.

## 🧪 Adım 3: Sürümleri İnceleyin ve Kontrollü Güncelleme Yapın

Rollout geçmişi, Pod şablonundaki değişiklikleri kaydeder. Değişiklikleri gruplama davranışını görmek için imajı değiştirmeden önce Deployment'ı duraklatın. Duraklatılmışken şablonu güncelleyebilirsiniz, ancak denetleyici rollout'u siz devam ettirene kadar ilerletmez.

```bash
kubectl rollout history deployment/rollout-demo
kubectl rollout history deployment/rollout-demo --revision=1

kubectl rollout pause deployment/rollout-demo
kubectl set image deployment/rollout-demo web=nginx:1.26.0
kubectl get deployment rollout-demo -o jsonpath='{.spec.paused}{"\n"}'
kubectl rollout resume deployment/rollout-demo
kubectl rollout status deployment/rollout-demo --timeout=120s
kubectl get deployment rollout-demo
kubectl rollout history deployment/rollout-demo
```

Duraklatma kontrolü `true` yazdırmalıdır. Devam ettikten sonra durum komutu başarıyla tamamlanmalı ve Deployment yeniden `3/3` hazır replika göstermelidir. Geçmişte Pod şablonunda `nginx:1.26.0` kullanan bir revizyon görünür. Revizyon numaraları Kubernetes tarafından verilir; mevcut bir kümede numarayı varsaymak yerine geçmiş çıktısını inceleyin.

`kubectl rollout status` varsayılan olarak en son revizyonu izler. Başka bir güncelleme aynı anda başlayabilecekse doğrulamak istediğiniz revizyona sabitlemek için `--revision=N` kullanın. Resmi [rolling update görevi](https://kubernetes.io/docs/tasks/run-application/update-deployment-rolling/) durum izleme, duraklatma ve sürdürme adımlarını açıklar. İş yükünü Git veya GitOps denetleyicisiyle yönetiyorsanız kaynağınızdaki imajı da güncelleyin; aksi takdirde uzlaştırma, yalnızca `kubectl set image` ile yaptığınız değişikliği geri alabilir.

## 🛠️ Adım 4: Hatalı Sürümü Taklit Edin ve Geri Alın

Bir sonraki imaj etiketi bilerek geçersiz seçilmiştir. `maxUnavailable: 0` sayesinde yeni Pod hazır olamazken mevcut üç hazır Pod'un kalması beklenir. Sınırlandırılmış durum beklemesinin zaman aşımına uğraması bu geri alma alıştırmasının beklenen parçasıdır.

```bash
kubectl set image deployment/rollout-demo web=nginx:0.0.0-does-not-exist
kubectl rollout status deployment/rollout-demo --timeout=60s
```

Beklenen sonuç: ikinci komut tamamlanmış rollout bildirmek yerine zaman aşımıyla çıkar. Geri alınacak son sürümü belirlemek için geçmişi inceleyin ve en son güncellemeyi geri alın:

```bash
kubectl rollout history deployment/rollout-demo
kubectl rollout undo deployment/rollout-demo
kubectl rollout status deployment/rollout-demo --timeout=120s
kubectl get deployment rollout-demo
kubectl get deployment rollout-demo -o jsonpath='{.spec.template.spec.containers[?(@.name=="web")].image}{"\n"}'
```

Beklenen sonuç: geri alma tamamlanır, Deployment `3/3` durumuna döner ve imaj `nginx:1.26.0` olur; hatalı güncellemeden önce etkin olan şablon budur. Geçmişte tutulan belirli bir revizyona dönmek için `kubectl rollout undo deployment/rollout-demo --to-revision=N` komutundaki `N` değerini geçmiş çıktısından alın. Bu seçenek resmi [`kubectl rollout undo` başvuru belgesinde](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/kubectl_rollout_undo/) açıklanır.

Duraklatılmış bir Deployment geri alınmadan önce sürdürülmelidir. Deployment rollback'i önceki Pod şablonunu geri yükler; veritabanı geçişlerini, harici yan etkileri veya yeni uygulamanın yazdığı verileri geri çevirmez. Bu değişiklikler için geriye uyumluluk ya da ayrı bir kurtarma planı gerekir. Ayrıca `revisionHistoryLimit` eski ReplicaSet'lerin kaç tanesinin tutulacağını belirler; bu nedenle daha eski bir sürüm artık geri alınabilir olmayabilir.

İşiniz bittiğinde örnek Deployment'ı test namespace'inden `kubectl delete -f deployment.yaml` ile silin.

---

## 🏁 Sonuç

Açıkça tanımlanan surge ve kullanılabilirlik sınırları, rollout'un kapasite tercihlerini görünür kılar; sürüm geçmişi ve `kubectl rollout undo` ise saklanan bir Pod şablonuna hızlı dönüş sağlar. Üretimde kullanmadan önce örnek imaj etiketlerini incelenmiş değişmez digest'lerle değiştirin, readiness kontrolünün gerçek servis sağlığını ölçtüğünü doğrulayın ve rollback'i şema ya da veri değişiklikleriyle birlikte sınayın.
