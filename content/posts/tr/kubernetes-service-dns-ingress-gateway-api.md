---
title: 'Kubernetes’te Trafik Yönlendirme: Service, DNS ve Ingress/Gateway API'
publishedDate: '2026-11-23'
category:
  id: programming
  name: Programlama
  color: blue
  icon: code
updatedDate: '2026-11-29'
summary: 'Namespace kapsamlı bir ClusterIP Service oluşturun, Kubernetes DNS ile bulun ve HTTP trafiğini Ingress controller veya Gateway API ile yönlendirin.'
thumbnail: '/images/kubernetes-service-dns-ingress-gateway-api-thumbnail.webp'
readingTime: '9 dk okuma'
topics:
  - id: 'kubernetes'
    name: 'Kubernetes'
    color: 'blue'
  - id: 'kubernetes-networking'
    name: 'Kubernetes Ağ İletişimi'
    color: 'cyan'
---

Kubernetes Service, değişebilen Pod'lar için küme içinde sabit bir adres sağlar; DNS ise diğer iş yüklerinin bu adrese adla erişmesini mümkün kılar. Ingress ve Gateway API farklı bir ihtiyacı karşılar: kümeye giren HTTP trafiğinin bir Service'e nasıl ulaşacağını tanımlar. Bu öğreticide bileşenleri ayrılmış tek bir Namespace içinde kuracak ve manifest'lerin dışında kalan controller gereksinimlerini açıklayacağız.

## 🌟 Bu Öğreticide Neler Oluşturacaksınız

Bir web Deployment'ını `ClusterIP` Service arkasında çalıştıracak, başka bir Pod'dan Service'i DNS ile bulup çağıracak ve Ingress ile Gateway API kullanarak HTTP yönlendirmesini karşılaştıracaksınız. Service ve rota kaynakları aynı Namespace'te oluşturulur; küme genelindeki controller sınıflarının platform tarafından önceden sağlanması gerekir.

## 📋 Gereksinimler

- Kubernetes kümesi, çalışan bir `kubectl` bağlamı ve Namespace ile ad alanı kapsamındaki iş yüklerini oluşturma yetkisi.
- `traffic-demo` Namespace'i kullanılmıyor ve bu rehbere ayrılmış olmalı; temizlik komutu Namespace'in tamamını siler.
- `nginx:stable` ve `busybox:1.36` imajlarını çekebilen bir konteyner çalışma ortamı.
- Service keşif denemesi için etkin küme DNS'i; standart Kubernetes kümelerinde bulunur.
- Ingress adımı için kurulu bir Ingress controller ve gerçek `IngressClass` adı. Tek başına Ingress nesnesi trafiği yönlendirmez.
- Gateway API adımı için Gateway API CRD'leri, uyumlu bir controller ve mevcut bir `GatewayClass` adı. `Gateway` veya `HTTPRoute` uygulamak bunları kurmaz.
- Küme dışından yönlendirme denemesi yapacaksanız controller veya ortam tarafından sunulan bir HTTP uç noktası.

Örneklerde `traffic-demo` adlı ayrılmış Namespace kullanılacak. Ingress ve Gateway API controller'larının kurulumu platforma göre değiştiğinden, belirli bir uygulama veya sınıf adı varsayılmıyor.

## 🛠️ Adım 1: Ayrılmış Bir Namespace Hazırlayın

Namespace, örnek Deployment, Service, Ingress, Gateway ve HTTPRoute kaynaklarını aynı adlı diğer nesnelerden ayırır. Namespace nesnesi küme kapsamındadır; sonraki adımlarda oluşturulan uygulama ve yönlendirme kaynakları ad alanı kapsamındadır.

Namespace'i oluşturup etkin olduğunu doğrulayın:

```bash
kubectl create namespace traffic-demo
kubectl get namespace traffic-demo
```

İkinci komutta `traffic-demo` için `Active` durumunu görmelisiniz. Aşağıdaki komutlar geçerli bağlamın varsayılan Namespace'ine bağlı kalmamak için açıkça `-n traffic-demo` kullanır.

## 🛠️ Adım 2: Deployment ve ClusterIP Service Oluşturun

Deployment, Pod'lara `app.kubernetes.io/name: web` etiketini verir. Service bu etiketi seçer; `port` istemcilerin kullandığı Service portu, `targetPort` ise seçilen her Pod'daki portun adıdır.

Aşağıdaki manifest'i `web.yaml` adıyla kaydedin:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 2
  selector:
    matchLabels:
      app.kubernetes.io/name: web
  template:
    metadata:
      labels:
        app.kubernetes.io/name: web
    spec:
      containers:
        - name: nginx
          image: nginx:stable
          ports:
            - name: http
              containerPort: 80
              protocol: TCP
---
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  type: ClusterIP
  selector:
    app.kubernetes.io/name: web
  ports:
    - name: http
      protocol: TCP
      port: 80
      targetPort: http
```

Manifest'i uygulayıp iki kopyanın da hazır olmasını bekleyin:

```bash
kubectl apply -n traffic-demo -f web.yaml
kubectl rollout status deployment/web -n traffic-demo
kubectl get pods,service -n traffic-demo -o wide
kubectl get endpointslices -n traffic-demo -l kubernetes.io/service-name=web
```

Dağıtım iki hazır Pod ile tamamlanmalıdır. Service'in türü `ClusterIP` olmalı ve atanmış bir küme IP'si görünmelidir; EndpointSlice hazır Pod adreslerini listelemelidir. Service yeniden oluşturulursa IP değişebilir. Bu yüzden istemciler bu adresi kaydetmek yerine DNS adını kullanmalıdır.

## 🧪 Adım 3: Service'i DNS ile Bulup Çağırın

Küme DNS'i Service kayıtlarını yayımlar; Service sanal IP'si ve seçilmiş uç noktaları ise ağ trafiğinin iletilmesini sağlar. Aynı Namespace'teki bir Pod `web` kısa adını kullanabilir. Farklı Namespace'teki bir Pod adı `web.traffic-demo` veya `web.traffic-demo.svc` biçiminde kapsamlandırmalıdır.

Aynı Namespace'te geçici bir tanılama Pod'u başlatıp Service'i sorgulayın ve çağırın:

```bash
kubectl run dns-check -n traffic-demo --rm -i --restart=Never \
  --image=busybox:1.36 -- sh -c \
  'nslookup web && nslookup web.traffic-demo.svc.cluster.local && wget -qO- http://web/'
```

DNS sorgusu `kubectl get service` çıktısındaki küme IP'sini döndürmeli, HTTP isteği ise NGINX karşılama sayfasının HTML içeriğini göstermelidir. Varsayılan küme etki alanı `cluster.local` olduğundan tam ad çoğunlukla `web.traffic-demo.svc.cluster.local` olur; kümeler farklı bir etki alanı yapılandırabilir. Service'in Namespace'i içindeki kısa ad, bu etki alanını sabitleme ihtiyacını ortadan kaldırır.

## 🛠️ Adım 4: Ingress ile HTTP İsteklerini Yönlendirin

Ingress, eşleşen HTTP host ve yol kurallarını bir Service'e yönlendirir. Proxy veya yük dengeleyici kurmaz: kaynağı izleyen bir Ingress controller ve hangi controller'ın işleyeceğini belirten bir `IngressClass` gerekir. Örneği uygulamadan önce kümedeki sınıfları bulun:

```bash
kubectl get ingressclass
```

Aşağıdaki içeriği `web-ingress.yaml` adıyla kaydedin ve `replace-with-installed-class` ifadesini platformunuzun bildirdiği sınıf adıyla değiştirin:

```yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
spec:
  ingressClassName: replace-with-installed-class
  rules:
    - host: web.example.test
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web
                port:
                  number: 80
```

Aynı Namespace'e uygulayıp controller durumunu inceleyin:

```bash
kubectl apply -n traffic-demo -f web-ingress.yaml
kubectl get ingress web -n traffic-demo -o wide
kubectl describe ingress web -n traffic-demo
```

Kural, `web.example.test` host'una ve `/` ile başlayan yollara ait istekleri 80 numaralı Service `web` portuna gönderir. Çalışan controller Ingress'in `ADDRESS` sütununda bir adres yayımlayabilir; bazı ortamlarda controller adresi başka yerden alınır. Gerçek HTTP uç noktasına, host başlığını koruyarak bir istek gönderin:

```bash
CONTROLLER_ADDRESS=denetleyici-adresiyle-degistir
curl --fail --show-error \
  --header 'Host: web.example.test' \
  "http://${CONTROLLER_ADDRESS}/"
```

`CONTROLLER_ADDRESS` değişkenine ortamınızın verdiği erişilebilir IP adresini veya ana makine adını atayın. Başarılı bir rota NGINX karşılama sayfasını döndürür. Hiçbir controller Ingress'i sahiplenmediyse veya sınıf adı yanlışsa nesne oluşturulabilir, ancak trafik yönlendirilmez. Ingress oluşturmak `web.example.test` için otomatik olarak herkese açık bir DNS kaydı da oluşturmaz.

`networking.k8s.io/v1` Ingress API'si genel kullanıma açıktır ve desteklenmeye devam eder; ancak Kubernetes'te geliştirilmesi dondurulmuştur ve kaldırılması planlanmıyor. Eski Ingress beta API sürümleri artık sunulmaz.

## 🛠️ Adım 5: Rotayı Gateway API ile Tanımlayın

Gateway API, altyapı sahipliğini uygulama yönlendirmesinden ayırır. `Gateway`, controller tarafından yönetilen bir dinleyiciyi temsil eder; `HTTPRoute` host/yol kurallarını bu dinleyiciye bağlar ve Service arka ucunu belirtir. Kubernetes'in güncel Gateway API özeti temel `GatewayClass`, `Gateway` ve `HTTPRoute` `v1` API'lerini kararlı olarak listeler; controller'ların belirli özelliklere desteği yine de farklılık gösterebilir.

Gateway API, Ingress'ten sonra geliştirilen ve bir controller tarafından uygulanan API'dir; mevcut kaynakları otomatik dönüştüren yerleşik bir ikame değildir. Ingress kullanılabilir olmaya devam eder, ancak özellik seti dondurulmuştur; yalnızca Gateway API çıktığı için mevcut kurulumları taşımak gerekmez. Yeni bir rota veya geçiş planlarken API'lerin aynı davranacağını varsaymak yerine controller'ın desteklediği özellikleri ve eşdeğerliği doğrulayın. Önce CRD'ler ve uyumlu bir Gateway controller kurulmalıdır. `GatewayClass` küme kapsamlı olduğundan bu örnek onu oluşturmaz. Önceden kurulu sınıfları listeleyip controller'ınızın desteklediği birini seçin:

```bash
kubectl get gatewayclass
kubectl get crd gateways.gateway.networking.k8s.io httproutes.gateway.networking.k8s.io
```

Aşağıdaki içeriği `web-gateway.yaml` adıyla kaydedin ve sınıf yer tutucusunu mevcut bir `GatewayClass` adıyla değiştirin:

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: web
spec:
  gatewayClassName: replace-with-installed-class
  listeners:
    - name: http
      protocol: HTTP
      port: 80
      hostname: web.example.test
      allowedRoutes:
        namespaces:
          from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: web
spec:
  parentRefs:
    - name: web
      sectionName: http
  hostnames:
    - web.example.test
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: web
          port: 80
```

Her iki kaynak da ad alanı kapsamındadır ve `traffic-demo` içindeki Service ile birlikte uygulanır:

```bash
kubectl apply -n traffic-demo -f web-gateway.yaml
kubectl get gateway,httproute -n traffic-demo
kubectl describe gateway web -n traffic-demo
kubectl describe httproute web -n traffic-demo
```

İşleme tamamlandığında Gateway ve rota için `Accepted=True`, rota için `ResolvedRefs=True` koşullarını; controller bildiriyorsa Gateway için `Programmed=True` koşulunu arayın. Gateway uygulamaya bağlı olarak bir adres almalı veya bir uç nokta sunmalıdır. Bu adrese `Host: web.example.test` başlığıyla istek gönderin:

```bash
GATEWAY_ADDRESS=gateway-adresiyle-degistir
curl --fail --show-error \
  --header 'Host: web.example.test' \
  "http://${GATEWAY_ADDRESS}/"
```

`GATEWAY_ADDRESS` değişkenine Gateway durumunda görünen adresi veya controller'ın belgelediği uç noktayı atayın. Başarılı yanıt aynı NGINX sayfasını döndürür. Koşullardan biri yoksa veya `False` ise rotayı etkin kabul etmeden önce controller'ın desteklediği API özelliklerini, sınıf adını ve olayları inceleyin.

Buradaki trafik yolu istemci → controller yönetimindeki Gateway altyapısı ve dinleyicisi → eşleşen HTTPRoute → Service `web` → seçilen Pod'lardır. Ingress'te controller proxy'si Ingress kurallarını değerlendirip isteği referans verilen Service'e iletir. Her iki durumda da Service küme içindeki kararlı arka uç olarak kalır; DNS keşfi, dışarıya bir ana makine adı ve adres yayımlamaktan ayrı bir konudur.

## 🧪 Adım 6: Sonuçları İnceleyip Temizleyin

Service ve DNS denemesi HTTP ingress controller'larından bağımsızdır. Ingress ve Gateway API denemeleri ilgili controller, sınıf ve erişilebilir bir uç nokta gerektirir. Service sorunuyla rota/controller sorununu ayırmak için şu kontrolleri kullanın:

```bash
kubectl get deployment,service,endpointslices -n traffic-demo
kubectl get ingress -n traffic-demo
kubectl get gateway,httproute -n traffic-demo
```

Deployment hazır, Service'in uç noktaları mevcut ve yapılandırılan yönlendirme kaynaklarının controller durumları başarılı olmalıdır. Ingress kontrolünü API kullanılıyorsa, Gateway kontrolünü ise CRD'ler kurulduktan sonra çalıştırın. DNS çözülüyor ancak yanıt alınamıyorsa önce Service'in EndpointSlice kaynağını inceleyin. Service bir Pod'dan çalıştığı halde dış yönlendirme çalışmıyorsa controller ve rota durumuna bakın.

İşiniz bittiğinde ayrılmış öğretici Namespace'ini ve içindeki tüm ad alanı kapsamlı kaynakları silin:

```bash
kubectl delete namespace traffic-demo
```

Bu komutu yalnızca `traffic-demo` içinde saklamanız gereken kaynak yoksa çalıştırın. Küme genelindeki controller, CRD, `IngressClass` veya `GatewayClass` kaynaklarını kaldırmaz.

### Resmi Belgeler

Bu Kubernetes kaynakları Service seçicilerini, DNS keşfini, Ingress davranışını ve Gateway API kaynaklarıyla geçişi açıklar:

- [Services](https://kubernetes.io/docs/concepts/services-networking/service/)
- [Service ve Pod'lar için DNS](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)
- [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)
- [Gateway API](https://kubernetes.io/docs/concepts/services-networking/gateway/)
- [Gateway API proje belgeleri](https://gateway-api.sigs.k8s.io/)

---

## 🏁 Sonuç

`ClusterIP` Service ve DNS adı iş yüklerine küme içinde kararlı bir hedef sunar; Ingress veya Gateway API kuralları ise controller tarafından yönetilen giriş noktasından bu Service'e HTTP trafiği taşır. Üretim öncesinde controller özellik desteğini ve durumunu doğrulayın, TLS ile DNS'i bilinçli yapılandırın ve iş yüküne readiness, kaynak ve ağ politikaları ekleyin.
