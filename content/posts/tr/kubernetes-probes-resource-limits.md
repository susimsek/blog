---
title: 'Uygulamayı Üretime Hazırlamak: Health Check ve Kaynak Limitleri'
publishedDate: '2026-11-24'
updatedDate: '2026-11-29'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
summary: 'Kubernetes startup, liveness ve readiness probe’larını yapılandırın; CPU ve bellek isteklerini ve limitlerini uygulamanın ölçülen davranışına göre belirleyin.'
thumbnail: '/images/kubernetes-probes-resource-limits-thumbnail.webp'
readingTime: '5 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'monitoring'
    name: 'İzleme'
    color: 'purple'
  - id: 'containerization'
    name: 'Konteynerizasyon'
    color: 'orange'
---

Bir Pod’un zamanlanmış olması, içindeki uygulamanın trafiğe hazır olduğu anlamına gelmez; çalışan bir süreç de her zaman sağlıklı değildir. Kubernetes probe’ları bu durumları ayırt eder, kaynak istekleri ve limitleri ise zamanlama ve çalışma anındaki kapasiteyi tanımlar. Bu rehberde web API Deployment’ına probe ve kaynak ayarları ekleyip sonuçlarını doğrulayacağız.

---

## 🌟 Neleri Yapılandıracağız?

Başlatma sürecine zaman tanımak için startup probe, ilerleyemeyen süreci yeniden başlatmak için liveness probe, Pod’un Service trafiği alıp almayacağını belirlemek için readiness probe kullanacağız. Ayrıca CPU ve bellek istekleriyle limitlerini tanımlayıp dağıtımın, probe’ların ve kaynak kullanımının nasıl inceleneceğini göreceğiz. Aşağıdaki endpoint yolları ve kaynak değerleri örnektir: uygulamanız bu endpoint’leri sağlamalı, kaynak değerleri ise ölçümlere göre ayarlanmalıdır.

---

## 📋 Gereksinimler

- Çalışan bir Kubernetes kümesi ve doğru kümeye bağlı `kubectl` context’i.
- Kümenin erişebildiği bir registry’de yayımlanmış uygulama imajı.
- `8080` portunu dinleyen ve aşağıdaki üç health endpoint’ini sunan bir HTTP API.
- Deployment oluşturma veya güncelleme ve Pod’ları inceleme izni.

---

## 🛠️ Adım 1: Health Endpoint’lerinin Anlamını Belirleyin

Probe isteklerini Pod içindeki uygulamaya kubelet gönderir. Kubernetes uygulamanız için route oluşturmaz: `/health/startup`, `/health/live` ve `/health/ready` yolları imajınızdaki uygulama tarafından sunulmalı, ilgili kontrol başarılı olduğunda başarılı bir HTTP status code dönmelidir. Framework’ünüz farklı yollar sağlıyorsa manifestte bu yolları kullanın.

- **Startup**, başlatma ve ilk hazırlık işlemlerinin tamamlanıp tamamlanmadığını bildirir. Başarısız olduğu sürece Kubernetes liveness ve readiness probe’larını çalıştırmaz. Tanımlanan süre içinde başarılı olmazsa container yeniden başlatılır.
- **Liveness**, sürecin çalışmaya devam edip ilerleyebildiğini bildirir. Art arda başarısız kontroller container’ın yeniden başlatılmasına yol açar. Uzak bir bağımlılık kısa süreliğine erişilemez olduğunda başarısız olmamalıdır; aksi hâlde restart döngüsü kesintiyi büyütebilir.
- **Readiness**, bu uygulama örneğinin şu anda istek karşılayıp karşılayamayacağını bildirir. Kontrol başarısız olursa Pod hazır değil olarak işaretlenir ve eşleşen Service yeni trafiği o Pod’a göndermez. Container çalışmaya devam eder ve kubelet kontrolü sürdürür.

Kontroller hızlı ve süre sınırı olan işlemler olmalıdır. Liveness endpoint’i genellikle ağ üzerinden birden fazla bağımlılığı sorgulamak yerine uygulamanın yerel süreç sağlığını ölçmelidir. Readiness, uygulamanın istekleri karşılamaya hazır olup olmadığını ve gerekliyse ilk hazırlığı veya bağımlılıkları değerlendirebilir; ancak aşırı yük oluşturacak şekilde tasarlanmamalıdır.

---

## 🛠️ Adım 2: Probe’ları ve Kaynak Bütçelerini Ekleyin

Aşağıdaki içeriği `deployment.yaml` adıyla kaydedin. Örnek imajı registry’nizde yayımladığınız imajla değiştirin ve uygulamanın health route’larının manifestteki yollarla eşleştiğinden emin olun. Rakamlar küçük bir API için örnek değerlerdir; üretimde genel geçer varsayılanlar değildir.

```yaml filename="deployment.yaml"
apiVersion: apps/v1
kind: Deployment
metadata:
  name: checkout-api
spec:
  replicas: 2
  selector:
    matchLabels:
      app: checkout-api
  template:
    metadata:
      labels:
        app: checkout-api
    spec:
      containers:
        - name: checkout-api
          image: ghcr.io/your-org/checkout-api:1.0.0
          ports:
            - name: http-api
              containerPort: 8080
          startupProbe:
            httpGet:
              path: /health/startup
              port: http-api
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 36
          livenessProbe:
            httpGet:
              path: /health/live
              port: http-api
            periodSeconds: 10
            timeoutSeconds: 2
            failureThreshold: 3
          readinessProbe:
            httpGet:
              path: /health/ready
              port: http-api
            periodSeconds: 5
            timeoutSeconds: 2
            failureThreshold: 2
          resources:
            requests:
              cpu: 250m
              memory: 256Mi
            limits:
              cpu: '1'
              memory: 512Mi
```

Bu startup ayarı, kubelet başarısız kabul etmeden önce uygulamaya startup endpoint’ini başarılı kılması için yaklaşık üç dakika tanır. Endpoint başarılı olduktan sonra liveness ve readiness kontrolleri başlar. Eşikleri ve aralıkları gözlemlediğiniz başlatma süresine ve servisin geçici yavaşlamalardan toparlanma süresine göre belirleyin.

---

## 🛠️ Adım 3: İstekler ve Limitler Arasındaki Farkı Anlayın

Kaynak istekleriyle limitlerin görevleri farklıdır:

- **CPU isteği (`250m`)**, Pod zamanlamasında kullanılır ve node üzerinde rekabet olduğunda göreli CPU payını etkiler. `1000m`, bir CPU çekirdeğine karşılık gelir.
- **CPU limiti (`1`)**, CPU throttling ile uygulanan üst sınırdır. Container çalışmaya devam edebilir ancak throttling yanıt sürelerini uzatabilir. Limiti gelişigüzel artırmadan önce gecikme ve throttling ölçümlerini inceleyin.
- **Bellek isteği (`256Mi`)**, scheduler’ın Pod’u node’a yerleştirirken kullandığı değerdir. Uygulamanın normal ihtiyacını, çalışma zamanı ve iş yükü için pay bırakarak yansıtmalıdır.
- **Bellek limiti (`512Mi`)**, aşılması hâlinde çekirdeğin bir süreci out-of-memory (OOM) nedeniyle sonlandırabileceği kesin sınırdır. Ana süreç kapanırsa Kubernetes restart politikasına göre container’ı yeniden başlatabilir.

Bu değerler yalnızca örnektir. Temsilî başlangıç ve yoğun trafik altında kullanım ölçümlerini inceleyin, geçmiş metrikleri gözden geçirin ve ani artışlar için pay bırakın. Çok yüksek istekler Pod’ların zamanlanamamasına, çok düşük istekler kaynak rekabetine neden olabilir. Gereğinden düşük limit ise throttling veya OOM kill oluşturabilir. Değerleri kopyalanmış bir şablona göre değil, ölçüm ve yük testlerine göre ayarlayın.

---

## 🛠️ Adım 4: Deployment’ı Uygulayın ve Doğrulayın

Manifesti uygulayın ve iki replica’nın da kullanılabilir olmasını bekleyin:

```bash
kubectl apply -f deployment.yaml
kubectl rollout status deployment/checkout-api
kubectl get pods -l app=checkout-api
```

Rollout tamamlanmalı ve iki Pod da `READY` sütununda `1/1`, durum sütununda `Running` göstermelidir. Yalnızca `Running` olması yeterli değildir; Pod’ların Ready olduğunu da doğrulayın. Uygulamanız bu yolları Pod üzerinden sunuyorsa yerel porta yönlendirme yapıp endpoint’leri kontrol edebilirsiniz:

```bash
kubectl port-forward deployment/checkout-api 8080:8080
```

Başka bir terminalde her endpoint’e, health sözleşmenizde belirlediğiniz status code’larla istek gönderin. Standart HTTP probe için `200` ile `399` arasındaki başarılı yanıtlar kabul edilir. Olmayan bir route, bağlantı reddi, timeout veya başarısız status code probe’un başarısız olmasına neden olur.

```bash
curl -i http://localhost:8080/health/startup
curl -i http://localhost:8080/health/live
curl -i http://localhost:8080/health/ready
```

Pod Ready değilse probe olaylarını ve kaynak ayarlarını inceleyin:

```bash
kubectl describe pod -l app=checkout-api
kubectl get events --sort-by=.lastTimestamp
kubectl get pod -l app=checkout-api -o yaml
```

`Unhealthy` olaylarına, bağlantı hatalarına, timeout’a veya yanlış yol/port eşleşmesine bakın. Startup ya da liveness hatalarıyla tekrarlanan restart’lar kontrolü, uygulama başlangıcını veya süreç sağlığını incelemeniz gerektiğini gösterir. Readiness hatasında ise container yeniden başlamadan Pod Service trafiğinin dışında kalmalıdır. Kaynak sorunları için `kubectl describe pod` çıktısındaki `OOMKilled` durumunu ve restart sayısını inceleyin. Metrics Server kuruluysa `kubectl top pod -l app=checkout-api` anlık CPU ve bellek kullanımını gösterebilir; ancak geçmiş metriklerin veya temsilî yük testinin yerini tutmaz.

---

## 🛠️ İleri Okuma

- [Liveness, Readiness ve Startup Probe’larını Yapılandırma](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)
- [Pod ve Container Kaynak Yönetimi](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)

---

## 🏁 Sonuç

Startup, liveness ve readiness kontrollerini farklı durumlar için tanımlamak; yavaş başlatmanın veya geçici bağımlılık sorunlarının gereksiz restart’lara dönüşmesini önler. İstekler yerleşim kararlarını etkiler, limitler ise çalışma anındaki tüketimi sınırlar ve CPU throttling ya da bellek OOM kill’lerine yol açabilir. Üretime geçmeden önce örnek endpoint ve değerleri uygulamanıza göre değiştirin; ardından temsilî yük altında doğrulayıp metrik ve olayları inceleyin.
